// The plugin registry: its index matches its files, `sigmx add` copies items into a project, and
// auto mode finds what was copied without being told about it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

test('scan CLI reads prefix, custom and always flags and writes an importable plugin list', (t) => {
  const root = project(t);
  writeFileSync(join(root, 'home.html'), '<p app-upper="$名前" app-text="$名前"></p>');
  writeFileSync(join(root, 'upper.ts'), "export const upper = attribute({name:'upper'})");
  const result = run(
    root,
    'scan',
    'home.html',
    '--prefix',
    'app-',
    '--always',
    'signals',
    '--custom',
    'upper=upper.ts',
    '--dir',
    'false',
    '--out',
    'selected.js',
  );
  assert.equal(result.code, 0, result.err);
  const code = readFileSync(join(root, 'selected.js'), 'utf8');
  for (const name of ['signals', 'text', 'upper']) assert.ok(code.includes(name));
  assert.match(result.out, /3 plugins/);
  assert.equal(run(root).code, 0);
  const invalid = run(root, 'unknown');
  assert.equal(invalid.code, 1);
  assert.match(invalid.out, /usage/);
});

test('always imports explicitly mapped plugins even when their metadata is unavailable', async (t) => {
  const root = project(t);
  const warnings = [];
  t.mock.method(console, 'warn', (msg) => warnings.push(msg));
  mkdirSync(join(root, 'src'));
  const file = join(root, 'src/custom.mjs');
  writeFileSync(
    file,
    `// data-text and @get() are examples, not template uses
    const make = name => ({ name });
    export const upper = make('upper');
    export { upper as text };
    export const unused = make('unused');`,
  );
  writeFileSync(join(root, 'index.html'), '<p data-upper></p>');
  const custom = { upper: 'src/custom.mjs', text: 'src/custom.mjs', unused: 'src/custom.mjs' };
  const options = { root, custom, log: false };
  const skipped = scanProject(options);
  assert.deepEqual(skipped.plugins, []);
  assert.ok(skipped.files.includes(file));
  assert.ok(warnings.some((w) => w.includes('upper') && w.includes('always')));
  const always = ['upper', 'custom:text'];
  const vite = sigmxAuto({ ...options, always });
  const code = vite.load(vite.resolveId('virtual:sigmx-plugins'));
  const cli = run(
    root,
    'scan',
    '--custom',
    'upper=src/custom.mjs,text=src/custom.mjs,unused=src/custom.mjs',
    '--always',
    always.join(','),
  );
  assert.equal(cli.code, 0, cli.err);
  assert.equal(cli.out, code);
  const linked = code.replace('"/src/custom.mjs"', JSON.stringify(pathToFileURL(file).href));
  const { plugins, report } = await import(`data:text/javascript,${encodeURIComponent(linked)}`);
  assert.deepEqual(
    plugins.map((p) => p.name),
    ['upper', 'upper'],
  );
  assert.deepEqual(report.reasons, { upper: 'always', 'custom:text': 'always' });
  assert.ok(report.unused.includes('unused'));
});

