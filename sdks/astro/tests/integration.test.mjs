import assert from 'node:assert/strict';
import { test } from 'node:test';
import sigmx, { bootScript } from '../dist/index.js';

const run = (options) => {
  const injected = [];
  const updates = [];
  sigmx(options).hooks['astro:config:setup']({
    injectScript: (stage, src) => injected.push({ stage, src }),
    updateConfig: (c) => updates.push(c),
    config: { root: 'file:///tmp/site/' },
  });
  return { injected, updates };
};

test('defaults inject the boot script on every page and add no vite plugins', () => {
  const { injected, updates } = run();
  assert.equal(injected.length, 1);
  assert.equal(injected[0].stage, 'page');
  assert.match(injected[0].src, /presets\/all/);
  assert.equal(updates.length, 0);
});

test('auto mode and precompile register vite plugins rooted at the project', () => {
  const { injected, updates } = run({ plugins: 'auto', precompile: true, prefix: 'hx-' });
  assert.equal(updates.length, 1);
  const plugins = updates[0].vite.plugins;
  assert.equal(plugins.length, 2);
  for (const p of plugins) assert.match(p.name, /sigmx/);
  assert.match(injected[0].src, /virtual:sigmx-plugins/);
  assert.match(injected[0].src, /virtual:sigmx-expressions/);
  assert.match(injected[0].src, /"hx-"/);
});

test('inject: false injects nothing; entrypoint injects an import instead', () => {
  assert.equal(run({ inject: false }).injected.length, 0);
  const { injected } = run({ entrypoint: '/src/sigmx.ts' });
  assert.equal(injected[0].src, 'import "/src/sigmx.ts";');
});

test('bootScript variants: plugin lists, expose, precompile fallback', () => {
  assert.match(bootScript({ plugins: ['text', 'on'] }), /import \{ text, on \} from 'sigmx\/plugins'/);
  assert.match(bootScript({ expose: 'app' }), /window\["app"\] = app/);
  assert.doesNotMatch(bootScript({ expose: false }), /window\[/);
  assert.match(bootScript({ precompile: true }), /precompiled\(table, runtimeExpressions\(functionCompiler\)\)/);
  assert.match(bootScript({ precompile: { fallback: false } }), /precompiled\(table, undefined\)/);
  assert.match(bootScript({ eventPrefix: ['sigmx-', 'legacy-'] }), /"eventPrefix":\["sigmx-","legacy-"\]/);
});

test('precompile defaults to per-page tables: the instance waits for its table before mounting', () => {
  const src = bootScript({ precompile: true });
  assert.match(src, /autoStart: false/);
  assert.match(src, /link\[data-sigmx-expressions\]/);
  assert.match(src, /import\('virtual:sigmx-expressions'\)/, 'whole-site table where a page has none');
  assert.doesNotMatch(src, /^import \{ table \}/m);
  const whole = bootScript({ precompile: { perPage: false } });
  assert.match(whole, /^import \{ table \} from 'virtual:sigmx-expressions'/m);
  assert.doesNotMatch(whole, /autoStart: false/);
});

test('build:done writes one table per set of expressions and links each page to it', async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const root = mkdtempSync(join(tmpdir(), 'sigmx-astro-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'src'));
  mkdirSync(join(root, 'dist', 'docs'), { recursive: true });
  writeFileSync(join(root, 'dist', 'index.html'), '<html><head></head><body><b data-text="$a"></b></body></html>');
  writeFileSync(
    join(root, 'dist', 'docs', 'index.html'),
    '<html><head></head><body><b data-text="$b"></b></body></html>',
  );
  const hooks = sigmx({ plugins: 'auto', precompile: true }).hooks;
  hooks['astro:config:setup']({
    injectScript() {},
    updateConfig() {},
    config: { root: pathToFileURL(`${root}/`).href },
  });
  hooks['astro:config:done']({ config: { build: { assets: '_astro' }, base: '/' } });
  const logs = [];
  hooks['astro:build:done']({ dir: pathToFileURL(`${join(root, 'dist')}/`), logger: { info: (m) => logs.push(m) } });
  const tables = readdirSync(join(root, 'dist', '_astro'));
  assert.equal(tables.length, 2);
  const home = readFileSync(join(root, 'dist', 'index.html'), 'utf8');
  const link = home.match(
    /<link rel="modulepreload" href="\/_astro\/(sigmx-expressions\.[^"]+)" data-sigmx-expressions><\/head>/,
  );
  assert.ok(link, 'the link goes at the end of <head>');
  assert.match(readFileSync(join(root, 'dist', '_astro', link[1]), 'utf8'), /"\$a"/);
  assert.doesNotMatch(readFileSync(join(root, 'dist', '_astro', link[1]), 'utf8'), /"\$b"/);
  assert.match(logs[0], /2 tables for 2 pages/);
});
