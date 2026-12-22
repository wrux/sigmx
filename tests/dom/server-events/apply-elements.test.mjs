import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, tick } from '../helpers.mjs';

const handle = (sigmx, name, data) => sigmx.runtime.handle(`sigmx-${name}`, data);

test('patch-elements without a selector morphs top-level elements by id', async (t) => {
  const { sigmx, render } = app(t);
  const el = await render('<div><p id="a">1</p><p id="b">2</p></div>');
  const a = el.querySelector('#a');
  handle(sigmx, 'patch-elements', { elements: '<p id="a" class="x">one</p>\n<p id="b">two</p>' });
  assert.equal(el.querySelector('#a'), a);
  assert.equal(a.textContent, 'one');
  assert.equal(a.className, 'x');
  assert.equal(el.querySelector('#b').textContent, 'two');
});

test('patch-elements modes against a selector', async (t) => {
  const { sigmx, render } = app(t);
  const el = await render('<div><ul id="l"><li>a</li></ul><p class="two">x</p><p class="two">y</p></div>');
  handle(sigmx, 'patch-elements', { selector: '#l', mode: 'append', elements: '<li>b</li>' });
  handle(sigmx, 'patch-elements', { selector: '#l', mode: 'prepend', elements: '<li>0</li>' });
  assert.equal(el.querySelector('#l').textContent, '0ab');
  handle(sigmx, 'patch-elements', { selector: '#l', mode: 'inner', elements: '<li>only</li>' });
  assert.equal(el.querySelector('#l').innerHTML, '<li>only</li>');
  handle(sigmx, 'patch-elements', { selector: '#l', mode: 'before', elements: '<h2>title</h2>' });
  handle(sigmx, 'patch-elements', { selector: '#l', mode: 'after', elements: '<small>after</small>' });
  assert.equal(el.children[0].tagName, 'H2');
  assert.equal(el.children[2].tagName, 'SMALL');
  handle(sigmx, 'patch-elements', { selector: '.two', mode: 'outer', elements: '<p class="two">z</p>' });
  assert.deepEqual(
    [...el.querySelectorAll('.two')].map((p) => p.textContent),
    ['z', 'z'],
    'every match is patched',
  );
  handle(sigmx, 'patch-elements', { selector: '.two', mode: 'remove' });
  assert.equal(el.querySelectorAll('.two').length, 0);
  handle(sigmx, 'patch-elements', { selector: '#l', mode: 'replace', elements: '<ol id="l"><li>r</li></ol>' });
  assert.equal(el.querySelector('#l').tagName, 'OL');
});

test('patch-elements rejects a selector-less non-outer mode and ignores missing targets', async (t) => {
  const { sigmx, render } = app(t);
  await render('<div></div>');
  assert.throws(() => handle(sigmx, 'patch-elements', { mode: 'sideways', elements: '<p></p>' }));
  assert.throws(() => handle(sigmx, 'patch-elements', { mode: 'append', elements: '<p></p>' }), /Error: 13$/);
  handle(sigmx, 'patch-elements', { elements: '<p id="missing"></p>' });
  handle(sigmx, 'patch-elements', { selector: '#nope', mode: 'inner', elements: '<p></p>' });
});

test('patch-elements applies mounted directives inside new markup', async (t) => {
  const { sigmx, $, render } = app(t);
  $.n = 1;
  const el = await render('<div><p id="host"></p></div>');
  handle(sigmx, 'patch-elements', { elements: '<p id="host"><span data-text="$n"></span></p>' });
  await tick();
  assert.equal(el.querySelector('span').textContent, '1');
  $.n = 2;
  assert.equal(el.querySelector('span').textContent, '2');
});

test('patch-elements updates a full document response', async (t) => {
  const originalHtml = document.documentElement.outerHTML;
  const { sigmx } = app(t);
  t.after(() => {
    document.documentElement.innerHTML = originalHtml.match(/<html[^>]*>([\s\S]*)<\/html>/i)?.[1] ?? '';
    document.documentElement.removeAttribute('data-theme');
  });
  document.head.innerHTML = '<meta name="keep" content="same"><meta name="old" content="remove">';
  document.body.innerHTML = '<main id="page">old</main>';
  handle(sigmx, 'patch-elements', {
    elements:
      '<!doctype html><html data-theme="dark"><head><meta name="keep" content="same"><title>New title</title></head><body><main id="page">new</main></body></html>',
  });
  assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
  assert.equal(document.head.querySelector('meta[name="old"]'), null);
  assert.ok(document.head.querySelector('meta[name="keep"]'));
  assert.equal(document.head.querySelector('title')?.textContent, 'New title');
  assert.equal(document.body.querySelector('#page')?.textContent, 'new');
});

