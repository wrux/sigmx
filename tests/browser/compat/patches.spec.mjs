import { expect, test } from './fixture.mjs';

// htmx partials and out-of-band swaps use top-level ids in Sigmx.
for (const id of ['row', 'a.b', 'a:b', 'a[b]', '42', '東京', 'a b']) {
  test(`a multi-target response matches the literal id "${id}" and ignores missing targets`, async ({
    page,
    mount,
  }) => {
    await mount(`<div id="${id}">before</div><span id="other"></span><aside>leave</aside>`, { n: 0 });
    const result = await page.evaluate(async (id) => {
      const node = document.getElementById(id);
      window.app.runtime.handle('patch-elements', {
        elements: `<span id="other">second</span> text <b id="unknown">skip</b><div id="${id}"><button data-on:click="$n++">First</button></div>`,
      });
      await Promise.resolve();
      node.querySelector('button').click();
      return [node === document.getElementById(id), document.body.textContent, window.app.$.n];
    }, id);
    expect(result).toEqual([true, 'Firstsecondleave', 1]);
  });
}

for (const [name, contents, expected] of [
  ['standalone', '<script>window.log.push(1)</script>', [1]],
  ['inside', '<div><script>window.log.push(2)</script></div>', [2]],
  ['type', '<script type="text/javascript">window.log.push(3)</script>', [3]],
  ['data block', '<script type="application/json">{"ok":true}</script>', []],
  ['template', '<template><script>window.log.push(4)</script></template>', []],
  ['order', '<script>window.log.push(5)</script><article><script>window.log.push(6)</script></article>', [5, 6]],
  [
    'siblings',
    '<span id="ready">ok</span><script>window.log.push(document.querySelector("#ready").textContent)</script>',
    ['ok'],
  ],
]) {
  test(`server script activation handles ${name} content`, async ({ page, mount }) => {
    await mount('<main></main>');
    expect(
      await page.evaluate((elements) => {
        window.log = [];
        window.app.runtime.handle('patch-elements', { selector: 'main', mode: 'inner', elements });
        return window.log;
      }, contents),
    ).toEqual(expected);
  });
}

for (const [name, markup, selector, content] of [
  ['row', '<table><tbody></tbody></table>', 'tbody', '<tr><td>X</td></tr>'],
  ['cell', '<table><tbody><tr></tr></tbody></table>', 'tr', '<td>X</td>'],
  ['option', '<select></select>', 'select', '<option>X</option>'],
  ['group', '<select></select>', 'select', '<optgroup label="Group"><option>X</option></optgroup>'],
  ['list', '<ul></ul>', 'ul', '<li>X</li>'],
  ['SVG', '<main></main>', 'main', '<svg><text>X</text></svg>'],
  ['inline', '<main></main>', 'main', '<i>X</i><!--gap--><b></b>'],
]) {
  test(`fragment insertion and replay preserve ${name} nodes`, async ({ page, mount }) => {
    await mount(markup);
    const state = await page.evaluate(
      ({ selector, content }) => {
        const target = document.querySelector(selector);
        const patch = () => window.app.runtime.handle('patch-elements', { mode: 'inner', selector, elements: content });
        patch();
        const first = target.firstChild;
        patch();
        return [target.textContent, first === target.firstChild, target.innerHTML];
      },
      { selector, content },
    );
    expect(state).toEqual(['X', true, content]);
  });
}

