// Exercise an ordinary install without access to the checkout's source or dependencies.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const cwd = mkdtempSync(join(tmpdir(), 'sigmx-consumer-'));
process.env.npm_config_cache = join(cwd, 'cache');
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const sdks = process.argv.includes('--sdks');
const dirs = sdks ? ['.', './sdks/astro', './sdks/emdash', './sdks/hono'] : ['.'];
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

// Rehearse each SDK's prepack in isolation. A removed module must not survive
// a rebuild, and the resulting inventory must match the tarball we install.
function checkRebuild(dir, packs) {
  const { name } = json(join(dir, 'package.json'));
  const pack = packs.find((p) => p.name === name);
  const fixture = join(cwd, 'rebuild');
  mkdirSync(join(fixture, 'dist'), { recursive: true });
  for (const path of ['package.json', 'tsconfig.json', 'README.md', 'LICENSE', 'src'])
    cpSync(join(dir, path), join(fixture, path), { recursive: true });
  symlinkSync(resolve(dir, 'node_modules'), join(fixture, 'node_modules'), 'junction');
  for (const file of ['removed.js', 'removed.d.ts']) writeFileSync(join(fixture, 'dist', file), 'export {};');
  const [rebuilt] = JSON.parse(
    execFileSync('npm', ['pack', '--offline', '--dry-run', '--json', '--silent'], { cwd: fixture }),
  );
  assert.deepEqual(rebuilt.files, pack.files, `${pack.name} contains stale or missing files after prepack`);
  assert.equal(rebuilt.integrity, pack.integrity, `${name} differs from a fresh build`);
  rmSync(fixture, { recursive: true, force: true });
}

function checkFiles(dir) {
  const { name } = json(join(dir, 'package.json'));
  const pkg = join(cwd, 'node_modules', name);
  const manifest = json(join(pkg, 'package.json'));
  if (name === 'sigmx') assert.deepEqual(manifest.dependencies ?? {}, {});
  const entries = Object.keys(manifest.exports)
    .filter((key) => !key.includes('*') && key !== './package.json')
    .map((key) => name + key.slice(1));
  // Start with the build so a missing file cannot silently shrink the test matrix.
  for (const file of readdirSync(join(dir, 'dist'), { recursive: true })) {
    if (!/\.(js|ts|json)$/.test(file)) continue;
    const installed = readFileSync(join(pkg, 'dist', file));
    assert.ok(installed.equals(readFileSync(join(dir, 'dist', file))), file);
    const path = file.replaceAll('\\', '/');
    if (/^(plugins|presets)\/.+\.js$/.test(path)) entries.push(`sigmx/${path.slice(0, -3)}`);
  }
  return entries;
}

function compile(entries) {
  // Namespace types contain only value exports, including re-exports and defaults.
  const entryFile = join(cwd, 'entries.mts');
  writeFileSync(entryFile, entries.map((name, i) => `import * as ns${i} from '${name}';`).join('\n'));
  const roots = ts.sys.readDirectory(cwd, ['.ts', '.mts'], ['node_modules', 'cache']);
  const options = {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    types: [],
    noUncheckedSideEffectImports: true,
  };
  const host = ts.createCompilerHost(options);
  const baseline = new Set();
  if (sdks) {
    // Measure optional host types separately. Only identical diagnostics can be discounted.
    const peers = join(cwd, 'peers.mts');
    writeFileSync(peers, "import 'astro'; import 'astro/container'; import 'emdash/plugin'; import 'hono';");
    for (const error of ts.getPreEmitDiagnostics(ts.createProgram([peers], options))) {
      if (error.file?.isDeclarationFile && /\/node_modules\/(astro|unstorage)\//.test(error.file.fileName))
        baseline.add(ts.formatDiagnostic(error, host));
    }
  }
  const program = ts.createProgram(roots, options);
  const errors = ts.getPreEmitDiagnostics(program);
  const failed = errors.filter((error) => !baseline.has(ts.formatDiagnostic(error, host)));
  if (baseline.size) console.log('Diagnostics reproduced with framework imports alone:', errors.length - failed.length);
  const result = program.emit();
  if (failed.length || result.emitSkipped || result.diagnostics.length)
    throw new Error(ts.formatDiagnostics([...failed, ...result.diagnostics], host));

  const checker = program.getTypeChecker();
  const imports = program.getSourceFile(entryFile).statements;
  const checks = ["import assert from 'node:assert/strict';"];
  const setup = pathToFileURL(resolve('tests/dom/setup.mjs')).href;
  for (const statement of imports) {
    const name = statement.moduleSpecifier.text;
    const ns = checker.getTypeAtLocation(statement.importClause.namedBindings.name);
    const keys = ns.getProperties().map((s) => s.name);
    // This shared helper is marked @internal in morph.ts and stripped from declarations.
    if (name === 'sigmx/plugins/server-events/morph') {
      assert.ok(!keys.includes('watchSelect'));
      keys.push('watchSelect');
    }
    // Server imports must work without a DOM. Install it only for the last entry.
    if (name === 'sigmx/standalone') checks.push(`await import(${JSON.stringify(setup)});`);
    checks.push(
      `assert.deepEqual(Object.keys(await import('${name}')).sort(), ${JSON.stringify(keys.sort())}, '${name}');`,
    );
  }
  writeFileSync(join(cwd, 'exports.mjs'), checks.join('\n'));
}

try {
  const packs = JSON.parse(
    execFileSync('npm', ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', cwd, ...dirs]),
  );
  for (const dir of dirs.slice(1)) checkRebuild(dir, packs);
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  // Use only the host frameworks from the SDK lockfiles. Install sigmx and every SDK from tarballs.
  const peers = sdks
    ? ['hono/node_modules/hono', 'emdash/node_modules/astro', 'emdash/node_modules/emdash'].map((path) =>
        resolve('sdks', path),
      )
    : [];
  run(
    'npm',
    'install',
    '--offline',
    '--strict-peer-deps',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    ...packs.map((p) => `./${p.filename}`),
    ...peers,
  );
  const entries = dirs.flatMap(checkFiles);
  const names = json(join(cwd, 'node_modules/sigmx/dist/registry/registry.json')).items.map((item) => item.name);
  run('node_modules/.bin/sigmx', 'add', ...names, '--ts');
  copyFileSync('tests/package/consumer.mts', join(cwd, 'consumer.mts'));
  if (sdks) copyFileSync('tests/package/sdks.mts', join(cwd, 'sdks.mts'));
  assert.ok(entries.includes('sigmx/standalone'));
  compile([...entries.filter((name) => name !== 'sigmx/standalone'), 'sigmx/standalone']);
  run(process.execPath, 'consumer.mjs');
  run(process.execPath, 'exports.mjs');
  if (sdks) run(process.execPath, 'sdks.mjs');
  console.log(`Checked ${entries.length} package entries and ${names.length} registry plugins`);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
