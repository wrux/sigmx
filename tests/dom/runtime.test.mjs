import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attribute, handler, parseAttr } from '../../dist/kernel/index.js';
import { text } from '../../dist/plugins/index.js';
import { app, lastEvent, tick, until } from './helpers.mjs';

test('parseAttr splits plugin, key and modifiers', () => {
  assert.deepEqual(parseAttr('on:click__debounce.300ms__prevent'), {
    plugin: 'on',
    key: 'click',
    mods: new Map([
      ['debounce', ['300ms']],
      ['prevent', []],
    ]),
  });
  assert.deepEqual(parseAttr('text'), { plugin: 'text', key: undefined, mods: new Map() });
  assert.equal(parseAttr('signals:user.name').key, 'user.name');
});

test('a configurable attribute prefix, or several', async (t) => {
  const custom = app(t, { prefix: 'app-' });
  custom.$.n = 5;
  const el = await custom.render('<span app-text="$n"></span><i data-text="$n"></i>');
  assert.equal(el.textContent, '5');
  assert.equal(el.nextElementSibling.textContent, '', 'other prefixes are ignored');
  const both = app(t, { prefix: ['data-', 'alt-'] });
  both.$.n = 7;
  const el2 = await both.render('<span alt-text="$n"></span><i data-text="$n"></i>');
  assert.equal(el2.textContent, '7');
  assert.equal(el2.nextElementSibling.textContent, '7');
  assert.equal(both.sigmx.runtime.attr('on'), 'data-on', 'the first prefix is primary');
});

test('ignore skips a subtree', async (t) => {
  const { $, render } = app(t);
  $.n = 1;
  const el = await render(
    '<div><section data-ignore><span data-text="$n"></span></section><b data-text="$n"></b></div>',
  );
  assert.equal(el.querySelector('span').textContent, '');
  assert.equal(el.querySelector('b').textContent, '1');
});

test('changing an attribute remounts it; removing it unmounts', async (t) => {
  const { $, render } = app(t);
  $.n = 2;
  const el = await render('<b data-text="$n"></b>');
  el.setAttribute('data-text', '$n * 10');
  await tick();
  assert.equal(el.textContent, '20');
  el.removeAttribute('data-text');
  await tick();
  $.n = 3;
  assert.equal(el.textContent, '20', 'no longer bound');
});

test('one failing expression is reported and does not stop the others', async (t) => {
  const { $, render, errors } = app(t);
  $.n = 4;
  const el = await render('<div><i data-text="this is not js (("></i><b data-text="$n"></b></div>');
  assert.equal(el.querySelector('b').textContent, '4');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].info.plugin, 'text');
  assert.equal(errors[0].info.el, el.querySelector('i'));
});

test('expressions see el, evt and can call actions; unknown actions are reported', async (t) => {
  const { $, render, errors } = app(t);
  const el = await render(
    '<button data-on:click="$tag = el.tagName; $type = evt.type"></button><button data-on:click="@nope()"></button>',
  );
  el.click();
  assert.equal($.tag, 'BUTTON');
  assert.equal($.type, 'click');
  el.nextElementSibling.click();
  assert.match(errors.at(-1).message, /: 4$/);
});

test('plugins can report later failures; an async mount that rejects is reported too', async (t) => {
  const later = attribute({
    name: 'later',
    mount: ({ report }) => {
      setTimeout(() => report(new Error('from a callback')), 1);
    },
  });
  const asyncMount = attribute({
    name: 'async-mount',
    mount: async () => {
      throw new Error('async');
    },
  });
  const { render, errors } = app(t, { plugins: [later, asyncMount] });
  const el = await render('<div data-later data-async-mount></div>');
  await until(() => errors.length === 2);
  assert.deepEqual(errors.map((e) => e.message).sort(), ['async', 'from a callback']);
  assert.equal(errors.find((e) => e.message === 'async').info.el, el);
});

test('use() registers plugins late and applies them to already-observed roots', async (t) => {
  const { $, sigmx, render } = app(t, { plugins: [] });
  $.n = 9;
  const el = await render('<span data-text="$n"></span>');
  assert.equal(el.textContent, '', 'no text plugin yet');
  sigmx.use(text);
  assert.equal(el.textContent, '9');
  const shout = attribute({
    name: 'shout',
    value: 'required',
    mount: ({ el, evaluate }) => (el.textContent = String(evaluate()).toUpperCase()),
  });
  sigmx.use(shout);
  const el2 = await render('<span data-shout="\'hi\'"></span>');
  assert.equal(el2.textContent, 'HI');
});

