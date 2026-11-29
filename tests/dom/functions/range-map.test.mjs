import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

test('@fit maps ranges; clamping and rounding are plain Math in the expression', async (t) => {
  const { $, render } = app(t);
  await render(
    '<div data-signals="{ a: @fit(5, 0, 10, 0, 100), b: Math.min(100, @fit(15, 0, 10, 0, 100)), c: Math.round(@fit(1, 0, 3, 0, 10)) }"></div>',
  );
  assert.equal($.a, 50);
  assert.equal($.b, 100);
  assert.equal($.c, 3);
});
