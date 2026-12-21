import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, tick } from '../helpers.mjs';

const fakeAnimate = (t) => {
  const calls = [];
  const proto = Element.prototype;
  const original = proto.animate;
  t.after(() => (proto.animate = original));
  proto.animate = (keyframes, options) => {
    const anim = { keyframes, options, cancelled: false, cancel: () => (anim.cancelled = true) };
    anim.finished = new Promise((r) => (anim.finish = () => r(anim)));
    calls.push(anim);
    return anim;
  };
  return calls;
};

test('transition sets display on mount and animates later flips, hiding after the exit animation', async (t) => {
  const calls = fakeAnimate(t);
  const { $, render } = app(t);
  $.open = false;
  const el = await render('<div style="display: flex" data-transition__duration.50ms="$open"></div>');
  assert.equal(el.style.display, 'none');
  assert.equal(calls.length, 0, 'no animation on mount');
  $.open = true;
  assert.equal(el.style.display, 'flex');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].keyframes[0], { opacity: 0 });
  assert.equal(calls[0].options.duration, 50);
  $.open = false;
  assert.equal(calls.length, 2);
  assert.equal(el.style.display, 'flex', 'stays visible until the exit animation finishes');
  calls[1].finish();
  await tick();
  assert.equal(el.style.display, 'none');
});

test('transition falls back to a plain display switch without the Web Animations API', async (t) => {
  const original = Element.prototype.animate;
  Element.prototype.animate = undefined;
  t.after(() => (Element.prototype.animate = original));
  const { $, render, errors } = app(t);
  $.open = false;
  const el = await render('<div data-transition="$open"></div>');
  $.open = true;
  assert.equal(el.style.display, '');
  $.open = false;
  assert.equal(el.style.display, 'none');
  assert.equal(errors.length, 0);
});

test('transition ignores dependency changes that keep the same outcome', async (t) => {
  const calls = fakeAnimate(t);
  const { $, render } = app(t);
  $.n = 5;
  await render('<div data-transition="$n > 3"></div>');
  $.n = 6;
  $.n = 7;
  assert.equal(calls.length, 0);
  $.n = 1;
  assert.equal(calls.length, 1);
});

test('a queued finish cannot hide a panel that reopened in the same turn', async (t) => {
  const calls = fakeAnimate(t);
  const { $, render } = app(t);
  $.open = true;
  const el = await render('<div data-transition="$open"></div>');
  $.open = false;
  calls[0].finish();
  $.open = true;
  await tick();
  assert.equal(el.style.display, '');
  assert.equal(el.hasAttribute('inert'), false);
  calls[1].finish();
  await tick();
  assert.equal(el.style.display, '');
});
