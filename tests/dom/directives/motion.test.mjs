// motion.ts is the engine shared by animate, collapse and transition; these cover what it does for all three.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, until } from '../helpers.mjs';

const reducedMotion = (t) => {
  const original = window.matchMedia;
  t.after(() => (window.matchMedia = original));
  window.matchMedia = (q) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} });
};

test('prefers-reduced-motion makes every motion directive apply changes at once', async (t) => {
  reducedMotion(t);
  const { $, render } = app(t);
  $.open = false;
  $.o = 0;
  const el = await render(
    '<div><div id="c" data-collapse="$open"></div><div id="t" data-transition="$open"></div><div id="a" data-animate:opacity="$o"></div></div>',
  );
  const [c, tr, a] = el.children;
  $.open = true;
  $.o = 1;
  assert.equal(c.style.height, '');
  assert.equal(c.style.overflow, '');
  assert.equal(tr.style.display, '');
  assert.equal(a.style.opacity, '1');
  assert.equal(c.getAnimations().length + tr.getAnimations().length, 0);
});

test('a reversal mid-animation replaces the running animation and settles on the latest outcome', async (t) => {
  const { $, render } = app(t);
  $.open = false;
  const el = await render('<div data-collapse__duration.40ms="$open"><p>c</p></div>');
  $.open = true;
  const [first] = el.getAnimations();
  $.open = false;
  assert.equal(first.playState, 'idle', 'the opening animation is cancelled');
  assert.equal(el.getAnimations().length, 1);
  await until(() => el.getAnimations().length === 0, 1000);
  assert.equal(el.style.height, '0px');
  assert.equal(el.style.overflow, 'hidden');
});

test('unmounting mid-animation cancels it and restores the inline styles', async (t) => {
  const { $, render } = app(t);
  $.open = false;
  const el = await render('<div style="height: 2rem" data-collapse__duration.40ms="$open"></div>');
  $.open = true;
  const [anim] = el.getAnimations();
  el.removeAttribute('data-collapse__duration.40ms');
  await until(() => anim.playState === 'idle', 1000);
  assert.equal(el.style.height, '2rem');
  assert.equal(el.style.overflow, '');
});

for (const name of ['transition', 'collapse']) {
  test(`${name} respects changes to the server's inert attribute`, async (t) => {
    reducedMotion(t);
    const { $, render, sigmx } = app(t);
    $.open = true;
    const el = await render(`<section id="panel" data-${name}="$open"></section>`);
    for (const inert of [true, false]) {
      sigmx.runtime.handle('sigmx-patch-elements', {
        elements: `<section id="panel" data-${name}="$open" ${inert ? 'inert' : ''}></section>`,
      });
      assert.equal(el.hasAttribute('inert'), inert);
      $.open = false;
      assert.ok(el.hasAttribute('inert'));
      $.open = true;
      assert.equal(el.hasAttribute('inert'), inert);
    }
  });
}
