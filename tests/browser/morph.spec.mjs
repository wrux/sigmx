import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Give each patch a clean same-origin document without starting the full in-page suite.
  await page.route('**/morph-fixture.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  );
  await page.goto('/morph-fixture.html');
  await page.evaluate(async () => {
    const { morph } = await import('/dist/plugins/index.js');
    window.patch = (html) => {
      const next = document.createElement('body');
      next.innerHTML = html;
      morph(document.body, next);
    };
  });
});

for (const [scenario, before, after] of [
  ['a keyed reorder', '<input id="field"><p id="status"></p>', '<p id="status"></p><input id="field">'],
  ['a sibling moving ahead of an unkeyed field', '<input><p id="status"></p>', '<p id="status"></p><input>'],
  ['a replacement wrapper', '<section><input id="field"></section>', '<article><input id="field"></article>'],
]) {
  test(`focus, selection and draft survive ${scenario}`, async ({ page }) => {
    const state = await page.evaluate(
      ({ before, after }) => {
        document.body.innerHTML = before;
        const input = document.querySelector('input');
        input.focus();
        input.value = 'unfinished';
        input.setSelectionRange(2, 6, 'backward');
        let blurs = 0;
        input.addEventListener('blur', () => blurs++);
        window.patch(after);
        const current = document.querySelector('input');
        return {
          html: document.body.innerHTML,
          same: current === input,
          focused: document.activeElement === current,
          blurs,
          draft: current.value,
          selection: [current.selectionStart, current.selectionEnd, current.selectionDirection],
        };
      },
      { before, after },
    );
    expect(state).toEqual({
      html: after,
      same: true,
      focused: true,
      blurs: 0,
      draft: 'unfinished',
      selection: [2, 6, 'backward'],
    });
  });
}

test('SVG use adds, changes and removes XLink independently of href', async ({ page }) => {
  const states = await page.evaluate(() => {
    const ns = 'http://www.w3.org/1999/xlink';
    document.body.innerHTML = '<svg><use href="#modern"></use></svg>';
    const original = document.querySelector('use');
    return ['#one', '#two', null].map((value) => {
      window.patch(`<svg><use href="#modern" ${value ? `xlink:href="${value}"` : ''}></use></svg>`);
      const use = document.querySelector('use');
      return [
        use === original,
        use.getAttributeNS(null, 'href'),
        use.getAttributeNS(ns, 'href'),
        use.hasAttributeNS(null, 'xlink:href'),
      ];
    });
  });
  expect(states).toEqual([
    [true, '#modern', '#one', false],
    [true, '#modern', '#two', false],
    [true, '#modern', null, false],
  ]);
});

test('a template-only patch changes the next clone', async ({ page }) => {
  const text = await page.evaluate(() => {
    document.body.innerHTML = '<section><template><b>old</b></template></section>';
    window.patch('<section><template><b>new</b></template></section>');
    return document.querySelector('template').content.cloneNode(true).textContent;
  });
  expect(text).toBe('new');
});

test('new and changed scripts execute once each across repeated patches', async ({ page }) => {
  const runs = await page.evaluate(() => {
    window.runs = [];
    for (const n of [1, 1, 2, 2]) window.patch(`<script>window.runs.push(${n})</script>`);
    return window.runs;
  });
  expect(runs).toEqual([1, 2]);
});

test('moving the next sibling inside its predecessor still patches the following footer', async ({ page }) => {
  const state = await page.evaluate(() => {
    document.body.innerHTML = '<div id="a"></div><input id="b"><footer>old</footer>';
    const input = document.querySelector('input');
    window.patch('<div id="a"><input id="b"></div><footer>new</footer>');
    return [document.body.innerHTML, document.querySelector('div > input') === input];
  });
  expect(state).toEqual(['<div id="a"><input id="b"></div><footer>new</footer>', true]);
});

