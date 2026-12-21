import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, tick, until } from '../helpers.mjs';

test('on-raf runs every frame until unmounted', async (t) => {
  const { $, render } = app(t);
  $.frames = 0;
  const el = await render('<div data-on-raf="$frames++"></div>');
  await until(() => $.frames >= 2, 3000);
  el.remove();
  await tick();
  const n = $.frames;
  await tick(60);
  assert.equal($.frames, n);
});

test('destroying the app from a frame leaves no next frame queued', async (t) => {
  const frames = new Map();
  let seq = 0;
  t.mock.method(globalThis, 'requestAnimationFrame', (fn) => {
    frames.set(++seq, fn);
    return seq;
  });
  t.mock.method(globalThis, 'cancelAnimationFrame', (id) => frames.delete(id));
  const { render, sigmx, errors } = app(t);
  const el = await render('<div data-on-raf="el.stop()"></div>');
  el.stop = sigmx.destroy;
  assert.equal(frames.size, 1);
  const [[id, run]] = frames;
  frames.delete(id);
  run(0);
  assert.deepEqual(errors, []);
  assert.equal(frames.size, 0);
});
