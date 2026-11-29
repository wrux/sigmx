import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as esbuild from 'esbuild';

// Node 20 has no fs.globSync; a small recursive walk keeps the build runnable on every supported version.
const tsFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tsFiles(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );

// Start clean so renamed or removed modules never linger in the published package.
rmSync('dist', { recursive: true, force: true });

await esbuild.build({
  entryPoints: tsFiles('src'),
  outdir: 'dist',
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  mangleProps: /^_/,
});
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
// Convenience script-tag bundle: esbuild bundles and minifies, then terser squeezes a further ~5% gzipped.
// Only safe options: property reads have tracking side effects, so no `pure_getters`.
const bundled = await esbuild.build({
  entryPoints: ['src/standalone.ts'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  mangleProps: /^_/,
  write: false,
});
const { minify } = await import('terser');
const { brotliCompressSync, constants } = await import('node:zlib');
// Terser names variables by how often each letter appears, which suits gzip. The alphabet below was
// found by searching for the order brotli compresses best on this bundle; the build tries both and
// ships the smaller, so a later change to the code can never make the tuned order a loss.
const ALPHABET = 'eslintrokmbQxjgMdvcwafUXuyVHTzOPLRCApIBDFGqJShEKNWYZ_$0123456789';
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
const squeeze = async (mangle) =>
  (await minify(bundled.outputFiles[0].text, { module: true, compress: { passes: 2 }, mangle })).code;
const brotli = (code) =>
  brotliCompressSync(Buffer.from(code), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const [plain, tuned] = await Promise.all([squeeze(true), squeeze({ nth_identifier: names() })]);
writeFileSync('dist/sigmx.standalone.js', brotli(tuned) < brotli(plain) ? tuned : plain);
// The Rust SDK embeds the client; keep its copy in step with dist/.
execSync('node scripts/rust-client.mjs', { stdio: 'inherit' });
console.log('built dist/');
