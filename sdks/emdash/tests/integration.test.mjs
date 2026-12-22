import assert from 'node:assert/strict';
import { test } from 'node:test';
import sigmx, { bootScript, guardScript } from '../dist/index.js';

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

const bootPlugin = (updates) =>
  updates.flatMap((u) => u.vite?.plugins ?? []).find((p) => p.name === 'sigmx-emdash-boot');

test('by default the page script boots sigmx only off /_emdash/', () => {
  const { injected, updates } = run();
  assert.equal(injected.length, 1);
  assert.equal(injected[0].stage, 'page');
  assert.equal(injected[0].src, guardScript(['/_emdash/']));
  assert.match(injected[0].src, /\["\/_emdash\/"\]\.some/);
  assert.match(injected[0].src, /import\("virtual:sigmx-emdash-boot"\)/);
  const plugin = bootPlugin(updates);
  assert.ok(plugin, 'a vite plugin serves the boot module');
  const id = plugin.resolveId('virtual:sigmx-emdash-boot');
  assert.equal(plugin.resolveId('other'), undefined);
  assert.equal(plugin.load(id), bootScript(), 'the boot module is the @sigmx/astro boot script');
});

test('the guard runs the boot module on theme pages and skips the admin', async () => {
  const src = guardScript(['/_emdash/', '/private']);
  const run = (pathname) => {
    const imported = [];
    new Function('location', 'importer', src.replace('import(', 'importer('))({ pathname }, (m) => imported.push(m));
    return imported;
  };
  assert.deepEqual(run('/'), ['virtual:sigmx-emdash-boot']);
  assert.deepEqual(run('/posts/a'), ['virtual:sigmx-emdash-boot']);
  assert.deepEqual(run('/_emdash/admin'), []);
  assert.deepEqual(run('/private/x'), []);
});

test('exclude: [] injects the boot script directly, like @sigmx/astro', () => {
  const { injected, updates } = run({ exclude: [], plugins: ['text', 'on'] });
  assert.equal(injected.length, 1);
  assert.equal(injected[0].src, bootScript({ plugins: ['text', 'on'] }));
  assert.equal(bootPlugin(updates), undefined);
});

test('client options pass through: auto mode and precompile register their vite plugins', () => {
  const { updates } = run({ plugins: 'auto', precompile: true });
  const names = updates.flatMap((u) => u.vite?.plugins ?? []).map((p) => p.name);
  assert.equal(names.filter((n) => n !== 'sigmx-emdash-boot').length, 2);
  for (const n of names) assert.match(n, /sigmx/);
  const plugin = bootPlugin(updates);
  const boot = plugin.load(plugin.resolveId('virtual:sigmx-emdash-boot'));
  assert.match(boot, /virtual:sigmx-plugins/);
  assert.match(boot, /link\[data-sigmx-expressions\]/, 'per-page expression tables still apply');
});

test('inject: false and entrypoint behave as in @sigmx/astro', () => {
  assert.equal(run({ inject: false }).injected.length, 0);
  const { injected, updates } = run({ entrypoint: '/src/sigmx.ts' });
  assert.equal(injected[0].src, guardScript(['/_emdash/']));
  const plugin = bootPlugin(updates);
  assert.equal(plugin.load(plugin.resolveId('virtual:sigmx-emdash-boot')), 'import "/src/sigmx.ts";');
});

test('the integration is named for EmDash and keeps the build hooks', () => {
  const integration = sigmx();
  assert.equal(integration.name, '@sigmx/emdash');
  assert.equal(typeof integration.hooks['astro:build:done'], 'function');
  assert.equal(typeof integration.hooks['astro:config:done'], 'function');
});

test('precompile with the admin guard still writes per-page tables and links each page to its own', async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const root = mkdtempSync(join(tmpdir(), 'sigmx-emdash-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'src'));
  mkdirSync(join(root, 'dist', 'posts'), { recursive: true });
  writeFileSync(join(root, 'dist', 'index.html'), '<html><head></head><body><b data-text="$a"></b></body></html>');
  writeFileSync(
    join(root, 'dist', 'posts', 'index.html'),
    '<html><head></head><body><b data-text="$b"></b></body></html>',
  );
  const integration = sigmx({ plugins: 'auto', precompile: true });
  const injected = [];
  const updates = [];
  integration.hooks['astro:config:setup']({
    injectScript: (_stage, src) => injected.push(src),
    updateConfig: (c) => updates.push(c),
    config: { root: pathToFileURL(`${root}/`).href },
  });
  integration.hooks['astro:config:done']({ config: { build: { assets: '_astro' }, base: '/' } });
  const logs = [];
  integration.hooks['astro:build:done']({
    dir: pathToFileURL(`${join(root, 'dist')}/`),
    logger: { info: (m) => logs.push(m) },
  });
  assert.equal(injected[0], guardScript(['/_emdash/']));
  assert.equal(readdirSync(join(root, 'dist', '_astro')).length, 2);
  assert.match(readFileSync(join(root, 'dist', 'index.html'), 'utf8'), /data-sigmx-expressions><\/head>/);
  // The guarded boot module is the one that reads the link.
  const plugin = bootPlugin(updates);
  assert.match(plugin.load(plugin.resolveId('virtual:sigmx-emdash-boot')), /link\[data-sigmx-expressions\]/);
  assert.match(logs[0], /2 tables for 2 pages/);
});

test('the client can be imported without booting and the virtual module ignores unrelated IDs', async () => {
  const client = await import('../dist/client.js');
  assert.equal(typeof client.createSigmx, 'function');
  assert.equal(bootPlugin(run().updates).load('unrelated'), undefined);
});
