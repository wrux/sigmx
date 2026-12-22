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
  const { injected, updates } = run({ plugins: 'auto', precompile: true, prefix: 'app-' });
  assert.equal(updates.length, 1);
  const plugins = updates[0].vite.plugins;
  assert.equal(plugins.length, 2);
  for (const p of plugins) assert.match(p.name, /sigmx/);
  assert.match(injected[0].src, /virtual:sigmx-plugins/);
  assert.match(injected[0].src, /virtual:sigmx-expressions/);
  assert.match(injected[0].src, /"app-"/);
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

test('the client entrypoint exposes the runtime and both plugin presets', async () => {
  const { all, minimal, plugins, createSigmx } = await import('../dist/client.js');
  assert.equal(typeof createSigmx, 'function');
  assert.ok(minimal.includes(plugins.text));
  assert.ok(all.includes(plugins.httpGet));
});

test('page tables support encoded project paths, custom plugins and repeated builds', async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const root = mkdtempSync(join(tmpdir(), 'sigmx 日本語 '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = join(root, 'dist');
  mkdirSync(out);
  writeFileSync(join(root, 'custom.ts'), "export const label = attribute({ name:'label' })");
  writeFileSync(join(root, 'template.txt'), '<span data-label="$名前"></span>');
  const hooks = sigmx({
    precompile: { include: ['template.txt'], extensions: ['.txt'], custom: { label: 'custom.ts' }, dir: false },
  }).hooks;
  hooks['astro:config:setup']({ config: { root: pathToFileURL(`${root}/`) }, updateConfig() {}, injectScript() {} });
  hooks['astro:config:done']({ config: { base: '/docs/', build: { assets: '/static/' } } });
  const build = () => hooks['astro:build:done']({ dir: pathToFileURL(`${out}/`), logger: { info() {} } });
  build();
  assert.deepEqual(readdirSync(out), []);
  const page = join(out, 'fragment.html');
  writeFileSync(page, '<b data-text="$b"></b>');
  build();
  const html = readFileSync(page, 'utf8');
  assert.match(html, /^<link .*href="\/docs\/static\//);
  const [file] = readdirSync(join(out, 'static'));
  assert.match(readFileSync(join(out, 'static', file), 'utf8'), /名前/);
  build();
  assert.equal(readFileSync(page, 'utf8'), html);
});

test('whole-site tables, disabled injection and custom entries skip the per-page writer', () => {
  for (const options of [
    { precompile: { perPage: false } },
    { precompile: true, inject: false },
    { precompile: true, entrypoint: 'app.ts' },
  ]) {
    const hooks = sigmx(options).hooks;
    hooks['astro:config:setup']({ config: { root: 'file:///tmp/site/' }, injectScript() {}, updateConfig() {} });
    hooks['astro:build:done']({ dir: new URL('https://unused.invalid/'), logger: { info: assert.fail } });
  }
});

test('precompilation inherits custom plugins and the discovery directory from auto mode', async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const root = mkdtempSync(join(tmpdir(), 'sigmx-auto-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'plugins'));
  writeFileSync(join(root, 'a.ts'), "export const alpha = attribute({name:'alpha'})");
  writeFileSync(join(root, 'plugins', 'b.ts'), "export const beta = attribute({name:'beta'})");
  writeFileSync(join(root, 'index.html'), '<i data-alpha="$a" data-beta="$b"></i>');
  let vite;
  sigmx({ plugins: 'auto', precompile: true, auto: { custom: { alpha: 'a.ts' }, dir: 'plugins' } }).hooks[
    'astro:config:setup'
  ]({
    config: { root: pathToFileURL(`${root}/`) },
    injectScript() {},
    updateConfig(c) {
      vite = c.vite;
    },
  });
  const plugin = vite.plugins.find((p) => p.name === 'sigmx-precompile');
  const code = plugin.load(plugin.resolveId('virtual:sigmx-expressions'));
  assert.match(code, /\$a/);
  assert.match(code, /\$b/);
});
