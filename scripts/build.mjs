import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { privateMangleCache } from './private-mangle-cache.mjs';

// Node 20 has no fs.globSync; a small recursive walk keeps the build runnable on every supported version.
const tsFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tsFiles(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );

// Start clean so renamed or removed modules never linger in the published package.
rmSync('dist', { recursive: true, force: true });

const precompiler = join('src', 'kernel', 'precompile.ts');
await esbuild.build({
  entryPoints: tsFiles('src').filter((file) => file !== precompiler),
  outdir: 'dist',
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  mangleProps: /^_/,
  mangleCache: { ...privateMangleCache },
});
// Inline the HTML reference tables only in the Node precompiler. Both data packages share this license.
await esbuild.build({
  entryPoints: [precompiler],
  outfile: 'dist/kernel/precompile.js',
  bundle: true,
  external: ['./compile.js', './precompiled.js'],
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  sourcesContent: false,
  charset: 'utf8',
});
copyFileSync('node_modules/character-entities/license', 'dist/kernel/character-entities.LICENSE');
execSync('npx tsc', { stdio: 'inherit' });
// The registry is source you copy, not code the package runs: ship each item as written (.ts) and
// with its types stripped (.js), plus the index `sigmx add` reads. `sigmx` stays a bare import.
const registry = readdirSync('registry').filter((f) => f.endsWith('.ts'));
// TypeScript's transpiler keeps comments, which are half the value of a file you will own.
const ts = (await import('typescript')).default;
mkdirSync('dist/registry', { recursive: true });
for (const f of registry) {
  const { outputText } = ts.transpileModule(readFileSync(join('registry', f), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: false },
  });
  // The transpiler's own layout is 4-space; format it like the source so both copies read the same.
  const formatted = execSync('npx biome format --stdin-file-path=item.js', { input: outputText }).toString();
  writeFileSync(join('dist/registry', f.replace(/\.ts$/, '.js')), formatted);
}
for (const f of [...registry, 'registry.json']) copyFileSync(join('registry', f), join('dist/registry', f));
// Script-tag bundles: compact is the default; the full build remains available as an opt-in.
// Only safe options: property reads have tracking side effects, so no `pure_getters`.
const { minify } = await import('terser');
const { brotliCompressSync, constants } = await import('node:zlib');
// Terser names variables by how often each letter appears, which suits gzip. The alphabet below was
// found by searching for the order brotli compresses best on this bundle; the build tries both and
// ships the smaller, so a later change to the code can never make the tuned order a loss.
const ALPHABET = 'eslintrokmgqpjuMdbcwafUXvyVHTzO_LRZAxIBDFhYJSGEKNWQ$PC0123456789';
const names = () => {
  const first = ALPHABET.replace(/\d/g, '');
  const list = [];
  for (let i = 0; list.length < 5000; i++) {
    let n = i;
    let s = first[n % first.length];
    for (n = Math.floor(n / first.length); n > 0; n = Math.floor(n / ALPHABET.length))
      s += ALPHABET[--n % ALPHABET.length];
    list.push(s);
  }
  return { get: (n) => list[n] };
};
const brotli = (code) =>
  brotliCompressSync(Buffer.from(code), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const compress = { passes: 2, directives: false, loops: false, lhs_constants: false };
for (const [entry, output] of [
  ['src/standalone-compact.ts', 'dist/sigmx.standalone.js'],
  ['src/standalone.ts', 'dist/sigmx.standalone.all.js'],
]) {
  const bundled = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    mangleProps: /^_/,
    mangleCache: { ...privateMangleCache },
    write: false,
  });
  const squeeze = async (mangle) =>
    (await minify(bundled.outputFiles[0].text, { module: true, compress, mangle })).code;
  const [plain, tuned] = await Promise.all([squeeze(true), squeeze({ nth_identifier: names() })]);
  writeFileSync(output, brotli(tuned) < brotli(plain) ? tuned : plain);
}
console.log('built dist/');