for (const [type, initial, edited, updated] of [
  ['text', 'old', 'draft', 'new'],
  ['number', '1', '2', '3'],
  ['date', '2025-01-01', '2025-02-02', '2025-03-03'],
  ['time', '08:00', '10:00', '12:00'],
  ['range', '20', '40', '60'],
  ['color', '#112233', '#445566', '#778899'],
  ['email', 'a@example.org', 'b@example.org', 'c@example.org'],
  ['textarea', 'first', 'second', 'third'],
]) {
  test(`${type} keeps edits until the server changes the default and resets to the latest default`, async ({
    page,
  }) => {
    const states = await page.evaluate(
      ({ type, initial, edited, updated }) => {
        const html = (value, title) =>
          type === 'textarea'
            ? `<textarea title="${title}">${value}</textarea>`
            : `<input type="${type}" title="${title}" value="${value}">`;
        document.body.innerHTML = `<form>${html(initial, 'before')}</form>`;
        const form = document.querySelector('form');
        const field = form.firstElementChild;
        field.value = edited;
        const events = [];
        form.addEventListener('sigmx-prop-change', (event) => events.push(event.target.value));
        const snapshot = () => [form.firstElementChild === field, field.value, field.defaultValue, [...events]];
        const results = [];
        for (const value of [initial, updated, updated]) {
          window.patch(`<form>${html(value, 'after')}</form>`);
          results.push(snapshot());
        }
        field.value = edited;
        form.reset();
        results.push(snapshot());
        return results;
      },
      { type, initial, edited, updated },
    );
    const changed = [true, updated, updated, [updated]];
    expect(states).toEqual([[true, edited, initial, []], changed, changed, changed]);
  });
}

for (const [before, after] of [
  ['number', 'text'],
  ['date', 'text'],
  ['file', 'text'],
  ['text', 'number'],
  ['text', 'file'],
]) {
  test(`changing input type from ${before} to ${after} applies the new default using the new type`, async ({
    page,
  }) => {
    const result = await page.evaluate(
      ({ before, after }) => {
        document.body.innerHTML = `<input type="${before}">`;
        const value = after === 'file' ? '' : after === 'number' ? '42' : 'draft';
        const html = `<input type="${after}" value="${value}">`;
        const expected = document.createElement('div');
        expected.innerHTML = html;
        window.patch(html);
        const state = (input) => [input.type, input.value, input.defaultValue];
        return { actual: state(document.querySelector('input')), expected: state(expected.firstElementChild) };
      },
      { before, after },
    );
    expect(result.actual).toEqual(result.expected);
  });
}

test('a changed range and value use the new limits', async ({ page }) => {
  const result = await page.evaluate(() => {
    document.body.innerHTML = '<input type="range" max="10" value="5">';
    window.patch('<input type="range" max="100" value="80">');
    const input = document.querySelector('input');
    return [input.value, input.defaultValue, input.max];
  });
  expect(result).toEqual(['80', '80', '100']);
});

test('an attribute-only patch preserves a selected file', async ({ page }) => {
  await page.setContent('<input type="file" id="upload">');
  await page
    .locator('#upload')
    .setInputFiles({ name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('sample') });
  const state = await page.evaluate(() => {
    const field = document.querySelector('input');
    window.patch('<input type="file" id="upload" required>');
    return [field === document.querySelector('input'), field.required, field.files[0]?.name];
  });
  expect(state).toEqual([true, true, 'sample.txt']);
});

test('a radio group keeps its live choice when only labels change', async ({ page }) => {
  const state = await page.evaluate(() => {
    const html = '<input type="radio" name="g" checked><input type="radio" name="g">';
    document.body.innerHTML = html;
    document.querySelectorAll('input')[1].checked = true;
    window.patch(html.replaceAll('<input', '<input aria-label="option"'));
    return [...document.querySelectorAll('input')].map((input) => [input.checked, input.defaultChecked]);
  });
  expect(state).toEqual([
    [false, true],
    [true, false],
  ]);
});

