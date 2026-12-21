import assert from 'node:assert/strict';
import { test } from 'node:test';
import { morph, syncAttributes } from '../../dist/plugins/server-events/morph.js';
import { app, mockFetch, tick, until } from './helpers.mjs';

test('server replay restores classes, ARIA and text until the binding changes', async (t) => {
  const { $, render } = app(t);
  $.open = false;
  $.label = 'ตั้งค่า';
  $.color = 'red';
  const el = await render(
    `<button data-text="$label" data-attr:aria-expanded="$open" data-class="{[$color]:true,'  ':true}"></button>`,
  );
  const next = el.cloneNode(false);
  next.removeAttribute('class');
  next.removeAttribute('aria-expanded');
  morph(el, next);
  assert.equal(el.getAttribute('aria-expanded'), 'false');
  assert.equal(el.textContent, $.label);
  assert.ok(el.classList.contains('red'));
  $.color = 'blue';
  assert.equal(el.className, 'blue');
  next.removeAttribute('data-text');
  next.textContent = 'server';
  morph(el, next);
  assert.equal(el.textContent, 'server');
});

test('rotation restores scroll and focus even when the browser loses them during a move', async (t) => {
  const { render } = app(t);
  const list = await render(`<div>${Array.from({ length: 8 }, (_, i) => `<input id="r${i}">`).join('')}</div>`);
  const next = list.cloneNode(true);
  next.append(...[...next.children].slice(0, 2));
  const field = list.firstElementChild;
  field.focus();
  field.scrollTop = 31;
  field.scrollLeft = 9;
  list.moveBefore = (node, ref) => {
    field.blur();
    field.scrollTop = field.scrollLeft = 0;
    list.insertBefore(node, ref);
  };
  morph(list, next);
  assert.equal(list.innerHTML, next.innerHTML);
  assert.equal(document.activeElement, field);
  assert.deepEqual([field.scrollTop, field.scrollLeft], [31, 9]);
});

test('morph synchronizes checked state and preserves SVG namespaces', () => {
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = false;
  const next = box.cloneNode();
  next.setAttribute('checked', '');
  morph(box, next);
  assert.equal(box.checked, true);
  const link = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  const wanted = link.cloneNode();
  const ns = 'http://www.w3.org/1999/xlink';
  wanted.setAttributeNS(ns, 'xlink:href', '#猫');
  syncAttributes(link, wanted);
  assert.equal(link.getAttributeNS(ns, 'href'), '#猫');
});

test('a failed storage write leaves the page reactive', async (t) => {
  const { render, $, errors } = app(t);
  const write = t.mock.method(localStorage, 'setItem', () => {
    throw new Error('quota');
  });
  $.value = 1;
  const item = await render('<p data-persist data-text="$value"></p>');
  $.value = 2;
  assert.ok(write.mock.callCount() >= 2);
  assert.equal(item.textContent, '2');
  assert.deepEqual(errors, []);
});

test('dynamic masks keep the middle caret and empty validity clears prior errors', async (t) => {
  const { render, $ } = app(t);
  $.pattern = '99-99';
  $.error = 'required';
  const input = await render('<input data-mask__dynamic="$pattern" data-custom-validity="$error">');
  input.value = '1234';
  input.setSelectionRange(1, 1);
  input.dispatchEvent(new Event('input'));
  assert.equal(input.selectionStart, 1);
  assert.equal(input.value, '12-34');
  $.pattern = null;
  $.error = null;
  assert.equal(input.value, '');
  assert.equal(input.validationMessage, '');
});

test('existing signals populate query strings and parent removal reaches child watchers', async (t) => {
  const url = location.href;
  t.after(() => history.replaceState(null, '', url));
  const { render, $ } = app(t);
  $.q = 'العربية';
  $.user = { name: 'a' };
  $.hits = 0;
  await render(`<div data-query-string:q data-on-signal-patch:user.name="$hits++" data-indicator="busy"></div>`);
  assert.equal(new URL(location.href).searchParams.get('q'), $.q);
  assert.equal($.busy, false);
  delete $.user;
  assert.equal($.hits, 1);
});

test('initially hidden transitions handle consecutive truthy values', async (t) => {
  const { $, render } = app(t);
  $.show = 1;
  const el = await render('<div style="display:none" data-transition="$show"></div>');
  $.show = 2;
  assert.equal(el.style.display, '');
});

test('numeric select options and zero-byte files keep their documented shapes', async (t) => {
  const { $, render } = app(t);
  $.n = 1;
  const select = await render(
    '<select data-bind:n><option>1</option><option>2</option></select><input type="file" data-bind:files>',
  );
  select.value = '2';
  select.dispatchEvent(new Event('change'));
  assert.equal($.n, 2);
  const input = select.nextElementSibling;
  t.mock.method(FileReader.prototype, 'readAsDataURL', function () {
    Object.defineProperty(this, 'result', { value: 'data:text/plain;base64,' });
    this.onloadend();
  });
  Object.defineProperty(input, 'files', { value: [new File([], 'ไทย.txt', { type: 'text/plain' })] });
  input.dispatchEvent(new Event('change'));
  await tick();
  assert.equal($.files[0].contents, '');
});

test('a failed request exhausts its exact retry budget and releases the indicator', async (t) => {
  const calls = mockFetch(t, () => {
    throw new Error('offline');
  });
  const { $, render, errors } = app(t);
  const button = await render(
    `<button data-indicator:busy data-on:click="@get('/offline',{retry:{attempts:1,interval:1}})"></button>`,
  );
  button.click();
  await until(() => errors.length > 0);
  assert.equal(calls.length, 2);
  assert.equal($.busy, false);
});