test('destroy() unmounts everything and stops observing', async (t) => {
  const { $, sigmx, render, stage } = app(t);
  $.n = 1;
  const el = await render('<span data-text="$n"></span>');
  sigmx.destroy();
  $.n = 2;
  assert.equal(el.textContent, '1');
  stage.innerHTML = '<b data-text="$n"></b>';
  await tick();
  assert.equal(stage.firstElementChild.textContent, '');
});

test('events: signal-patch on every settled change', async (t) => {
  const patches = lastEvent(t, 'sigmx-signal-patch');
  const { $ } = app(t);
  $.user = { name: 'Ada' };
  await tick();
  assert.deepEqual(patches.at(-1), { user: { name: 'Ada' } });
});

test('handle() routes server events by name, stripping any accepted prefix', (t) => {
  const seen = [];
  const custom = handler({ name: 'custom', handle: (_, data) => seen.push(data) });
  const { sigmx, $ } = app(t, { eventPrefix: ['sigmx-', 'legacy-'], plugins: [custom] });
  sigmx.use(...[]);
  assert.equal(sigmx.runtime.handle('sigmx-custom', { a: '1' }), true);
  assert.equal(sigmx.runtime.handle('legacy-custom', { a: '2' }), true);
  assert.equal(sigmx.runtime.handle('custom', { a: '3' }), true);
  assert.equal(sigmx.runtime.handle('sigmx-nothing', {}), false);
  assert.deepEqual(seen, [{ a: '1' }, { a: '2' }, { a: '3' }]);
  assert.equal($.x, undefined);
});

test('shadow roots can be applied and observed', async (t) => {
  const { $, sigmx, render } = app(t);
  $.n = 3;
  const host = await render('<div></div>');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<span data-text="$n"></span>';
  sigmx.apply(root);
  assert.equal(root.firstElementChild.textContent, '3');
  root.innerHTML = '<b data-text="$n + 1"></b>';
  await tick();
  assert.equal(root.firstElementChild.textContent, '4');
});

test('a shared store lets two instances see the same signals', async (t) => {
  const a = app(t);
  const b = app(t, { store: a.store });
  a.$.n = 11;
  const el = await b.render('<span data-text="$n"></span>');
  assert.equal(el.textContent, '11');
});

test('destroy inside mount stops the current scan and releases resources registered afterwards', async (t) => {
  const seen = [];
  const stop = attribute({
    name: 'stop',
    mount: ({ cleanup }) => {
      cleanup(() => seen.push('before'));
      sigmx.destroy();
      cleanup(() => seen.push('after'));
      return () => seen.push('returned');
    },
  });
  const later = attribute({
    name: 'later',
    mount: () => {
      seen.push('unexpected');
    },
  });
  const { sigmx } = app(t, { plugins: [stop, later] });
  const other = document.createElement('div');
  other.innerHTML = '<p data-stop data-later></p><b data-later></b>';
  sigmx.apply(other);
  other.innerHTML = '<span data-later></span>';
  await tick();
  assert.deepEqual(seen, ['before', 'after', 'returned']);
});

test('late subscriptions and cleanup from an async plugin do not survive unmount', async (t) => {
  let resume;
  const pending = new Promise((r) => {
    resume = r;
  });
  let cleaned = 0,
    hits = 0;
  const later = attribute({
    name: 'later',
    mount: async ({ cleanup, listen }) => {
      await pending;
      cleanup(() => cleaned++);
      listen(document, 'late', () => hits++);
    },
  });
  const { render } = app(t, { plugins: [later] });
  const el = await render('<p data-later></p>');
  el.remove();
  await tick();
  resume();
  await tick();
  document.dispatchEvent(new Event('late'));
  assert.deepEqual([cleaned, hits], [1, 0]);
});