test('reordering keyed options preserves a dirty multi-select and its reset defaults', async ({ page }) => {
  const state = await page.evaluate(() => {
    document.body.innerHTML =
      '<form><select multiple><option id="a" selected>A</option><option id="b">B</option></select></form>';
    const select = document.querySelector('select');
    select.value = 'B';
    window.patch('<form><select multiple><option id="b">B</option><option id="a" selected>A</option></select></form>');
    const selected = () => [...select.selectedOptions].map((option) => option.id);
    const live = selected();
    select.form.reset();
    return [live, selected()];
  });
  expect(state).toEqual([['b'], ['a']]);
});

test('a fragment with a closing body tag in a comment updates only the requested target', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { applyElements } = await import('/dist/plugins/index.js');
    const app = createSigmx({ autoStart: false, plugins: [applyElements] });
    document.body.innerHTML = '<header>keep</header><main>old</main>';
    try {
      app.runtime.handle('sigmx-patch-elements', {
        selector: 'main',
        mode: 'inner',
        elements: '<!-- </body> --><b>new</b>',
      });
      return document.body.innerHTML;
    } finally {
      app.destroy();
    }
  });
  expect(result).toBe('<header>keep</header><main><!-- </body> --><b>new</b></main>');
});

test('ignoring a subtree does not protect a removed sibling from deletion', async ({ page }) => {
  const result = await page.evaluate(() => {
    document.body.innerHTML = '<aside data-ignore-morph>local</aside><input id="gone">';
    window.patch('<aside data-ignore-morph><input id="gone"></aside>');
    return [document.querySelector('aside').textContent, document.querySelectorAll('input').length];
  });
  expect(result).toEqual(['local', 0]);
});

