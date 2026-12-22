import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  builtinPlugins,
  customPluginMeta,
  discoverPluginMeta,
  generatePluginsModule,
  mentions,
  selectPlugins,
} from '../../dist/kernel/scan.js';

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

const loadSelection = (sel) => {
  const code = generatePluginsModule(sel).replace(
    '"sigmx/plugins"',
    JSON.stringify(new URL('../../dist/plugins/index.js', import.meta.url).href),
  );
  return import(moduleUrl(code));
};

test('opaque exports require an explicit selection and keep their exact module names', async () => {
  const from = moduleUrl(`const plugin = {name:'caption'}; export { plugin as "my-caption" }; export default plugin`);
  const custom = ['my-caption', 'default'].map((name) => ({ export: name, from }));
  assert.deepEqual(selectPlugins(['"undefined" @default() data-my-caption'], { custom }).plugins, []);
  for (const name of ['my-caption', 'default']) {
    const sel = selectPlugins(['<p data-text>'], { custom, always: [name] });
    const { plugins, report } = await loadSelection(sel);
    assert.deepEqual(
      plugins.map((p) => p.name),
      ['text', 'caption'],
    );
    assert.deepEqual(report.reasons, { [name]: 'always', text: 'used' });
  }
});

test('a shared export name selects each directive independently and loads both together', async () => {
  const source = "const attribute = p => p; export const text = attribute({name:'caption'})";
  const custom = discoverPluginMeta(source, moduleUrl(source));
  for (const [markup, expected] of [
    ['', []],
    ['<p data-text>', ['text']],
    ['<p data-caption>', ['caption']],
    ['<p data-caption data-text>', ['text', 'caption']],
  ]) {
    const sel = selectPlugins([markup], { custom });
    assert.deepEqual(
      sel.plugins.map((p) => p.name),
      expected,
    );
    const { plugins, report } = await loadSelection(sel);
    assert.deepEqual(
      plugins.map((p) => p.name),
      expected,
    );
    for (const [key, name] of [
      ['text', 'text'],
      ['custom:text', 'caption'],
    ]) {
      assert.equal(report.reasons[key], expected.includes(name) ? 'used' : undefined);
      assert.equal(report.unused.includes(key), !expected.includes(name));
    }
  }
});

test('only built-in network exports imply built-in patch handlers', () => {
  const custom = discoverPluginMeta(
    `export const httpGet = action({name:'fetchLocal'})
    export const applyState = handler({name:'localState'})`,
    '/local.js',
  );
  const scan = (source, always = []) => selectPlugins([source], { custom, always }).reasons;
  assert.deepEqual(scan('@fetchLocal()'), { 'custom:httpGet': 'used' });
  assert.deepEqual(scan('@get()'), { httpGet: 'used', applyElements: 'httpGet', applyState: 'httpGet' });
  assert.deepEqual(scan('', ['custom:httpGet']), { 'custom:httpGet': 'always' });
  assert.deepEqual(scan('', ['httpGet']), {
    httpGet: 'always',
    'custom:httpGet': 'always',
    applyElements: 'httpGet',
    applyState: 'httpGet',
  });
});

test('automatic and explicit discovery match dollar signs literally in plugin exports', () => {
  const source = "export const $save = action({name:'save'}); export const log$ = handler({name:'log'})";
  const found = discoverPluginMeta(source, '/custom.js');
  assert.deepEqual(
    found.map((p) => p.export),
    ['$save', 'log$'],
  );
  assert.deepEqual(customPluginMeta('$save', source, '/custom.js'), found[0]);
  assert.deepEqual(customPluginMeta('log$', source, '/custom.js'), found[1]);
});

test('only selected custom exports appear in the module and report even for object property names', async () => {
  const source = `const attribute = p => p;
    export const constructor = attribute({name:'chosen'});
    export const __proto__ = attribute({name:'forced'});
    export const toString = attribute({name:'absent'});`;
  const custom = discoverPluginMeta(source, moduleUrl(source));
  const sel = selectPlugins(['<p data-chosen>'], { custom, always: ['__proto__'] });
  assert.deepEqual(
    sel.plugins.map((p) => p.export),
    ['constructor', '__proto__'],
  );
  const { plugins, report } = await import(moduleUrl(generatePluginsModule(sel)));
  assert.deepEqual(plugins, [{ name: 'chosen' }, { name: 'forced' }]);
  assert.deepEqual(report.reasons, { constructor: 'used', ['__proto__']: 'always' });
  assert.ok(report.unused.includes('toString'));
});

for (const name of ['plugins', 'report']) {
  test(`custom export ${name} coexists with generated bindings and other imports`, async () => {
    const source = `const action = p => p;
      export const p1 = action({name:'first'});
      export const ${name} = action({name:'second'});`;
    const custom = discoverPluginMeta(source, moduleUrl(source));
    const sel = selectPlugins(['@first(); @second()'], { custom });
    const { plugins, report } = await import(moduleUrl(generatePluginsModule(sel)));
    assert.deepEqual(plugins, [{ name: 'first' }, { name: 'second' }]);
    assert.deepEqual(report.reasons, { p1: 'used', [name]: 'used' });
  });
}

test('builtin metadata covers every plugin with export and registered names', () => {
  const all = builtinPlugins();
  assert.ok(all.length >= 50);
  const get = all.find((p) => p.export === 'httpGet');
  assert.deepEqual([get.name, get.type, get.from], ['get', 'action', 'sigmx/plugins']);
  assert.equal(all.find((p) => p.export === 'className').name, 'class');
});

