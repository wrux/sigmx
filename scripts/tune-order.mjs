// Search for the import order in a standalone preset that makes its script-tag build smallest under
// brotli. Plugins have no import-time side effects, so the order changes bytes and nothing else.
//
//   node scripts/tune-order.mjs                         tune the full preset
//   node scripts/tune-order.mjs 2000 --compact --write  tune the compact preset
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
import * as esbuild from 'esbuild';
import { minify } from 'terser';
import { privateMangleCache } from './private-mangle-cache.mjs';

const compact = process.argv.includes('--compact');
const FILE = compact ? 'src/presets/compact.ts' : 'src/presets/all.ts';
const ENTRY = compact ? 'src/standalone-compact.ts' : 'src/standalone.ts';
const PRESET = compact ? 'compact' : 'all';
const source = readFileSync(FILE, 'utf8');
const IMPORT = /^import \{ [^}]+ \} from '\.\.\/plugins\/[^']+';$/gm;
const imports = source.match(IMPORT) ?? [];
if (imports.length < (compact ? 30 : 40)) throw new Error(`${FILE}: import list looks incomplete`);
const first = source.indexOf(imports[0]);
const last = source.indexOf(imports.at(-1)) + imports.at(-1).length;
const withOrder = (order) => source.slice(0, first) + order.join('\n') + source.slice(last);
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

const compress = { passes: 2, directives: false, loops: false, lhs_constants: false };
const score = async (order) => {
  const contents = withOrder(order);
  const swap = {
    name: 'candidate-order',
    setup: (b) => b.onLoad({ filter: new RegExp(`presets[\\/]${PRESET}\\.ts$`) }, () => ({ contents, loader: 'ts' })),
  };
  const built = await esbuild.build({
    entryPoints: [ENTRY],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    mangleProps: /^_/,
    mangleCache: { ...privateMangleCache },
    write: false,
    logLevel: 'silent',
    plugins: [swap],
  });
  const source = built.outputFiles[0].text;
  const [plain, tuned] = await Promise.all([
    minify(source, { module: true, compress, mangle: true }),
    minify(source, { module: true, compress, mangle: { nth_identifier: names() } }),
  ]);
  const size = (code) =>
    brotliCompressSync(Buffer.from(code), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  return Math.min(size(plain.code), size(tuned.code));
};

const steps = +(process.argv.find((a) => /^\d+$/.test(a)) ?? 300);
const seedOption = process.argv.find((a) => a.startsWith('--seed='));
const initialSeed = seedOption ? Number(seedOption.slice(7)) : 7;
if (!Number.isSafeInteger(initialSeed) || initialSeed < 0) throw new Error('--seed must be a non-negative integer');
let best = imports;
let bestScore = await score(best);
console.log(`current order: ${bestScore} bytes brotli`);
// A fixed seed keeps runs repeatable; moves are a swap or a single module moved elsewhere.
let seed = initialSeed;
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