test.describe('server patch lifecycle', () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(async () => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { all } = await import('/dist/presets/all.js');
      const app = createSigmx({ autoStart: false, plugins: all });
      window.signals = app.$;
      app.apply(document.body);
      window.update = async (elements, selector = 'body', mode = 'inner') => {
        app.runtime.handle('sigmx-patch-elements', { selector, mode, elements });
        await new Promise((resolve) => queueMicrotask(resolve));
      };
    });
  });

  for (const [before, after, edit, expected, notify = true] of [
    ['type="text"', 'type="number"', '42', 42],
    ['type="number"', 'type="text"', '42', '42'],
    ['type="text"', 'type="number"', 'draft', ''],
    ['type="range" max="100"', 'type="range" max="50"', '80', 50],
    ['type="range" min="0"', 'type="range" min="60"', '20', 60],
    ['type="range" max="100"', 'type="range" max="90"', '80', 80, false],
  ]) {
    test(`binding follows ${before} to ${after} with live edit ${edit} and unchanged default`, async ({ page }) => {
      const result = await page.evaluate(
        async ({ before, after, edit }) => {
          const html = (attrs) => `<input data-bind:price value="10" ${attrs}>`;
          await window.update(html(before));
          const field = document.querySelector('input');
          field.value = edit;
          field.dispatchEvent(new Event('input'));
          const events = [];
          field.addEventListener('sigmx-prop-change', () => events.push(field.value));
          await window.update(html(after));
          await window.update(html(after));
          return [field === document.querySelector('input'), field.value, window.signals.price, events];
        },
        { before, after, edit },
      );
      expect(result).toEqual([true, String(expected), expected, notify ? [String(expected)] : []]);
    });
  }

  test('range step changes follow native rounding and only publish a changed value', async ({ page }) => {
    const result = await page.evaluate(async () => {
      await window.update('<input type="range" min="0" value="10" data-bind:price>');
      const field = document.querySelector('input');
      const native = field.cloneNode();
      native.value = field.value = '82';
      field.dispatchEvent(new Event('input'));
      native.step = '10';
      let events = 0;
      field.addEventListener('sigmx-prop-change', () => events++);
      await window.update('<input type="range" min="0" value="10" data-bind:price step="10">');
      return { expected: native.value, value: field.value, price: window.signals.price, events };
    });
    expect(result.value).toBe(result.expected);
    expect(result.price).toBe(Number(result.expected));
    expect(result.events).toBe(result.expected === '82' ? 0 : 1);
  });

  test('revealing a password respects a deferred change binding', async ({ page }) => {
    const result = await page.evaluate(async () => {
      await window.update('<input type="password" data-bind:secret__event.change>');
      const field = document.querySelector('input');
      field.value = 'pending';
      field.dispatchEvent(new Event('input'));
      await window.update('<input type="text" data-bind:secret__event.change>');
      const pending = window.signals.secret;
      field.dispatchEvent(new Event('change'));
      return { pending, committed: window.signals.secret };
    });
    expect(result.pending).toBeUndefined();
    expect(result.committed).toBe('pending');
  });

  test('changing the click expression replaces the handler once', async ({ page }) => {
    const result = await page.evaluate(async () => {
      window.signals.count = 0;
      const counts = [];
      for (const amount of [1, 5, 5, 1]) {
        await window.update(`<button id="action" data-on:click="$count += ${amount}">go</button>`);
        document.querySelector('button').click();
        counts.push(window.signals.count);
      }
      return counts;
    });
    expect(result).toEqual([1, 6, 11, 12]);
  });

  test('changing the binding and server value together leaves the old signal intact', async ({ page }) => {
    const result = await page.evaluate(async () => {
      await window.update('<input id="field" data-bind:first value="Alice">');
      await window.update('<input id="field" data-bind:second value="Bob">');
      return [window.signals.first, window.signals.second, document.querySelector('input').value];
    });
    expect(result).toEqual(['Alice', 'Bob', 'Bob']);
  });

  test('replacing the selected label updates the bound value when there is no explicit option value', async ({
    page,
  }) => {
    const result = await page.evaluate(async () => {
      await window.update('<select data-bind:choice><option selected>A</option><option>B</option></select>');
      await window.update('<select data-bind:choice><option>A</option><option selected>C</option></select>');
      return [document.querySelector('select').value, window.signals.choice];
    });
    expect(result).toEqual(['C', 'C']);
  });

  test('switching multiple on and off changes the signal shape even with the same option selected', async ({
    page,
  }) => {
    const result = await page.evaluate(async () => {
      const values = [];
      for (const attr of ['', 'multiple', '']) {
        await window.update(`<select id="lang" data-bind:lang ${attr}><option selected>ไทย</option></select>`);
        values.push(JSON.parse(JSON.stringify(window.signals.lang)));
      }
      return values;
    });
    expect(result).toEqual(['ไทย', ['ไทย'], 'ไทย']);
  });

  test('an inner option patch updates the bound selection exactly once', async ({ page }) => {
    const result = await page.evaluate(async () => {
      await window.update('<select id="lang" multiple data-bind:lang><option selected>ไทย</option></select>');
      const select = document.querySelector('#lang');
      let updates = 0;
      select.addEventListener('sigmx-prop-change', () => updates++);
      for (const label of ['First', 'Renamed'])
        await window.update(
          `<option value="日本語" selected>${label}</option><option selected>العربية</option>`,
          '#lang',
        );
      return { values: [...window.signals.lang], updates };
    });
    expect(result).toEqual({ values: ['日本語', 'العربية'], updates: 1 });
  });

  test('direct option patches keep the owning select in sync without duplicate notifications', async ({ page }) => {
    const result = await page.evaluate(async () => {
      await window.update(
        '<select id="lang" multiple data-bind:lang><optgroup label="A"><option id="a" selected>A</option></optgroup></select>',
      );
      const updates = [];
      document
        .querySelector('#lang')
        .addEventListener('sigmx-prop-change', () => updates.push([...window.signals.lang]));
      await window.update('<option id="a" selected>B</option>', '#a', 'outer');
      await window.update('<option id="b" selected>C</option>', 'optgroup', 'append');
      await window.update('<option>D</option>', '#b', 'after');
      await window.update('', '#a', 'remove');
      return updates;
    });
    expect(result).toEqual([['B'], ['B', 'C'], ['C']]);
  });

  for (const kind of ['option', 'optgroup']) {
    test(`moving a keyed ${kind} updates both fields in either traversal order`, async ({ page }) => {
      const states = await page.evaluate(async (kind) => {
        const row =
          kind === 'option'
            ? '<option id="move" selected>東京</option>'
            : '<optgroup id="move" label="City"><option selected>東京</option></optgroup>';
        const html = (left) => `<select id="left" data-bind:left multiple>${left ? row : ''}</select>
          <select id="right" data-bind:right multiple>${left ? '' : row}</select>`;
        await window.update(html(true));
        const original = document.querySelector('#move');
        const updates = [];
        document.addEventListener('sigmx-prop-change', (e) => updates.push(e.target.id));
        const states = [];
        for (const left of [false, true]) {
          await window.update(html(left));
          states.push({
            signals: [[...window.signals.left], [...window.signals.right]],
            live: [...document.querySelectorAll('select')].map((s) => [...s.selectedOptions].map((o) => o.value)),
            retained: original === document.querySelector('#move'),
            updates: updates.splice(0).sort(),
          });
        }
        return states;
      }, kind);
      expect(states).toEqual(
        [
          [[], ['東京']],
          [['東京'], []],
        ].map((values) => ({
          signals: values,
          live: values,
          retained: true,
          updates: ['left', 'right'],
        })),
      );
    });
  }

  test('switching a bound text field to a number updates the signal type on edit', async ({ page }) => {
    const result = await page.evaluate(async () => {
      await window.update('<input id="field" type="text" data-bind:qty>');
      await window.update('<input id="field" type="number" data-bind:qty>');
      const input = document.querySelector('input');
      input.value = '42';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return window.signals.qty;
    });
    expect(result).toBe(42);
  });

  test('data-ignore can be toggled around an existing listener', async ({ page }) => {
    const counts = await page.evaluate(async () => {
      window.signals.count = 0;
      const values = [];
      for (const attr of ['', 'data-ignore', '']) {
        await window.update(`<section ${attr}><button data-on:click="$count++">go</button></section>`);
        document.querySelector('button').click();
        values.push(window.signals.count);
      }
      return values;
    });
    expect(counts).toEqual([1, 1, 2]);
  });

  test('outer patches containing formatting whitespace retain the only keyed control', async ({ page }) => {
    const state = await page.evaluate(async () => {
      await window.update('<input id="field">');
      const field = document.querySelector('input');
      field.value = 'draft';
      await window.update('\n<input id="field" required>\n', '#field', 'outer');
      const current = document.querySelector('input');
      return [current === field, current.value, current.required];
    });
    expect(state).toEqual([true, 'draft', true]);
  });
});

