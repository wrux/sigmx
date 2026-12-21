// Exercise an ordinary install without access to the checkout's source or dependencies.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const cwd = mkdtempSync(join(tmpdir(), 'sigmx-consumer-'));
process.env.npm_config_cache = join(cwd, 'cache');
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
try {
  const [pack] = JSON.parse(
    execFileSync('npm', ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', cwd]),
  );
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  run('npm', 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', `./${pack.filename}`);
  const pkg = join(cwd, 'node_modules/sigmx');
  const json = (file) => JSON.parse(readFileSync(join(pkg, file), 'utf8'));
  const manifest = json('package.json');
  assert.deepEqual(manifest.dependencies ?? {}, {});
  const entries = Object.keys(manifest.exports)
    .filter((key) => !key.includes('*') && key !== './package.json')
    .map((key) => `sigmx${key.slice(1)}`);
  // Start with the build so a missing file cannot silently shrink the test matrix.
  for (const file of readdirSync('dist', { recursive: true })) {
    if (!/\.(js|ts|json)$/.test(file)) continue;
    const installed = readFileSync(join(pkg, 'dist', file));
    assert.ok(installed.equals(readFileSync(join('dist', file))), file);
    const path = file.replaceAll('\\', '/');
    if (/^(plugins|presets)\/.+\.js$/.test(path)) entries.push(`sigmx/${path.slice(0, -3)}`);
  }
  const names = json('dist/registry/registry.json').items.map((item) => item.name);
  run('node_modules/.bin/sigmx', 'add', ...names, '--ts');
  copyFileSync('tests/package/consumer.mts', join(cwd, 'consumer.mts'));
  // Compile the browser entry too, but leave its execution to Playwright.
  const imports = entries.filter((entry) => entry !== 'sigmx/standalone').map((entry) => `import '${entry}';`);
  writeFileSync(join(cwd, 'entries.mts'), imports.join('\n'));
  writeFileSync(join(cwd, 'browser.mts'), "import 'sigmx/standalone';");
  writeFileSync(
    join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ES2022',
        module: 'NodeNext',
        types: [],
        noUncheckedSideEffectImports: true,
      },
    }),
  );
  run(process.execPath, resolve('node_modules/typescript/bin/tsc'));
  run(process.execPath, 'consumer.mjs');
  run(process.execPath, 'entries.mjs');
  console.log(`Checked ${entries.length} package entries and ${names.length} registry plugins`);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