test('one throwing disposer is reported and the remaining cleanups still run', async (t) => {
  const seen = [];
  const bad = attribute({
    name: 'bad',
    mount: ({ cleanup }) => {
      cleanup(() => {
        throw new Error('cleanup failure');
      });
      cleanup(() => seen.push('second'));
    },
  });
  const good = attribute({ name: 'good', mount: () => () => seen.push('third') });
  const { render, sigmx, errors } = app(t, { plugins: [bad, good] });
  await render('<div data-bad data-good></div>');
  sigmx.destroy();
  sigmx.destroy();
  assert.deepEqual(seen, ['second', 'third']);
  assert.deepEqual(
    errors.map((e) => [e.message, e.info.plugin]),
    [['cleanup failure', 'bad']],
  );
});

test('a directive assigned after insertion mounts once with its final expression', async (t) => {
  const { stage, $ } = app(t);
  $.calls = 0;
  const el = document.createElement('p');
  stage.append(el);
  el.setAttribute('data-init', '$calls += 100');
  el.setAttribute('data-init', '$calls++');
  await tick();
  assert.equal($.calls, 1);
  el.setAttribute('data-init', '$calls++');
  await tick();
  assert.equal($.calls, 1);
  el.setAttribute('data-init', '$calls += 2');
  await tick();
  assert.equal($.calls, 3);
});

test('transient content removed before observer delivery never starts an action', async (t) => {
  const { stage, $ } = app(t);
  $.calls = 0;
  stage.innerHTML = '<div data-init="$calls++"></div>';
  stage.replaceChildren();
  await tick();
  assert.equal($.calls, 0);
});

test('initial apply observes newly rendered children and skips the replaced ones', async (t) => {
  const { sigmx, $ } = app(t);
  const root = document.createElement('div');
  $.calls = 0;
  $.markup = '<span data-init="$calls++"></span>';
  root.innerHTML = '<article data-html="$markup"><b data-init="$calls += 100"></b></article>';
  sigmx.apply(root);
  await tick();
  assert.equal(root.querySelector('article').innerHTML, $.markup);
  assert.equal($.calls, 1);
});

test('moving a child inside an observed detached root keeps its effects and init', async (t) => {
  const { sigmx, $ } = app(t);
  const root = document.createElement('div');
  $.calls = 0;
  root.innerHTML = '<div data-init="$calls++"></div><section></section>';
  sigmx.apply(root);
  root.lastChild.append(root.firstChild);
  await tick();
  assert.equal($.calls, 1);
});

for (const teardown of ['destroy', 'remove', 'ignore', 'replace siblings']) {
  test(`${teardown} does not rerun outgoing readers when a computed is retired`, async (t) => {
    const { render, sigmx, $, errors } = app(t);
    const section = await render(`<section><i data-computed:total="21 * 2"></i>
      <output data-text="$total + 1"></output><b data-effect="$total; el.calls = (el.calls ?? 0) + 1"></b></section>`);
    const output = section.querySelector('output');
    const reader = section.querySelector('b');
    assert.equal(reader.calls, 1);
    assert.equal(output.textContent, '43');
    if (teardown === 'destroy') sigmx.destroy();
    if (teardown === 'remove') section.remove();
    if (teardown === 'ignore') section.setAttribute('data-ignore', '');
    if (teardown === 'replace siblings') section.replaceChildren();
    await tick();
    assert.equal(output.textContent, '43');
    assert.equal(reader.calls, 1);
    assert.equal($.total, undefined);
    assert.deepEqual(errors, []);
  });
}

test('a surviving reader sees only the replacement computed value', async (t) => {
  const { render, errors } = app(t);
  const main = await render(`<main><i data-computed:subtotal="1"></i>
    <output data-effect="(el.seen ??= []).push($subtotal)"></output></main>`);
  const output = main.querySelector('output');
  main.firstElementChild.outerHTML = '<i data-computed:subtotal="2"></i>';
  await tick();
  assert.deepEqual(output.seen, [1, 2]);
  main.firstElementChild.remove();
  await tick();
  assert.deepEqual(output.seen, [1, 2, undefined]);
  assert.deepEqual(errors, []);
});

test('an old computed owner cannot clear a newer binding at the same path', async (t) => {
  const { render, $, errors } = app(t);
  const old = await render('<i data-computed:subtotal="1"></i>');
  const next = document.createElement('b');
  next.setAttribute('data-computed:subtotal', '2');
  old.after(next);
  await tick();
  assert.equal($.subtotal, 2);
  old.remove();
  await tick();
  assert.equal($.subtotal, 2);
  next.remove();
  await tick();
  assert.equal($.subtotal, undefined);
  assert.deepEqual(errors, []);
});
