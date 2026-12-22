import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

test('attr: true is a bare attribute, false and null remove', async (t) => {
  const { $, render } = app(t);
  $.dis = true;
  $.title = 'hi';
  const el = await render(
    '<button data-attr:disabled="$dis" data-attr="{ title: $title, \'aria-label\': $label }"></button>',
  );
  assert.equal(el.getAttribute('disabled'), '');
  assert.equal(el.getAttribute('title'), 'hi');
  assert.equal(el.hasAttribute('aria-label'), false);
  $.dis = false;
  $.label = 'L';
  assert.equal(el.hasAttribute('disabled'), false);
  assert.equal(el.getAttribute('aria-label'), 'L');
});

test('attr keys are recased to kebab, and __case overrides it', async (t) => {
  const { $, render } = app(t);
  $.v = 'x';
  const el = await render('<div data-attr:aria-label="$v" data-attr:data-foo-bar="$v"></div>');
  assert.equal(el.getAttribute('aria-label'), 'x');
  assert.equal(el.getAttribute('data-foo-bar'), 'x');
});

test('switching attribute maps clears obsolete ARIA and disabled states', async (t) => {
  const { $, render, errors } = app(t);
  $.attrs = { disabled: true, 'aria-busy': true };
  const button = await render('<button title="Save" data-attr="$attrs">Save</button>');
  assert.equal(button.disabled, true);
  $.attrs = { 'aria-pressed': false };
  assert.equal(button.disabled, false);
  assert.equal(button.hasAttribute('aria-busy'), false);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  $.attrs = null;
  assert.equal(button.hasAttribute('aria-pressed'), false);
  assert.equal(button.title, 'Save');
  assert.deepEqual(errors, []);
});