test('mentions: directives by prefix, functions by @name(, handlers by string', () => {
  const text = builtinPlugins().find((p) => p.export === 'text');
  assert.equal(mentions('<b data-text="$n">', text, ['data-']), true);
  assert.equal(mentions('<b app-text="$n">', text, ['data-']), false);
  assert.equal(mentions('<b app-text="$n">', text, ['data-', 'app-']), true);
  assert.equal(mentions('<b data-textual="x">', text, ['data-']), false);
  assert.equal(mentions('<b data-text__once="x">', text, ['data-']), true);
  const post = builtinPlugins().find((p) => p.export === 'httpPost');
  assert.equal(mentions('data-on:click="@post(\'/x\')"', post, ['data-']), true);
  assert.equal(mentions('mail me @post office', post, ['data-']), false);
});

test('selectPlugins: usage, implied dependencies, always, unused', () => {
  const sel = selectPlugins(
    ['<div data-signals="{n:1}"><b data-text="$n"></b><button data-on:click="@get(\'/x\')"></button></div>'],
    { always: ['persist'] },
  );
  const names = sel.plugins.map((p) => p.export);
  assert.deepEqual(names.sort(), ['applyElements', 'applyState', 'httpGet', 'on', 'persist', 'signals', 'text'].sort());
  assert.equal(sel.reasons.applyElements, 'httpGet');
  assert.equal(sel.reasons.persist, 'always');
  assert.equal(sel.reasons.text, 'used');
  assert.ok(sel.unused.includes('bind'));
  const boosted = selectPlugins(['<body data-boost>']);
  assert.deepEqual(
    boosted.plugins.map((p) => p.export).sort(),
    ['applyElements', 'applyState', 'boost', 'httpGet', 'httpPost'].sort(),
  );
});

test('custom plugins are read from source and selected only when used', () => {
  const src = `import { attribute, handler } from 'sigmx'
export const upper = attribute({ name: 'upper', value: 'required', literal: true, args: ['extra'], mount() {} })
export const toast = handler({ name: 'toast', handle() {} })`;
  const upper = customPluginMeta('upper', src, '/src/plugins.ts');
  assert.deepEqual([upper.name, upper.type, upper.literal, upper.args], ['upper', 'attribute', true, ['extra']]);
  const toast = customPluginMeta('toast', src, '/src/plugins.ts');
  assert.equal(toast.type, 'handler');
  const used = selectPlugins(['<p data-upper="$x"></p>', "stream.send({ event: 'sigmx-toast' })"], {
    custom: [upper, toast],
  });
  assert.deepEqual(
    used.plugins.map((p) => p.export),
    ['upper', 'toast'],
  );
  const unused = selectPlugins(['<p data-text="$x"></p>'], { custom: [upper, toast] });
  assert.deepEqual(
    unused.unused.filter((n) => ['upper', 'toast'].includes(n)),
    ['upper', 'toast'],
  );
  const mod = generatePluginsModule(used);
  assert.match(mod, /import \{ upper, toast \} from "\/src\/plugins.ts"/);
  assert.match(mod, /export const plugins = \[upper, toast\]/);
});

test('HTML attribute names are case-insensitive but action names are case-sensitive', () => {
  const { plugins } = selectPlugins(['<button DATA-ON:CLICK = "@GET()"><b DATA-TEXT="$a"></b></button>']);
  assert.deepEqual(plugins.map((p) => p.name).sort(), ['on', 'text']);
});

test('each network action independently includes both built-in patch handlers', () => {
  for (const verb of ['get', 'post', 'put', 'patch', 'delete', 'ws']) {
    const { plugins, reasons } = selectPlugins([`@${verb}('/events')`]);
    const action = verb === 'ws' ? 'websocket' : `http${verb[0].toUpperCase()}${verb.slice(1)}`;
    assert.deepEqual(plugins.map((p) => p.export).sort(), ['applyElements', 'applyState', action]);
    assert.deepEqual(reasons, { [action]: 'used', applyElements: action, applyState: action });
  }
});

test('separate files cannot accidentally form an action and handler strings do not enable network plugins', () => {
  const { plugins, unused, reasons } = selectPlugins(
    ['@po', 'st()', '"sigmx-patch-elements"', "'patch-signals'", '<b data-text>'],
    { always: ['missing', 'text'] },
  );
  assert.deepEqual(
    plugins.map((p) => p.export),
    ['text'],
  );
  assert.deepEqual(reasons, { text: 'always' });
  assert.deepEqual(
    unused,
    builtinPlugins()
      .map((p) => p.export)
      .filter((name) => name !== 'text'),
  );
});

test('typed multiline plugin declarations preserve argument order and skip missing names', () => {
  const source = `export  const  tag: Attribute =attribute (
    { name : 'tag', literal :true, args :['first',  "second",] })
    export const invalid = attribute({ value: 'required' })
    export const other=action({name:'other'})`;
  const from = '/plugins.ts';
  assert.equal(customPluginMeta('missing', source, from), undefined);
  assert.deepEqual(discoverPluginMeta(source, from), [
    { export: 'tag', name: 'tag', from, type: 'attribute', literal: true, args: ['first', 'second'] },
    { export: 'other', name: 'other', from, type: 'action', literal: undefined, args: undefined },
  ]);
});

test('multiple source modules preserve selection order across grouped imports', async () => {
  const custom = ['alpha', 'beta'].flatMap((name) => {
    const source = `const action = p => p; export const ${name} = action({name:'${name}'})`;
    return discoverPluginMeta(source, moduleUrl(source));
  });
  const sel = selectPlugins(['@beta() @alpha()'], { custom });
  const { plugins } = await import(moduleUrl(generatePluginsModule(sel)));
  assert.deepEqual(plugins, [{ name: 'alpha' }, { name: 'beta' }]);
});
