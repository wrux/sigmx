import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileBody, functionCompiler } from '../../dist/kernel/compile.js';
import { extractExpressions, generateTable, lintSource } from '../../dist/kernel/precompile.js';
import { expressionKey, precompiled } from '../../dist/kernel/precompiled.js';
import { createStore } from '../../dist/kernel/state.js';

test('compileBody is the runtime body: strict mode against the root proxy', () => {
  const s = createStore();
  s.set('n', 2);
  const [body] = compileBody(functionCompiler, '$n = $n + 1; $n * 10', ['el', 'evt']);
  const fn = new Function('$', '__a', 'el', 'evt', body);
  assert.equal(fn(s.$, {}, null, null), 30);
  assert.equal(s.get('n'), 3);
  const [act] = compileBody(functionCompiler, "@post('/x', $n)", ['el', 'evt']);
  assert.deepEqual(new Function('$', '__a', 'el', 'evt', act)(s.$, { post: (...a) => a }, null, null), ['/x', 3]);
});

test('extractExpressions + generateTable + precompiled round trip', async () => {
  const html = `<div data-signals="{ n: 1 }"><b data-text="$n * 2"></b><button data-on:click__debounce.10ms="$n++"></button><i data-unknown="x"></i><input data-mask="(999) 99" data-mask__dynamic="$m"></div>`;
  const items = extractExpressions(html, [
    { name: 'signals' },
    { name: 'text' },
    { name: 'on' },
    { name: 'mask', literal: true },
  ]);
  assert.deepEqual(
    items.map((i) => i.src),
    ['{ n: 1 }', '$n * 2', '$n++', '$m'],
    'literal values are skipped unless __dynamic',
  );
  const mod = generateTable(items);
  const url = `data:text/javascript,${encodeURIComponent(mod)}`;
  const { table } = await import(url);
  assert.equal(Object.keys(table).length, 4);
  const s = createStore();
  const misses = [];
  const compile = precompiled(table, undefined, (src) => misses.push(src));
  compile('{ n: 1 }', ['el', 'evt'])(s, {}, null, null); // declare via signals-like evaluation
  const text = compile('$n * 2', ['el', 'evt']);
  s.set('n', 4);
  assert.equal(text(s, {}, null, null), 8);
  compile('$n++', ['el', 'evt'])(s, {}, null, null);
  assert.equal(s.get('n'), 5);
  assert.throws(() => compile('not in table', ['el', 'evt']));
  assert.deepEqual(misses, ['not in table']);
  assert.equal(expressionKey(' $n * 2 '), '$n * 2', 'ordinary expressions keep the trimmed source as their key');
  assert.deepEqual(lintSource('<input data-bind:firstName data-bind:last-name data-text="$firstName">'), [
    'data-bind:firstName: attribute names are lowercased by HTML; write the key in kebab-case',
  ]);
});

