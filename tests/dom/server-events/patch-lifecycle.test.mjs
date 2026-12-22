import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attribute } from '../../../dist/kernel/index.js';
import { app, tick } from '../helpers.mjs';

const fixture = async (t, html) => {
  const instance = app(t);
  const host = await instance.render(`<main id="host">${html}</main>`);
  const patch = (elements) =>
    instance.sigmx.runtime.handle('sigmx-patch-elements', { selector: '#host', mode: 'inner', elements });
  t.after(() => assert.deepEqual(instance.errors, []));
  return { ...instance, host, patch };
};

const button = '<button id="action" data-on:click="$count++">go</button>';

for (const [name, next, increment] of [
  ['remove listener', '<button id="action">go</button>', 0],
  ['change text', button.replace('go', 'next'), 1],
  ['wrap control', `<section>${button}</section>`, 1],
  ['ignore control', button.replace('<button', '<button data-ignore'), 0],
  ['ignore parent', `<section data-ignore>${button}</section>`, 0],
]) {
  test(`patch lifecycle: ${name}, then restore the original directive`, async (t) => {
    const { host, patch, $ } = await fixture(t, button);
    $.count = 0;
    const action = host.firstElementChild;
    patch(next);
    await tick();
    assert.ok(host.querySelector('#action') === action);
    action.click();
    assert.equal($.count, increment);
    patch(button);
    await tick();
    action.click();
    assert.equal($.count, increment + 1);
  });
}

test('removing data-ignore enables unchanged directives inside the existing subtree', async (t) => {
  const { host, patch, $ } = await fixture(t, `<section data-ignore>${button}</section>`);
  $.count = 0;
  const action = host.querySelector('button');
  action.click();
  assert.equal($.count, 0);
  patch(`<section>${button}</section>`);
  await tick();
  assert.ok(host.querySelector('button') === action);
  action.click();
  assert.equal($.count, 1);
});

for (const [name, replacement] of [
  ['removed', ''],
  ['retagged', '<span id="action"></span>'],
  ['new id', '<button id="new"></button>'],
]) {
  test(`a ${name} node releases listeners and reactive effects before the id is reused`, async (t) => {
    const element = '<button id="action" data-on:click="$count++" data-text="$label"></button>';
    const { host, patch, $ } = await fixture(t, element);
    $.count = 0;
    $.label = 'first';
    const old = host.firstElementChild;
    assert.equal(old.textContent, 'first');
    patch(replacement);
    await tick();
    patch(element);
    await tick();
    const current = host.firstElementChild;
    assert.ok(current !== old);
    $.label = 'second';
    old.click();
    assert.equal($.count, 0);
    assert.equal(old.textContent, 'first');
    current.click();
    assert.equal($.count, 1);
    assert.equal(current.textContent, 'second');
  });
}

test('moving a mounted directive through multiple wrappers does not rerun init', async (t) => {
  const { host, patch, $ } = await fixture(t, '');
  $.mounts = 0;
  const field = '<input id="field" data-init="$mounts++">';
  patch(field);
  await tick();
  const original = host.firstElementChild;
  for (const tag of ['article', 'aside', 'section', 'div']) {
    patch(`<${tag}>${field}</${tag}>`);
    await tick();
    assert.ok(host.querySelector('input') === original);
    assert.equal($.mounts, 1);
  }
});

test('a changed default on a rebound field does not write into the previous signal', async (t) => {
  const { host, patch, $ } = await fixture(t, '<input id="field" data-bind:first value="Alice">');
  assert.equal($.first, 'Alice');
  patch('<input id="field" data-bind:second value="Bob">');
  await tick();
  assert.deepEqual([$.first, $.second, host.firstElementChild.value], ['Alice', 'Bob', 'Bob']);
  $.first = 'Carol';
  assert.equal(host.firstElementChild.value, 'Bob');
});

test('a removed binding cannot receive a later value from the same patch', async (t) => {
  const { host, patch, $ } = await fixture(t, '<input id="field" data-bind:name value="Alice">');
  patch('<input id="field" value="Bob">');
  await tick();
  assert.equal(host.firstElementChild.value, 'Bob');
  assert.equal($.name, 'Alice');
});

for (const [before, after, edited, expected] of [
  ['text', 'number', '42', 42],
  ['number', 'text', 'draft', 'draft'],
  ['text', 'checkbox', true, true],
  ['checkbox', 'text', 'new', 'new'],
]) {
  test(`bind reads the current input type after ${before} → ${after}`, async (t) => {
    const markup = (type) => `<input id="field" type="${type}" data-bind:field>`;
    const { host, patch, $ } = await fixture(t, markup(before));
    patch(markup(after));
    await tick();
    const field = host.firstElementChild;
    if (after === 'checkbox') field.checked = edited;
    else field.value = edited;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    assert.equal($.field, expected);
  });
}

for (const [name, options, expected] of [
  ['new selected option', '<option>A</option><option selected>C</option>', 'C'],
  ['selected option removed', '<option>B</option>', 'B'],
  ['selected option value changed', '<option selected value="changed">A</option><option>B</option>', 'changed'],
  ['selected option label changed', '<option selected>updated</option><option>B</option>', 'updated'],
]) {
  test(`bound select stays in sync after patch: ${name}`, async (t) => {
    const select = (content) => `<select id="field" data-bind:choice>${content}</select>`;
    const { host, patch, $ } = await fixture(t, select('<option selected>A</option><option>B</option>'));
    assert.equal($.choice, 'A');
    patch(select(options));
    await tick();
    assert.deepEqual([host.firstElementChild.value, $.choice], [expected, expected]);
  });
}

test('1,000 mounted controls release every document listener, effect and cleanup exactly once', async (t) => {
  const { sigmx, patch, $ } = await fixture(t, '');
  let mounts = 0;
  let disposals = 0;
  let calls = 0;
  let effects = 0;
  $.revision = 0;
  sigmx.use(
    attribute({
      name: 'probe',
      mount({ listen, effect, cleanup }) {
        mounts++;
        listen(document, 'probe', () => calls++);
        effect(() => {
          void $.revision;
          effects++;
        });
        cleanup(() => disposals++);
      },
    }),
  );
  const batch = '<button data-probe></button>'.repeat(50);
  for (let cycle = 1; cycle <= 20; cycle++) {
    patch(batch);
    await tick();
    assert.equal(mounts, cycle * 50);
    document.dispatchEvent(new Event('probe'));
    assert.equal(calls, mounts);
    patch('');
    await tick();
    assert.equal(disposals, mounts);
    const previous = effects;
    $.revision++;
    document.dispatchEvent(new Event('probe'));
    assert.equal(calls, mounts);
    assert.equal(effects, previous);
  }
  sigmx.destroy();
  assert.equal(disposals, 1000);
});
