// The plugin registry: its index matches its files, `sigmx add` copies items into a project, and
// auto mode finds what was copied without being told about it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { discoverPluginMeta } from '../../dist/kernel/scan.js';
import { scanProject, sigmxAuto, sigmxPrecompile } from '../../dist/vite.js';

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const cli = join(dist, 'cli.js');
const { items } = JSON.parse(readFileSync(join(dist, 'registry/registry.json'), 'utf8'));

const project = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sigmx-registry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const run = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('every registry item ships as .ts and .js, and exports exactly the plugins its index lists', () => {
  assert.ok(items.length >= 8);
  for (const item of items) {
    for (const ext of ['.ts', '.js']) {
      const file = join(dist, 'registry', item.file.replace(/\.ts$/, ext));
      const found = discoverPluginMeta(readFileSync(file, 'utf8'), `/${item.file}`).map((p) => p.export);
      assert.deepEqual(found.sort(), Object.keys(item.exports).sort(), `${item.name}${ext}`);
    }
  }
});

test('the .js copies keep the explanatory comments', () => {
  for (const item of items) {
    const js = readFileSync(join(dist, 'registry', item.file.replace(/\.ts$/, '.js')), 'utf8');
    assert.match(js, /^\/\/ /, `${item.name}.js starts with its comment`);
  }
});

test('discoverPluginMeta reads every plugin in a file, with names and kinds', () => {
  const source = readFileSync(join(dist, 'registry/track.ts'), 'utf8');
  const meta = discoverPluginMeta(source, '/src/sigmx/track.ts');
  assert.deepEqual(
    meta.map((p) => [p.export, p.name, p.type, p.from]),
    [
      ['track', 'track', 'attribute', '/src/sigmx/track.ts'],
      ['trackFunction', 'track', 'action', '/src/sigmx/track.ts'],
      ['trackHandler', 'track', 'handler', '/src/sigmx/track.ts'],
    ],
  );
  const disclosure = discoverPluginMeta(readFileSync(join(dist, 'registry/disclosure.ts'), 'utf8'), '/x');
  assert.equal(disclosure[0].literal, true);
});

test('sigmx add with no names lists the registry by category', (t) => {
  const { code, out } = run(project(t), 'add');
  assert.equal(code, 0);
  for (const item of items) assert.match(out, new RegExp(`\\b${item.name}\\b`));
  assert.match(out, /Overlays/);
});

test('sigmx add copies .js by default and .ts when the project has a tsconfig', (t) => {
  const js = project(t);
  assert.equal(run(js, 'add', 'disclosure', 'announce').code, 0);
  assert.ok(existsSync(join(js, 'src/sigmx/disclosure.js')));
  assert.ok(existsSync(join(js, 'src/sigmx/announce.js')));
  assert.equal(
    readFileSync(join(js, 'src/sigmx/disclosure.js'), 'utf8'),
    readFileSync(join(dist, 'registry/disclosure.js'), 'utf8'),
  );

  const ts = project(t);
  writeFileSync(join(ts, 'tsconfig.json'), '{}');
  assert.equal(run(ts, 'add', 'dialog').code, 0);
  assert.ok(existsSync(join(ts, 'src/sigmx/dialog.ts')));
  assert.equal(run(ts, 'add', 'focus', '--js').code, 0);
  assert.ok(existsSync(join(ts, 'src/sigmx/focus.js')));
});

test('sigmx add never overwrites your copy unless told to', (t) => {
  const dir = project(t);
  run(dir, 'add', 'stickfit');
  const file = join(dir, 'src/sigmx/stickfit.js');
  writeFileSync(file, '// mine now\n');
  const again = run(dir, 'add', 'stickfit');
  assert.equal(again.code, 1);
  assert.match(again.out, /already exists/);
  assert.equal(readFileSync(file, 'utf8'), '// mine now\n');
  assert.equal(run(dir, 'add', 'stickfit', '--force').code, 0);
  assert.notEqual(readFileSync(file, 'utf8'), '// mine now\n');
});

