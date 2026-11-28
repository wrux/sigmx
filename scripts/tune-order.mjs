// Search for the import order in src/presets/all.ts that makes the script-tag build smallest under
// brotli. Plugins have no import-time side effects, so the order changes bytes and nothing else.
//
//   node scripts/tune-order.mjs                 try 300 moves and print the best order found
//   node scripts/tune-order.mjs 2000 --write    try 2000 moves and rewrite src/presets/all.ts
//
// Each candidate is built exactly as scripts/build.mjs builds dist/sigmx.standalone.js (esbuild,
// then terser), with all.ts swapped for the candidate in memory, and scored at brotli quality 11.
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
import * as esbuild from 'esbuild';
import { minify } from 'terser';

const FILE = 'src/presets/all.ts';
const source = readFileSync(FILE, 'utf8');
const IMPORT = /^import \{ [^}]+ \} from '\.\.\/plugins\/[^']+';$/gm;
const imports = source.match(IMPORT) ?? [];
if (imports.length < 40) throw new Error(`${FILE}: expected one import line per plugin module`);
const first = source.indexOf(imports[0]);
const last = source.indexOf(imports.at(-1)) + imports.at(-1).length;
const withOrder = (order) => source.slice(0, first) + order.join('\n') + source.slice(last);

const score = async (order) => {
  const contents = withOrder(order);
  const swap = {
    name: 'candidate-order',
    setup: (b) => b.onLoad({ filter: /presets[\\/]all\.ts$/ }, () => ({ contents, loader: 'ts' })),
  };
  const built = await esbuild.build({
    entryPoints: ['src/standalone.ts'],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    mangleProps: /^_/,
    write: false,
    logLevel: 'silent',
    plugins: [swap],
  });
  const { code } = await minify(built.outputFiles[0].text, { module: true, compress: { passes: 2 }, mangle: true });
  return brotliCompressSync(Buffer.from(code), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
};

const steps = +(process.argv.find((a) => /^\d+$/.test(a)) ?? 300);
let best = imports;
let bestScore = await score(best);
console.log(`current order: ${bestScore} bytes brotli`);
// A fixed seed keeps runs repeatable; moves are a swap or a single module moved elsewhere.
let seed = 7;
const rnd = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
for (let i = 0; i < steps; i++) {
  const next = best.slice();
  const a = rnd(next.length);
  const b = rnd(next.length);
  if (rnd(2)) next.splice(b, 0, ...next.splice(a, 1));
  else [next[a], next[b]] = [next[b], next[a]];
  const s = await score(next);
  if (s < bestScore) {
    best = next;
    bestScore = s;
    console.log(`step ${i}: ${bestScore}`);
  }
}
console.log(`best: ${bestScore} bytes brotli`);
if (process.argv.includes('--write') && best !== imports) {
  writeFileSync(FILE, withOrder(best));
  console.log(`rewrote ${FILE}; run npm run build to rebuild dist/`);
}