test('splitExpressionTables: each page gets its own expressions plus the ones no page shows', async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { splitExpressionTables } = await import('../../dist/vite.js');
  const root = mkdtempSync(join(tmpdir(), 'sigmx-pages-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'src'));
  // Source: one expression shared with a page, and one that only the server sends later.
  writeFileSync(join(root, 'src', 'Row.astro'), `<li data-text="$a"></li><li data-on:click="@post('/later')"></li>`);
  const pages = [
    { file: 'a.html', html: `<b data-text="$a"></b><i data-show="$onlyA &amp;&amp; $x"></i>` },
    { file: 'b.html', html: `<b data-text="$b"></b>` },
    { file: 'c.html', html: `<b data-text="$b"></b>` },
  ];
  const split = splitExpressionTables(pages, { root, dir: false });
  const tableOf = async (file) => {
    const url = `data:text/javascript,${encodeURIComponent(split.modules.get(split.pages.get(file)))}`;
    return Object.keys((await import(url)).table).sort();
  };
  assert.equal(split.shared, 1, 'only the server-sent expression is on no page');
  assert.deepEqual(
    await tableOf('a.html'),
    ['$a', '$onlyA && $x', "@post('/later')"],
    'entities decoded, shared one added',
  );
  assert.deepEqual(await tableOf('b.html'), ['$b', "@post('/later')"], "no other page's expressions");
  assert.equal(split.pages.get('b.html'), split.pages.get('c.html'), 'pages with the same set share one module');
  assert.equal(split.modules.size, 2);
  assert.match(split.pages.get('a.html'), /^sigmx-expressions\.[\w-]{10}\.js$/);
});

test('static HTML expression lookup matches browser case, whitespace, line endings and character references', () => {
  const items = extractExpressions(
    `<span DATA-TEXT \t=\n "'&#128;&#x93;🚀&#X94;' +\r\n $name"></span>
      <button Data-On:Click = '$count++'></button>
      <b data-text="'&#x81;&#159; &amp; &#65'"></b>`,
    [{ name: 'text' }, { name: 'on' }],
  );
  assert.deepEqual(
    items.map(({ src }) => src),
    ["'€“🚀”' +\n $name", '$count++', "'\u0081Ÿ & A'"],
  );
});

test('named references obey HTML attribute rules and compile under their decoded keys', async () => {
  const html = `<b data-text="'ไทย&nbsp;東京&NotEqualTilde; &copy! &copy= &copy2 &apos &AMP; &Amp; &constructor; &amp;lt;'"></b>`;
  const text = 'ไทย\u00a0東京≂\u0338 ©! &copy= &copy2 &apos & &Amp; &constructor; &lt;';
  const items = extractExpressions(html, [{ name: 'text' }]);
  assert.equal(items[0].src, `'${text}'`);
  const { table } = await import(`data:text/javascript,${encodeURIComponent(generateTable(items))}`);
  assert.equal(precompiled(table)(`'${text}'`, ['el', 'evt'])(createStore(), {}), text);
});

test('the same source sees the correct directive arguments regardless of extraction order', async () => {
  const src = "typeof patch === 'undefined' ? 'none' : patch.label";
  const params = ['el', 'evt'];
  const items = [[], ['patch'], ['other', 'patch'], ['patch', 'other']].map((extra) => ({
    src,
    params: [...params, ...extra],
  }));
  const store = createStore();
  const values = [null, undefined, { label: 'first' }, { label: 'second' }];
  for (const order of [items, items.toReversed()]) {
    const code = generateTable([...order, ...order]);
    const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
    const lookup = precompiled(table);
    for (const item of items) {
      const expected = compileBody(functionCompiler, src, item.params)[1](store.$, {}, ...values);
      assert.equal(lookup(` ${src}`, item.params)(store, {}, ...values), expected);
    }
    assert.equal(Object.keys(table).length, items.length);
    assert.equal(lookup(src, [...params, 'patch', 'added'])(store, {}, ...values), 'first');
  }
  assert.equal(precompiled({ [src]: () => 'old' })(src, [...params, 'patch'])(store, {}), 'old');
  assert.throws(() => precompiled({})(src), /Error: 6$/);
  const fallback = precompiled({}, (source, names) => () => [source, names]);
  assert.deepEqual(fallback(src, items[1].params)(), [src, items[1].params]);
});

test('page splitting retains server-only argument variants of expressions already on a page', async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { splitExpressionTables } = await import('../../dist/vite.js');
  const root = mkdtempSync(join(tmpdir(), 'sigmx-args-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = 'typeof patch';
  writeFileSync(join(root, 'index.html'), `<i data-on-signal-patch="${src}"></i>`);
  const pages = [
    { file: 'a', html: `<i data-text="${src}"></i>` },
    { file: 'b', html: '' },
  ];
  const split = splitExpressionTables(pages, { root });
  assert.equal(split.shared, 1);
  for (const { file } of pages) {
    const code = split.modules.get(split.pages.get(file));
    const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
    const lookup = precompiled(table);
    assert.equal(lookup(src, ['el', 'evt', 'patch'])(createStore(), {}, null, undefined, {}), 'object');
    if (file === 'a') assert.equal(lookup(src, ['el', 'evt'])(createStore(), {}, null, undefined), 'undefined');
    else assert.throws(() => lookup(src, ['el', 'evt']), /Error: 6$/);
  }
});

test('a missing argument binding cannot silently use a shorter expression', async () => {
  for (const src of ['typeof patch', String.raw`typeof p\u0061tch`]) {
    for (const params of [
      ['el', 'evt'],
      ['el', 'evt', 'first'],
    ]) {
      const code = generateTable([{ src, params }]);
      const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
      const misses = [];
      // The Astro integration installs a page table after creating the lookup.
      const target = Object.create(null);
      const lookup = precompiled(target, undefined, (s) => misses.push(s));
      Object.assign(target, table);
      assert.throws(() => lookup(src, [...params, 'patch']), /Error: 6$/);
      assert.deepEqual(misses, [src]);
      assert.equal(lookup(src, params)(createStore(), {}), 'undefined');
    }
  }
});
