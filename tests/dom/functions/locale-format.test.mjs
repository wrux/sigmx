import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

test('@intl formats through Intl and rejects unknown kinds', async (t) => {
  const { $, render, errors } = app(t);
  await render(
    "<div data-signals=\"{ money: @intl('NumberFormat', 1234.5, { style: 'currency', currency: 'USD' }, 'en-US'), list: @intl('ListFormat', ['a', 'b'], { type: 'conjunction' }, 'en'), plural: @intl('PluralRules', 1, undefined, 'en') }\"></div>",
  );
  assert.equal($.money, '$1,234.50');
  assert.equal($.list, 'a and b');
  assert.equal($.plural, 'one');
  await render('<div data-init="@intl(\'nope\', 1)"></div>');
  assert.match(errors.at(-1).message, /: 17$/);
});

test('relative dates and missing localized names match the native Intl API', async (t) => {
  const { $, render, errors } = app(t);
  await render(
    `<div data-signals="{ when: @intl('RelativeTimeFormat', [-2, 'day'], {}, 'ar'), missing: @intl('DisplayNames', 'qaa', {type: 'language', fallback: 'none'}, 'ja') }"></div>`,
  );
  assert.deepEqual(errors, []);
  assert.equal($.when, new Intl.RelativeTimeFormat('ar').format(-2, 'day'));
  assert.equal($.missing, '');
});