test('Vite virtual modules watch templates and plugin definitions without compiling plugin sources', async (t) => {
  const root = project(t);
  const warnings = [];
  t.mock.method(console, 'warn', (msg) => warnings.push(msg));
  const infos = [];
  t.mock.method(console, 'info', (msg) => infos.push(msg));
  const template = join(root, 'src', 'index.html');
  mkdirSync(join(root, 'src'));
  for (const name of ['.cache', 'node_modules']) {
    mkdirSync(join(root, 'src', name));
    writeFileSync(join(root, 'src', name, 'other.html'), '<b data-text="$ignored"></b>');
  }
  writeFileSync(template, `<b data-upper="$名前" data-bind:firstName data-text="$名前"></b>`);
  const plugin = join(root, 'src', 'upper.ts');
  writeFileSync(plugin, `export const upper = attribute({name:'upper'}); // data-text="$unused"`);
  writeFileSync(join(root, 'bad.ts'), 'export const bad = attribute({})');
  const options = { root, custom: { upper: plugin, bad: 'bad.ts', missing: 'bad.ts' } };
  for (const [vite, name] of [
    [sigmxAuto(options), 'plugins'],
    [sigmxPrecompile(options), 'expressions'],
  ]) {
    const id = vite.resolveId(`virtual:sigmx-${name}`);
    assert.equal(id, `\0virtual:sigmx-${name}`);
    assert.equal(vite.resolveId('other'), undefined);
    assert.equal(vite.load('other'), undefined);
    const watched = [];
    const code = vite.load.call({ addWatchFile: (f) => watched.push(f) }, id);
    assert.deepEqual(watched.sort(), [plugin, template, join(root, 'bad.ts')].sort());
    if (name === 'plugins') assert.match(code, /upper/);
    else {
      const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
      assert.deepEqual(Object.keys(table), ['$名前']);
      assert.equal(table.$名前({ 名前: '東京' }), '東京');
    }
  }
  assert.equal(infos.length, 1);
  assert.ok(warnings.some((w) => w.includes('firstName')));
  assert.ok(warnings.some((w) => w.includes('metadata')));
  const quiet = sigmxAuto({ ...options, log: false });
  quiet.load(quiet.resolveId('virtual:sigmx-plugins'));
  assert.equal(infos.length, 1);
  scanProject({ root, include: ['nothing'] });
  assert.ok(warnings.some((w) => w.includes('no source files')));
});

test('a watcher without a loaded graph skips reloads', () => {
  let add;
  sigmxAuto().configureServer({
    watcher: {
      on: (event, fn) => {
        if (event === 'add') add = fn;
      },
    },
    ws: { send: () => assert.fail() },
  });
  add(join(process.cwd(), 'new.html'));
  sigmxPrecompile().configureServer({ config: { root: process.cwd() } });
});

test('default project scanning is stable across reordered and repeated expressions', async (t) => {
  const root = project(t);
  writeFileSync(join(root, 'index.html'), '<p data-text="$b"></p><p data-text="$a"></p>');
  assert.match(run(root, 'scan').out, /text/);
  const { splitExpressionTables } = await import('../../dist/vite.js');
  const before = process.cwd();
  process.chdir(root);
  try {
    const plugin = sigmxPrecompile();
    const code = plugin.load(plugin.resolveId('virtual:sigmx-expressions'));
    assert.match(code, /\$b/);
    const result = splitExpressionTables([
      { file: 'a', html: '<b data-text="$b"></b><b data-text="$a"></b>' },
      { file: 'b', html: '<b data-text="$a"></b><b data-text="$b"></b>' },
    ]);
    assert.equal(result.modules.size, 1);
  } finally {
    process.chdir(before);
  }
});

test('an explicit plugin wins over duplicate exports in an absolute discovery directory', (t) => {
  const root = project(t);
  const dir = join(root, 'plugins');
  mkdirSync(dir);
  const warnings = [];
  t.mock.method(console, 'warn', (msg) => warnings.push(msg));
  writeFileSync(join(root, 'index.html'), '<p data-upper data-shadow data-ignored></p>');
  writeFileSync(join(root, 'chosen.ts'), "export const upper = attribute({name:'upper'})");
  writeFileSync(join(dir, 'shadow.ts'), "export const upper = attribute({name:'shadow'})");
  for (const name of ['fixture.d.ts', 'fixture.spec.js', 'fixture.test.mjs'])
    writeFileSync(join(dir, name), "export const ignored = attribute({name:'ignored'})");
  const selection = scanProject({ root, dir, custom: { upper: 'chosen.ts' } });
  assert.deepEqual(
    selection.plugins.map((p) => [p.name, p.from]),
    [['upper', '/chosen.ts']],
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /keeping the first.*shadow.ts/);
});
