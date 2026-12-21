import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

// happy-dom has no CSS.supports; treat every property except the SVG `r` attribute as CSS.
const supportsCss = (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'CSS');
  t.after(() => original && Object.defineProperty(globalThis, 'CSS', original));
  const cssEscape = globalThis.CSS?.escape ?? ((s) => s);
  Object.defineProperty(globalThis, 'CSS', {
    value: { supports: (prop) => prop !== 'r', escape: cssEscape },
    configurable: true,
  });
};

test('animate applies the first value immediately, then tweens numeric changes to the target', async (t) => {
  supportsCss(t);
  const { $, render } = app(t);
  $.o = 0;
  const el = await render('<div data-animate:opacity__duration.40ms="$o"></div>');
  assert.equal(el.style.opacity, '0');
  const frames = [];
  t.mock.method(performance, 'now', () => 100);
  t.mock.method(globalThis, 'requestAnimationFrame', (fn) => frames.push(fn));
  $.o = 1;
  frames.shift()(120);
  assert.equal(el.style.opacity, '0.75');
  frames.shift()(140);
  assert.equal(el.style.opacity, '1');
  assert.equal(frames.length, 0);
});

test('animate applies non-numeric values and unit changes at once, and skips unchanged targets', async (t) => {
  supportsCss(t);
  const { $, render } = app(t);
  $.w = '10px';
  const el = await render('<div data-animate:width__duration.30ms="$w"></div>');
  assert.equal(el.style.width, '10px');
  $.w = 'auto';
  assert.equal(el.style.width, 'auto');
  $.w = '2em';
  assert.equal(el.style.width, '2em', 'different unit: no tween');
  $.w = '2em';
  assert.equal(el.style.width, '2em');
});
