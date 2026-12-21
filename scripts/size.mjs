import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';
import { privateMangleCache } from './private-mangle-cache.mjs';

const build = async (contents) => {
  const r = await esbuild.build({
    stdin: { contents, resolveDir: fileURLToPath(new URL('../src/', import.meta.url)), loader: 'ts' },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    mangleProps: /^_/,
    mangleCache: { ...privateMangleCache },
    logLevel: 'silent',
  });
  const out = r.outputFiles[0].contents;
  return {
    raw: out.length,
    gzip: gzipSync(out, { level: 9 }).length,
    brotli: brotliCompressSync(out, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  };
};
const withPlugins = (names, extra = '') =>
  `import { createSigmx } from './kernel'; import { ${names.join(', ')} } from './plugins'; ${extra} createSigmx({ plugins: [${names.join(', ')}] })`;
const cases = {
  'core only': `import { createSigmx } from './kernel'; createSigmx()`,
  'core, precompiled expressions (no runtime compiler)': `import { createRuntime, precompiled } from './kernel'; createRuntime({ expressions: precompiled({}) })`,
  'core + text': withPlugins(['text']),
  'minimal preset (signals, text, show, on)': `import { createSigmx } from './kernel'; import { minimal } from './presets/minimal'; createSigmx({ plugins: minimal })`,
  'essentials preset (state, rendering, forms, requests, morph)': `import { createSigmx } from './kernel'; import { essentials } from './presets/essentials'; createSigmx({ plugins: essentials })`,
  'minimal + CSP compiler': `import { createSigmx } from './kernel'; import { cspCompiler } from './kernel/strict-csp'; import { minimal } from './presets/minimal'; createSigmx({ plugins: minimal, compile: cspCompiler('x') })`,
  'minimal + fetch + server handlers (morph)': withPlugins([
    'signals',
    'text',
    'show',
    'on',
    'httpGet',
    'httpPost',
    'applyElements',
    'applyState',
    'indicator',
  ]),
  'everything (compact standalone, 40 plugins)': `import { sigmx } from './standalone-compact'; console.log(sigmx)`,
  'everything (standalone build)': `import { sigmx } from './standalone'; console.log(sigmx)`,
};
const plugins = [
  'signals',
  'computed',
  'effect',
  'ref',
  'text',
  'show',
  'className',
  'style',
  'attr',
  'bind',
  'init',
  'on',
  'onInterval',
  'onIntersect',
  'onSignalPatch',
  'jsonSignals',
  'indicator',
  'onResize',
  'onRaf',
  'matchMedia',
  'scrollIntoView',
  'customValidity',
  'persist',
  'queryString',
  'replaceUrl',
  'animate',
  'peek',
  'setAll',
  'toggleAll',
  'fit',
  'clipboard',
  'intl',
  'httpGet',
  'httpPost',
  'httpPut',
  'httpPatch',
  'httpDelete',
  'applyElements',
  'applyState',
  'boost',
  'cloak',
  'collapse',
  'html',
  'mask',
  'removeMe',
  'teleport',
  'transition',
  'confirm',
  'dispatch',
  'websocket',
];
const attrNames = {
  className: 'class',
  jsonSignals: 'json-signals',
  onInterval: 'on-interval',
  onIntersect: 'on-intersect',
  onSignalPatch: 'on-signal-patch',
  onResize: 'on-resize',
  onRaf: 'on-raf',
  matchMedia: 'match-media',
  scrollIntoView: 'scroll-into-view',
  customValidity: 'custom-validity',
  queryString: 'query-string',
  replaceUrl: 'replace-url',
  httpGet: '@get',
  httpPost: '@post',
  httpPut: '@put',
  httpPatch: '@patch',
  httpDelete: '@delete',
  applyElements: 'patch-elements (morph)',
  applyState: 'patch-signals',
  peek: '@peek',
  setAll: '@setAll',
  toggleAll: '@toggleAll',
  fit: '@fit',
  clipboard: '@clipboard',
  intl: '@intl',
  removeMe: 'remove-me',
  confirm: '@confirm',
  dispatch: '@dispatch',
  websocket: '@ws',
};

const json = process.argv.includes('--json');
const check = process.argv.includes('--check');
const bundles = [];
for (const [name, src] of Object.entries(cases)) bundles.push({ name, ...(await build(src)) });
// Both shipped script-tag builds are passed through terser after esbuild.
for (const [file, name] of [
  ['dist/sigmx.standalone.js', 'compact standalone, shipped (40 plugins)'],
  ['dist/sigmx.standalone.all.js', 'full standalone, shipped (50 plugins)'],
]) {
  const out = readFileSync(new URL(`../${file}`, import.meta.url));
  if (!out.length) throw new Error(`Empty bundle: ${file}`);
  bundles.push({
    name: `${name} (esbuild + terser)`,
    raw: out.length,
    gzip: gzipSync(out, { level: 9 }).length,
    brotli: brotliCompressSync(out, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  });
}
const core = bundles[0];
const perPlugin = [];
if (json || check || process.argv.includes('--plugins') || process.argv.includes('--compare')) {
  for (const p of plugins) {
    const s = await build(withPlugins([p]));
    perPlugin.push({
      export: p,
      name: attrNames[p] ?? p,
      raw: s.raw - core.raw,
      gzip: s.gzip - core.gzip,
      brotli: s.brotli - core.brotli,
    });
  }
}
if (check) {
  // Compare uncompressed output so differences between Node's codecs don't fail CI.
  const saved = JSON.parse(readFileSync(new URL('../website/src/data/sizes.json', import.meta.url), 'utf8'));
  for (const [key, rows] of Object.entries({ bundles, perPlugin })) {
    const raw = (entries) => entries.map(({ name, raw, export: id }) => [name, raw, id]);
    if (JSON.stringify(raw(rows)) !== JSON.stringify(raw(saved[key])))
      throw new Error(`Stale measurements in ${key}. Run npm --prefix website run sizes and review the changes.`);
  }
}
if (json) {
  const out = { measuredAt: new Date().toISOString().slice(0, 10), bundles, perPlugin };
  const file = process.argv[process.argv.indexOf('--json') + 1];
  if (file && !file.startsWith('-')) writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  else console.log(JSON.stringify(out, null, 2));
} else {
  // `--compare <file>`: a `--json` file from an earlier run; prints the brotli change against it.
  const at = process.argv.indexOf('--compare');
  const base = at < 0 ? undefined : JSON.parse(readFileSync(process.argv[at + 1], 'utf8'));
  const row = (name, s, b) =>
    console.log(
      name.padEnd(64),
      String(s.raw).padStart(6),
      String(s.gzip).padStart(6),
      String(s.brotli).padStart(6),
      b ? `${String(b.brotli).padStart(6)} ${String(s.brotli - b.brotli).padStart(6)}` : '',
    );
  const head = `   raw   gzip brotli${base ? '   base change' : ''}`;
  console.log('case'.padEnd(64), head);
  for (const b of bundles)
    row(
      b.name,
      b,
      base?.bundles.find((x) => x.name === b.name),
    );
  if (perPlugin.length) {
    console.log('\nplugin (delta over core)'.padEnd(65), head);
    for (const p of perPlugin.sort((a, b) => b.gzip - a.gzip))
      row(
        p.name,
        p,
        base?.perPlugin.find((x) => x.export === p.export),
      );
  }
}
