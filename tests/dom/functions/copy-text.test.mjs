import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

test('@clipboard writes text', async (t) => {
  const written = [];
  const original = navigator.clipboard;
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (s) => written.push(s) },
    configurable: true,
  });
  t.after(() => Object.defineProperty(navigator, 'clipboard', { value: original, configurable: true }));
  const { $, render } = app(t);
  $.text = 'from a signal';
  const el = await render(
    '<div><button id="a" data-on:click="@clipboard(\'plain\')"></button><button id="b" data-on:click="@clipboard($text)"></button></div>',
  );
  el.querySelector('#a').click();
  el.querySelector('#b').click();
  assert.deepEqual(written, ['plain', 'from a signal']);
});