// Alpine morph, x-for and x-if share identity and cleanup expectations with server-rendered rows.
for (const [name, order] of Object.entries({
  prepend: 'dabc',
  append: 'abcd',
  reverse: 'cba',
  rotate: 'bca',
  middle: 'adbc',
  remove: 'ac',
  replace: 'adc',
  clear: '',
  mixed: 'dca',
})) {
  test(`keyed list ${name} retains drafts, mounts additions once and retires removed rows`, async ({ page, mount }) => {
    await mount('<main></main>', { inits: 0 });
    const state = await page.evaluate(async (order) => {
      const patch = async (keys) => {
        const elements = [...keys]
          .map(
            (key) =>
              `<article id="${key}" data-init="$inits++"><input value="${key}"><i data-text="$label"></i></article>`,
          )
          .join('');
        window.app.runtime.handle('patch-elements', { selector: 'main', mode: 'inner', elements });
        await Promise.resolve();
      };
      window.app.$.label = 'before';
      await patch('abc');
      const old = [...document.querySelectorAll('article')];
      for (const el of old) el.querySelector('input').value += '!';
      await patch(order);
      await patch(order);
      window.app.$.label = 'after';
      return [
        [...document.querySelectorAll('article')].map((row) => [row.id, row.firstChild.value, row.textContent]),
        old.map((row) => [row.isConnected, row.textContent]),
        window.app.$.inits,
      ];
    }, order);
    expect(state).toEqual([
      [...order].map((key) => [key, key === 'd' ? key : `${key}!`, 'after']),
      [...'abc'].map((key) => [order.includes(key), order.includes(key) ? 'after' : 'before']),
      3 + Number(order.includes('d')),
    ]);
  });
}

for (const [mode, same] of [
  ['outer', true],
  ['replace', false],
]) {
  test(`${mode} updates an event expression and keeps exactly one listener`, async ({ page, mount }) => {
    await mount('<button id="item" data-on:click="$n++">Old</button>', { n: 0 });
    const state = await page.evaluate(async (mode) => {
      const old = document.querySelector('button');
      old.click();
      window.app.runtime.handle('patch-elements', {
        mode,
        elements: '<button id="item" data-on:click="$n+=10">New</button>',
      });
      await Promise.resolve();
      const current = document.querySelector('button');
      if (old !== current) old.click();
      current.click();
      return [old === current, window.app.$.n];
    }, mode);
    expect(state).toEqual([same, 11]);
  });
}

for (const mode of ['append', 'prepend', 'before', 'after', 'replace', 'remove']) {
  test(`patch mode ${mode} works on forms with matching field names`, async ({ page, mount }) => {
    const field = mode === 'replace' ? 'replaceWith' : mode;
    await mount(`<main><form id="edit"><input name="${field}">draft</form></main>`);
    const state = await page.evaluate((mode) => {
      window.app.runtime.handle('patch-elements', { selector: '#edit', mode, elements: '<b>new</b>' });
      const main = document.querySelector('main');
      return [main.textContent, !!main.querySelector('form b')];
    }, mode);
    expect(state).toEqual(
      {
        append: ['draftnew', true],
        prepend: ['newdraft', true],
        before: ['newdraft', false],
        after: ['draftnew', false],
        replace: ['new', false],
        remove: ['', false],
      }[mode],
    );
  });
}

test('a form with DOM method names preserves a draft through keyed patches and removal', async ({ page, mount }) => {
  const controls = [
    'getAttribute',
    'getAttributeNames',
    'setAttribute',
    'getAttributeNode',
    'removeAttribute',
    'hasAttribute',
    'querySelector',
    'querySelectorAll',
    'contains',
    'closest',
    'insertBefore',
    'isEqualNode',
    'remove',
  ]
    .map((name) => `<input name="${name}">`)
    .join('');
  await mount(`<form id="edit" data-attr:dir="$direction" lang="en" title="old"><input id="draft">${controls}</form>`, {
    direction: 'rtl',
  });
  await page.evaluate(() => document.getElementById('draft').focus());
  await page.keyboard.insertText('東京');
  const state = await page.evaluate((controls) => {
    const original = document.activeElement;
    const patch = (args) => window.app.runtime.handle('patch-elements', args);
    patch({
      elements: `<form id="edit" data-attr:dir="$direction" lang="ja">${controls}<section><input id="draft"></section></form>`,
    });
    const form = document.getElementById('edit');
    const draft = document.querySelector('section #draft');
    const result = [form.lang, form.title, form.dir, draft === original, draft.value, document.activeElement === draft];
    patch({ selector: 'body', mode: 'inner', elements: '' });
    return [...result, form.isConnected];
  }, controls);
  expect(state).toEqual(['ja', '', 'rtl', true, '東京', true, false]);
});