for (const [mode, expected] of [
  ['append', 'old12'],
  ['prepend', '21old'],
  ['before', '12old'],
  ['after', 'old21'],
  ['inner', '2'],
  ['outer', '2'],
  ['replace', '2'],
]) {
  test(`repeated ${mode} patches reach every selector match in order`, async (t) => {
    const { sigmx, render, errors } = app(t);
    const root = await render(
      '<main><section><p class="slot">old</p></section><section><p class="slot">old</p></section></main>',
    );
    for (const n of [1, 2]) {
      const elements = mode === 'outer' || mode === 'replace' ? `<p class="slot">${n}</p>` : `<b>${n}</b>`;
      handle(sigmx, 'patch-elements', { mode, selector: '.slot', elements });
    }
    assert.deepEqual(
      [...root.children].map((section) => section.textContent),
      [expected, expected],
    );
    assert.deepEqual(errors, []);
  });
}

for (const mode of ['outer', 'replace']) {
  test(`selectorless ${mode} handles three adjacent targets and skips a missing id`, async (t) => {
    const { sigmx, render } = app(t);
    const root = await render('<main><p id="a">a</p><p id="b">b</p><p id="c">c</p></main>');
    const old = [...root.children];
    handle(sigmx, 'patch-elements', {
      mode,
      elements: '<p id="a">1</p><p id="b">2</p><p id="c">3</p><p id="missing">4</p>',
    });
    assert.equal(root.textContent, '123');
    assert.deepEqual(
      [...root.children].map((node, i) => node === old[i]),
      Array(3).fill(mode === 'outer'),
    );
  });
}

for (const elements of [
  '<!-- </body> --><b>new</b>',
  '<textarea>literal </html></textarea>',
  '<p title="</head>">new</p>',
]) {
  test(`closing tag text in a fragment cannot replace the page: ${elements}`, async (t) => {
    const original = [...document.body.childNodes];
    t.after(() => document.body.replaceChildren(...original));
    const { sigmx, render } = app(t);
    const root = await render('<main><aside>untouched</aside><div id="slot">old</div></main>');
    const slot = root.lastElementChild;
    const expected = document.createElement('div');
    expected.innerHTML = elements;
    handle(sigmx, 'patch-elements', { mode: 'inner', selector: '#slot', elements });
    assert.ok(root.isConnected, 'fragment replaced the page');
    assert.equal(root.firstElementChild.textContent, 'untouched');
    assert.equal(slot.innerHTML, expected.innerHTML);
  });
}

test('replaying an identical server patch mounts a click directive only once', async (t) => {
  const { sigmx, $, render, errors } = app(t);
  $.count = 0;
  const root = await render('<div id="host"></div>');
  for (let i = 0; i < 5; i++) {
    handle(sigmx, 'patch-elements', {
      selector: '#host',
      mode: 'inner',
      elements: '<button id="btn" data-on:click="$count++">go</button>',
    });
    await tick();
  }
  root.firstElementChild.click();
  assert.equal($.count, 1);
  assert.deepEqual(errors, []);
});

test('selection notifications track the field shape and value across whole and partial patches', async (t) => {
  const { sigmx, $, render } = app(t);
  const el = await render('<select id="lang" data-bind:lang><option selected>A</option></select>');
  const seen = [];
  el.addEventListener('sigmx-prop-change', () => seen.push(Array.isArray($.lang) ? [...$.lang] : $.lang));
  const patch = (mode, elements, selector = '#lang') => handle(sigmx, 'patch-elements', { selector, mode, elements });
  patch('outer', '<select id="lang" multiple data-bind:lang><option selected>A</option></select>');
  patch('inner', '<option id="a" selected>B</option>');
  patch('append', '<option selected>C</option>');
  patch('append', '<option>D</option>');
  patch('remove', '', '#a');
  assert.deepEqual(seen, [['A'], ['B'], ['B', 'C'], ['C']]);
});