test('moving a keyed scroll container preserves both scroll offsets', async ({ page }) => {
  const result = await page.evaluate(() => {
    const pane =
      '<div id="pane" style="width:80px;height:80px;overflow:auto"><div style="width:500px;height:500px"></div></div>';
    document.body.innerHTML = `<section>${pane}</section>`;
    const node = document.querySelector('#pane');
    node.scrollTo(30, 80);
    const before = [node.scrollLeft, node.scrollTop];
    window.patch(`<article>${pane}</article>`);
    return [before, node === document.querySelector('article > #pane'), node.scrollLeft, node.scrollTop];
  });
  expect(result).toEqual([[30, 80], true, 30, 80]);
});

test('a keyed custom element retains its shadow tree and private state when moved', async ({ page }) => {
  const result = await page.evaluate(() => {
    customElements.define(
      'draft-editor',
      class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: 'open' }).innerHTML = '<textarea></textarea>';
        }
      },
    );
    document.body.innerHTML = '<draft-editor id="editor"></draft-editor>';
    const editor = document.querySelector('#editor');
    const field = editor.shadowRoot.firstChild;
    field.value = 'draft';
    window.patch('<section><draft-editor id="editor" lang="en"></draft-editor></section>');
    const current = document.querySelector('section > #editor');
    return [
      editor === current,
      current.shadowRoot.firstChild === field,
      current.shadowRoot.firstChild.value,
      current.lang,
    ];
  });
  expect(result).toEqual([true, true, 'draft', 'en']);
});

