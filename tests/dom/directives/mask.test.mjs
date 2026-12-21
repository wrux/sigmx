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
