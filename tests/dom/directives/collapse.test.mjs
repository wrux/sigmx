import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, until } from '../helpers.mjs';

test('collapse settles closed and open, animating height in between', async (t) => {
  const { $, render } = app(t);
  $.open = false;
  const el = await render('<div data-collapse__duration.30ms="$open"><p>content</p></div>');
  assert.equal(el.style.height, '0px');
  assert.equal(el.style.overflow, 'hidden');
  assert.equal(el.getAnimations().length, 0, 'no animation on mount');
  $.open = true;
  const [anim] = el.getAnimations();
  assert.equal(anim.effect.getTiming().duration, 30);
  assert.equal(el.style.overflow, 'hidden', 'overflow stays hidden while it animates');
  await until(() => el.style.height === '', 1000);
  assert.equal(el.style.overflow, '');
  assert.equal(el.getAnimations().length, 0);
  $.open = false;
  assert.equal(el.style.overflow, 'hidden');
  await until(() => el.style.height === '0px', 1000);
  assert.equal(el.getAnimations().length, 0);
});

test('collapse ignores changes that do not flip the outcome', async (t) => {
  const { $, render } = app(t);
  $.n = 0;
  const el = await render('<div data-collapse__duration.10ms="$n > 2"></div>');
  assert.equal(el.style.height, '0px');
  $.n = 1;
  assert.equal(el.getAnimations().length, 0, 'still closed: nothing animated');
  $.n = 3;
  assert.equal(el.getAnimations().length, 1);
  await until(() => el.style.height === '', 1000);
});