for (const name of ['id', 'attributes', 'children', 'action', 'method', 'value', 'name']) {
  test(`form controls named ${name} do not interfere with patching the form`, async ({ page }) => {
    const state = await page.evaluate((name) => {
      const form = (title) => `<form id="profile" title="${title}"><input name="${name}"><span>${title}</span></form>`;
      document.body.innerHTML = form('before');
      const original = document.querySelector('form');
      const field = document.querySelector('input');
      field.value = 'draft';
      window.patch(form('after'));
      return [
        original === document.querySelector('form'),
        document.querySelector('form').title,
        document.querySelector('span').textContent,
        document.querySelector('input').value,
      ];
    }, name);
    expect(state).toEqual([true, 'after', 'after', 'draft']);
  });
}

test.describe('live directives across server renders', () => {
  for (const [name, directive, initial, expected, changed, final] of [
    ['textContent', 'data-text', 'local', 'local', 'next', 'next'],
    ['title', 'data-attr:title', 'local', 'local', 'next', 'next'],
    ['disabled', 'data-attr:disabled', true, true, false, false],
    ['className', 'data-class:active', true, 'active', false, ''],
    ['display', 'data-show', false, 'none', true, ''],
    ['color', 'data-style:color', 'red', 'red', 'blue', 'blue'],
  ]) {
    test(`replaying unchanged ${directive} keeps the current signal visible`, async ({ page }) => {
      const result = await page.evaluate(
        async ({ name, directive, initial, changed }) => {
          const { createSigmx } = await import('/dist/kernel/index.js');
          const { all } = await import('/dist/presets/all.js');
          const app = createSigmx({ autoStart: false, plugins: all });
          const markup = `<button id="item" ${directive}="$state"></button>`;
          document.body.innerHTML = markup;
          app.$.state = initial;
          app.apply(document.body);
          const field = document.querySelector('button');
          const read = () => (['color', 'display'].includes(name) ? field.style[name] : field[name]);
          const before = read();
          window.patch(markup);
          await new Promise((resolve) => queueMicrotask(resolve));
          const replay = read();
          app.$.state = changed;
          const after = read();
          app.destroy();
          return { before, replay, after, same: field === document.querySelector('button') };
        },
        { name, directive, initial, changed },
      );
      expect(result).toEqual({ before: expected, replay: expected, after: final, same: true });
    });
  }
});

test('editing continues at the selection after every server refresh', async ({ page }) => {
  await page.evaluate(() => window.patch('<input id="draft" value="abcd"><output>0</output>'));
  const field = page.locator('#draft');
  await field.focus();
  await field.evaluate((node) => node.setSelectionRange(1, 3));
  for (const [i, key] of [...'xyz'].entries()) {
    await page.evaluate(
      (n) => window.patch(`<input id="draft" value="abcd" title="${n}"><output>${n}</output>`),
      i + 1,
    );
    await page.keyboard.type(key);
    expect(await field.inputValue()).toBe(`a${'xyz'.slice(0, i + 1)}d`);
  }
});

