import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

const input = (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

test('mask formats as the user types and bind sees the formatted value; __dynamic follows a signal', async (t) => {
  const { $, render } = app(t);
  const el = await render('<input data-mask="(999) 999-9999" data-bind:phone>');
  input(el, '5551234567');
  assert.equal(el.value, '(555) 123-4567');
  assert.equal($.phone, '(555) 123-4567');
  input(el, '55a5');
  assert.equal(el.value, '(555', 'non-matching characters are skipped');
  $.pattern = '99-99';
  const dyn = await render('<input data-mask__dynamic="$pattern">');
  input(dyn, '1234');
  assert.equal(dyn.value, '12-34');
  $.pattern = '9.9.9';
  assert.equal(dyn.value, '1.2.3', 'reformatted when the pattern changes');
});

test('mask defers input and pattern changes until composition ends, including cancellation', async (t) => {
  const { $, render } = app(t);
  $.pattern = '9999';
  const el = await render('<input data-mask__dynamic="$pattern" data-bind:code>');
  for (const committed of ['1234', '']) {
    el.dispatchEvent(new Event('compositionstart'));
    input(el, '１２３４');
    assert.equal(el.value, '１２３４');
    $.pattern = '99-99';
    assert.equal(el.value, '１２３４');
    input(el, committed);
    assert.equal(el.value, committed);
    el.dispatchEvent(new Event('compositionend'));
    assert.equal(el.value, committed ? '12-34' : '');
    assert.equal($.code, el.value);
    $.pattern = '9999';
  }
});

test('an emoji literal already typed consumes both code units before adding a separator', async (t) => {
  const { render } = app(t);
  const el = await render('<input data-mask="📞-99">');
  input(el, '📞');
  assert.equal(el.value, '📞');
  input(el, '📞12');
  assert.equal(el.value, '📞-12');
});

test('a stripped mask literal does not trigger a loop of unchanged input events', async (t) => {
  const { render } = app(t);
  const el = await render('<input data-mask="9&#10;9">');
  let events = 0;
  el.addEventListener(
    'input',
    (event) => {
      if (++events > 3) event.stopImmediatePropagation();
    },
    true,
  );
  input(el, '12');
  assert.equal(el.value, '12');
  assert.equal(events, 1);
});

test('letter and alphanumeric slots skip punctuation and accept mixed case', async (t) => {
  const { render } = app(t);
  const el = await render('<input data-mask="aa-**">');
  input(el, '7z!A#3_q');
  assert.equal(el.value, 'zA-3q');
});

test('formatting preserves a middle caret, advances an end caret and bubbles once', async (t) => {
  const { render, stage, errors } = app(t);
  const el = await render('<input data-mask="99-99">');
  const changes = [];
  stage.addEventListener('input', (e) => changes.push(e.target.value));
  // Keep the original input local so only the mask's notification bubbles.
  el.value = '1234';
  el.dispatchEvent(new Event('input'));
  assert.equal(el.selectionStart, 5);
  el.value = '5678';
  el.setSelectionRange(1, 1);
  el.dispatchEvent(new Event('input'));
  assert.equal(el.selectionStart, 1);
  const email = await render('<input type="email" data-mask="99-99">');
  email.value = '8765';
  email.dispatchEvent(new Event('input'));
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
  );
  assert.deepEqual(changes, ['12-34', '56-78', '87-65']);
});

test('a null dynamic mask clears its value and a stable mask skips value writes', async (t) => {
  const { render, $ } = app(t);
  $.pattern = '99-99';
  const el = await render('<input data-mask__dynamic="$pattern" value="12-34">');
  const writes = t.mock.setter(HTMLInputElement.prototype, 'value');
  el.dispatchEvent(new Event('input'));
  assert.equal(writes.mock.callCount(), 0);
  $.pattern = null;
  assert.equal(el.value, '');
});