test('sigmx add rejects unknown names and honours --dir', (t) => {
  const dir = project(t);
  const bad = run(dir, 'add', 'nope');
  assert.equal(bad.code, 1);
  assert.match(bad.err, /no registry plugin named "nope"/);
  assert.equal(run(dir, 'add', 'location', '--dir', 'app/plugins').code, 0);
  assert.ok(existsSync(join(dir, 'app/plugins/location.js')));
});

test('auto mode ships a copied plugin only when the markup uses it', (t) => {
  const dir = project(t);
  run(dir, 'add', 'disclosure', 'announce', 'track');
  writeFileSync(join(dir, 'src/page.html'), '<div data-disclosure><button aria-controls="m">Menu</button></div>');
  const sel = scanProject({ root: dir, log: false });
  const shipped = sel.plugins.map((p) => p.export);
  assert.ok(shipped.includes('disclosure'));
  // Each plugin's own file names it (comments, `name: 'announce'`), which must not count as use.
  for (const unused of ['announce', 'announceFunction', 'track', 'trackFunction', 'trackHandler'])
    assert.ok(!shipped.includes(unused), `${unused} should not ship`);
  assert.equal(sel.plugins.find((p) => p.export === 'disclosure').from, '/src/sigmx/disclosure.js');
});

test('auto mode: a server event in server code ships its handler; dir: false turns discovery off', (t) => {
  const dir = project(t);
  run(dir, 'add', 'announce');
  mkdirSync(join(dir, 'src/server'), { recursive: true });
  writeFileSync(join(dir, 'src/server/save.ts'), "stream.event('sigmx-announce', { message: 'Saved' })");
  assert.ok(scanProject({ root: dir }).plugins.some((p) => p.export === 'announce'));
  assert.ok(!scanProject({ root: dir, dir: false }).plugins.some((p) => p.export === 'announce'));
});

test('sigmx scan --dir points discovery at another folder', (t) => {
  const dir = project(t);
  run(dir, 'add', 'dialog', '--dir', 'lib/ui');
  writeFileSync(join(dir, 'index.html'), '<dialog id="d" data-dialog></dialog>');
  assert.doesNotMatch(run(dir, 'scan', 'index.html').out, /dialog/);
  assert.match(
    run(dir, 'scan', 'index.html', '--dir', 'lib/ui').out,
    /import \{ dialog \} from "\/lib\/ui\/dialog\.js"/,
  );
});

test('in dev, adding or removing a source file rebuilds the plugin modules and reloads the page', () => {
  const root = '/project';
  for (const [plugin, id] of [
    [sigmxAuto({ root }), '\0virtual:sigmx-plugins'],
    [sigmxPrecompile({ root }), '\0virtual:sigmx-expressions'],
  ]) {
    const listeners = {};
    const invalidated = [];
    const sent = [];
    const graph = {
      getModuleById: (m) => (m === id ? { id: m } : undefined),
      invalidateModule: (mod) => invalidated.push(mod.id),
    };
    plugin.configureServer({
      config: { root },
      moduleGraph: graph,
      environments: { client: { moduleGraph: graph } },
      watcher: { on: (event, fn) => (listeners[event] = fn) },
      ws: { send: (msg) => sent.push(msg.type) },
    });
    listeners.add('/project/src/sigmx/dialog.ts');
    listeners.unlink('/project/src/pages/old.astro');
    // Files that cannot change the selection are ignored.
    listeners.add('/project/node_modules/x/index.js');
    listeners.add('/project/src/logo.png');
    listeners.add('/elsewhere/src/a.ts');
    assert.deepEqual(invalidated, [id, id, id, id], plugin.name);
    assert.deepEqual(sent, ['full-reload', 'full-reload'], plugin.name);
  }
});
