import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

test('scroll-into-view calls scrollIntoView with the modifiers and can focus', async (t) => {
  const { render } = app(t);
  const calls = [];
  const proto = Element.prototype;
  const original = proto.scrollIntoView;
  t.after(() => (proto.scrollIntoView = original));
  proto.scrollIntoView = (o) => {
    calls.push(o);
  };
  const el = await render(
    '<div><input data-scroll-into-view__instant__vstart__focus><p data-scroll-into-view></p></div>',
  );
  assert.deepEqual(calls, [
    { behavior: 'instant', block: 'start' },
    { behavior: 'smooth', block: 'center' },
  ]);
  assert.equal(document.activeElement, el.querySelector('input'));
});

test('reduced motion overrides smooth scrolling and CSS auto behaviour', async (t) => {
  const { render } = app(t);
  const calls = [];
  t.mock.method(window, 'matchMedia', () => ({ matches: true }));
  t.mock.method(Element.prototype, 'scrollIntoView', (o) => calls.push(o.behavior));
  await render(
    '<div><p data-scroll-into-view></p><p data-scroll-into-view__smooth></p><p data-scroll-into-view__auto></p></div>',
  );
  assert.deepEqual(calls, ['instant', 'instant', 'instant']);
});