test('a focused textarea retains backward selection when neighbouring content changes', async ({ page }) => {
  const result = await page.evaluate(() => {
    document.body.innerHTML = '<textarea id="note">original</textarea><small>before</small>';
    const field = document.querySelector('textarea');
    field.focus();
    field.value = 'edited text';
    field.setSelectionRange(1, 5, 'backward');
    window.patch('<textarea id="note" required>original</textarea><small>after</small>');
    return [
      document.activeElement === field,
      field.value,
      field.selectionStart,
      field.selectionEnd,
      field.selectionDirection,
      field.required,
    ];
  });
  expect(result).toEqual([true, 'edited text', 1, 5, 'backward', true]);
});

test('preserving a checkbox protects both the live state and the default used by reset', async ({ page }) => {
  const state = await page.evaluate(() => {
    document.body.innerHTML = '<form><input type="checkbox" checked></form>';
    const input = document.querySelector('input');
    input.checked = false;
    window.patch('<form><input type="checkbox" data-preserve-attr="checked"></form>');
    const live = input.checked;
    input.form.reset();
    return [live, input.defaultChecked, input.checked];
  });
  expect(state).toEqual([false, true, true]);
});

test('a validation handler can move focus to the error summary during a patch', async ({ page }) => {
  const result = await page.evaluate(() => {
    document.body.innerHTML = '<h2 id="errors" tabindex="-1">Errors</h2><input id="field" value="old">';
    const field = document.querySelector('input');
    field.focus();
    const order = [];
    document.addEventListener('focusin', (e) => order.push(e.target.id));
    field.addEventListener('sigmx-prop-change', () => document.querySelector('#errors').focus());
    window.patch('<h2 id="errors" tabindex="-1">Required</h2><input id="field" value="" aria-invalid="true">');
    return [document.activeElement.id, order];
  });
  expect(result).toEqual(['errors', ['errors']]);
});

for (const shadow of [false, true]) {
  test(`a moved ${shadow ? 'shadow' : 'light'} DOM editor keeps keyboard focus without moveBefore`, async ({
    page,
  }) => {
    const result = await page.evaluate((shadow) => {
      Object.defineProperty(Element.prototype, 'moveBefore', { value: undefined });
      const editor = shadow ? '<div id="edit"></div>' : '<textarea id="edit"></textarea>';
      document.body.innerHTML = `<section>${editor}</section>`;
      const host = document.querySelector('#edit');
      const field = shadow ? host.attachShadow({ mode: 'open' }).appendChild(document.createElement('textarea')) : host;
      field.value = 'unfinished';
      field.focus();
      field.setSelectionRange(2, 6, 'backward');
      window.patch(`<article>${editor}</article>`);
      return [
        field.getRootNode().activeElement === field,
        field.selectionStart,
        field.selectionEnd,
        field.selectionDirection,
      ];
    }, shadow);
    expect(result).toEqual([true, 2, 6, 'backward']);
    await page.keyboard.type('X');
    expect(await page.locator('textarea').inputValue()).toBe('unXshed');
  });
}

for (const mode of ['open', 'closed']) {
  test(`patching inside a shadow root (${mode}) keeps the draft and caret without moveBefore`, async ({ page }) => {
    const state = await page.evaluate(async (mode) => {
      const { morphInner } = await import('/dist/plugins/index.js');
      Object.defineProperty(Element.prototype, 'moveBefore', { value: undefined });
      const root = document.body.attachShadow({ mode });
      root.innerHTML =
        '<form><section><input id="draft"></section><input name="getRootNode"><input name="contains"></form>';
      const field = root.querySelector('#draft');
      field.value = 'draft text';
      field.focus();
      field.setSelectionRange(6, 10, 'backward');
      const next = document.createElement('template');
      next.innerHTML =
        '<article><input id="draft" required></article><input name="getRootNode"><input name="contains">';
      morphInner(root.firstChild, next.content);
      window.field = field;
      return [root.activeElement === field, field.required, field.selectionDirection];
    }, mode);
    expect(state).toEqual([true, true, 'backward']);
    await page.keyboard.type('saved');
    expect(await page.evaluate(() => window.field.value)).toBe('draft saved');
  });
}
