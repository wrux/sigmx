import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attribute, createSigmx } from '../../dist/kernel/index.js';
import { essentials } from '../../dist/presets/essentials.js';
import { minimal } from '../../dist/presets/minimal.js';
import { app } from './helpers.mjs';

for (const [name, plugins] of Object.entries({ minimal, essentials })) {
  test(`${name} renders and updates mixed-script text without parsing markup`, async (t) => {
    const { render, errors } = app(t, { plugins });
    const el = await render(
      `<button data-signals="{ 名前: 'أهلاً' }" data-text="$名前" data-on:click="$名前 = '&lt;b&gt;ไทย&lt;/b&gt;'"></button>`,
    );
    assert.equal(el.textContent, 'أهلاً');
    el.click();
    assert.equal(el.textContent, '<b>ไทย</b>');
    assert.equal(el.children.length, 0);
    assert.deepEqual(errors, []);
  });
}

for (const entry of ['standalone', 'standalone-compact']) {
  test(`${entry} starts when the document is ready and cleans up on destroy`, async (t) => {
    const before = Object.getOwnPropertyDescriptor(document, 'readyState');
    Object.defineProperty(document, 'readyState', { configurable: true, value: 'loading' });
    t.after(() => {
      if (before) Object.defineProperty(document, 'readyState', before);
      else delete document.readyState;
      delete globalThis.sigmx;
      document.body.replaceChildren();
    });
    document.body.innerHTML = '<span data-text="$value">waiting</span>';
    const { sigmx } = await import(`../../dist/${entry}.js`);
    t.after(() => sigmx.destroy());
    assert.equal(globalThis.sigmx, sigmx);
    sigmx.$.value = 'loaded';
    assert.equal(document.body.textContent, 'waiting');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    assert.equal(document.body.textContent, 'loaded');
    sigmx.destroy();
    sigmx.$.value = 'late';
    assert.equal(document.body.textContent, 'loaded');
  });
}

test('late plugins can handle absent keys and report failures through the default handler', (t) => {
  const errors = [];
  t.mock.method(console, 'error', (e) => errors.push(e.message));
  const instance = createSigmx({ autoStart: false });
  t.after(() => instance.destroy());
  const el = document.createElement('span');
  el.setAttribute('data-example', '');
  instance.apply(el);
  let key;
  instance.use(
    attribute({
      name: 'example',
      mount(ctx) {
        key = ctx.cased();
        throw new Error('plugin error');
      },
    }),
  );
  assert.equal(key, '');
  assert.deepEqual(errors, ['plugin error']);
});
