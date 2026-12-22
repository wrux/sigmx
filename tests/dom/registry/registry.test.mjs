// Behaviour of every registry plugin, mounted on a real sigmx instance next to the built-ins.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { all } from '../../../dist/presets/all.js';
import { announce, announceFunction } from '../../../dist/registry/announce.js';
import { dialog } from '../../../dist/registry/dialog.js';
import { disclosure } from '../../../dist/registry/disclosure.js';
import { focus, focusFunction } from '../../../dist/registry/focus.js';
import { location, sameOrigin } from '../../../dist/registry/location.js';
import { scrollLock } from '../../../dist/registry/scroll-lock.js';
import { scrollspy } from '../../../dist/registry/scrollspy.js';
import { stickfit } from '../../../dist/registry/stickfit.js';
import { track, trackFunction, trackHandler } from '../../../dist/registry/track.js';
import { app, tick } from '../helpers.mjs';

const registry = [
  announce,
  announceFunction,
  dialog,
  disclosure,
  focus,
  focusFunction,
  location,
  scrollLock,
  scrollspy,
  stickfit,
  track,
  trackFunction,
  trackHandler,
];
const withRegistry = (t) => app(t, { plugins: [...all, ...registry] });
const click = (el, init = {}) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

// ---------- disclosure ----------

const menu = (id, opts = '') =>
  `<div data-disclosure="${opts}" id="root-${id}"><button aria-expanded="false" aria-controls="${id}">Open</button><div id="${id}"><button data-disclosure-close>Close</button><input></div></div>`;

test('disclosure: the trigger toggles the panel, its root and aria-expanded', async (t) => {
  const { render } = withRegistry(t);
  const root = await render(menu('p1'));
  const [trigger] = root.querySelectorAll('button');
  const panel = document.getElementById('p1');
  click(trigger);
  assert.equal(root.hasAttribute('data-open'), true);
  assert.equal(panel.hasAttribute('data-open'), true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  click(trigger);
  assert.equal(root.hasAttribute('data-open'), false);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
});

test('disclosure: Escape and [data-disclosure-close] close it and return focus; an outside click closes quietly', async (t) => {
  const { render, stage } = withRegistry(t);
  const root = await render(menu('p2'));
  const [trigger, close] = root.querySelectorAll('button');
  click(trigger);
  key(document.getElementById('p2').querySelector('input'), 'Escape');
  assert.equal(root.hasAttribute('data-open'), false);
  assert.equal(document.activeElement, trigger);

  click(trigger);
  click(close);
  assert.equal(root.hasAttribute('data-open'), false);

  click(trigger);
  const outside = document.createElement('p');
  stage.append(outside);
  outside.focus();
  click(outside);
  assert.equal(root.hasAttribute('data-open'), false);
});

test('disclosure: opening one closes another; close-on-change closes after a choice', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML = menu('a') + menu('b', 'close-on-change');
  await tick();
  const [ta, tb] = [...stage.querySelectorAll('[aria-controls]')];
  click(ta);
  click(tb);
  assert.equal(document.getElementById('root-a').hasAttribute('data-open'), false);
  assert.equal(document.getElementById('root-b').hasAttribute('data-open'), true);
  document
    .getElementById('b')
    .querySelector('input')
    .dispatchEvent(new Event('change', { bubbles: true }));
  assert.equal(document.getElementById('root-b').hasAttribute('data-open'), false);
});

test('disclosure: arrows opens from the trigger, moves between items, picks with Enter and closes on Tab out', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML = `<div data-disclosure="close-on-change arrows" id="root-k"><button aria-expanded="false" aria-controls="k">Sort</button><div id="k">${[
    'a',
    'b',
    'c',
  ]
    .map((v) => `<label><input type="radio" name="k" value="${v}"${v === 'b' ? ' checked' : ''}> ${v}</label>`)
    .join('')}</div></div><button id="after">after</button>`;
  await tick();
  const root = document.getElementById('root-k');
  const trigger = root.querySelector('button');
  const radios = [...root.querySelectorAll('input')];
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

  // Down on the closed trigger opens it and focuses the checked item.
  trigger.focus();
  key(trigger, 'ArrowDown');
  await frame();
  assert.equal(root.hasAttribute('data-open'), true);
  assert.equal(document.activeElement, radios[1]);

  // Down and Up move focus, wrapping, without choosing; Home and End jump.
  assert.equal(key(radios[1], 'ArrowDown'), false, 'the default (choosing the next radio) is prevented');
  assert.equal(document.activeElement, radios[2]);
  key(radios[2], 'ArrowDown');
  assert.equal(document.activeElement, radios[0]);
  key(radios[0], 'ArrowUp');
  assert.equal(document.activeElement, radios[2]);
  key(radios[2], 'Home');
  assert.equal(document.activeElement, radios[0]);
  assert.equal(radios[1].checked, true, 'moving never changes the choice');
  assert.equal(root.hasAttribute('data-open'), true);

  // Enter picks; close-on-change then closes and returns focus to the trigger.
  key(radios[0], 'Enter');
  assert.equal(radios[0].checked, true);
  assert.equal(root.hasAttribute('data-open'), false);
  assert.equal(document.activeElement, trigger);

  // Up on the trigger opens on the last item; moving focus out of the panel closes it.
  key(trigger, 'ArrowUp');
  await frame();
  assert.equal(document.activeElement, radios[2]);
  radios[2].dispatchEvent(
    new FocusEvent('focusout', { bubbles: true, relatedTarget: document.getElementById('after') }),
  );
  assert.equal(root.hasAttribute('data-open'), false);
});

test('disclosure: a panel outside the root still hears Escape and its close buttons', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML =
    '<div data-disclosure><button aria-controls="far">Open</button></div><div id="far"><button data-disclosure-close>×</button></div>';
  await tick();
  const root = stage.firstElementChild;
  click(root.querySelector('button'));
  click(document.querySelector('#far button'));
  assert.equal(root.hasAttribute('data-open'), false);
  click(root.querySelector('button'));
  key(document.querySelector('#far button'), 'Escape');
  assert.equal(root.hasAttribute('data-open'), false);
});

// ---------- dialog ----------

test('dialog: an opener shows it as a modal; a modified click on a link is left alone', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML =
    '<a href="/x" data-dialog-open="d1">Open</a><dialog id="d1" data-dialog><button data-dialog-close>×</button><div data-dialog-body><p>Loading…</p></div></dialog>';
  await tick();
  const [link, d] = [stage.querySelector('a'), stage.querySelector('dialog')];
  const meta = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
  link.dispatchEvent(meta);
  assert.equal(d.open, false);
  assert.equal(meta.defaultPrevented, false);
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  link.dispatchEvent(plain);
  assert.equal(d.open, true);
  assert.equal(plain.defaultPrevented, true, 'the link does not navigate');
});

test('dialog: close buttons close it and the body goes back to its loading state', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML =
    '<button data-dialog-open="d2">Open</button><dialog id="d2" data-dialog><button data-dialog-close>×</button><div data-dialog-body><p>Loading…</p></div></dialog>';
  await tick();
  const d = stage.querySelector('dialog');
  click(stage.querySelector('[data-dialog-open]'));
  d.querySelector('[data-dialog-body]').innerHTML = '<p>Castle tour</p>';
  click(d.querySelector('[data-dialog-close]'));
  await tick();
  assert.equal(d.open, false);
  assert.equal(d.querySelector('[data-dialog-body]').innerHTML, '<p>Loading…</p>');
});

test('dialog: only openers naming this dialog open it, and it must be a <dialog>', async (t) => {
  const { stage, errors } = withRegistry(t);
  stage.innerHTML =
    '<button data-dialog-open="other">Open</button><dialog id="d3" data-dialog></dialog><div data-dialog></div>';
  await tick();
  click(stage.querySelector('button'));
  assert.equal(stage.querySelector('dialog').open, false);
  assert.match(errors[0].message, /belongs on a <dialog>/);
});

// ---------- scroll-lock ----------

const locked = () => document.documentElement.style.overflow === 'hidden';

test('scroll-lock: a dialog locks the page while open and gives back the styles it found', async (t) => {
  const { stage } = withRegistry(t);
  document.documentElement.style.overflow = 'clip';
  t.after(() => document.documentElement.style.removeProperty('overflow'));
  stage.innerHTML = '<dialog id="sl1" data-scroll-lock></dialog>';
  await tick();
  const d = stage.querySelector('dialog');
  assert.equal(locked(), false);
  d.showModal();
  await tick();
  assert.equal(locked(), true);
  d.close();
  await tick();
  assert.equal(document.documentElement.style.overflow, 'clip');
});

test('scroll-lock: follows data-open off a dialog, or an expression when given one', async (t) => {
  const { stage, store } = withRegistry(t);
  stage.innerHTML =
    '<div id="sl2" data-scroll-lock></div><div data-signals="{ _sl: false }" data-scroll-lock="$_sl"></div>';
  await tick();
  const panel = stage.querySelector('#sl2');
  panel.toggleAttribute('data-open', true);
  await tick();
  assert.equal(locked(), true);
  panel.toggleAttribute('data-open', false);
  await tick();
  assert.equal(locked(), false);
  store.merge({ _sl: true });
  await tick();
  assert.equal(locked(), true);
  store.merge({ _sl: false });
  await tick();
  assert.equal(locked(), false);
});

test('scroll-lock: stacked locks are counted, and removing a holder lets go', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML = '<dialog data-scroll-lock></dialog><dialog data-scroll-lock></dialog>';
  await tick();
  const [a, b] = stage.querySelectorAll('dialog');
  a.showModal();
  b.showModal();
  await tick();
  b.close();
  await tick();
  assert.equal(locked(), true, 'still held by the first');
  a.remove();
  await tick();
  assert.equal(locked(), false);
});

// ---------- scrollspy ----------

test('scrollspy: the last section whose top has reached its line is current', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML = `<section id="one"></section><section id="two"></section><section id="three"></section>
    <nav data-scrollspy><a href="#one">1</a><a href="#two">2</a><a href="#three">3</a></nav>`;
  const tops = { one: -400, two: -20, three: 300 };
  for (const id of Object.keys(tops))
    document.getElementById(id).getBoundingClientRect = () => ({ top: tops[id], bottom: tops[id] + 100 });
  await tick();
  const current = () => stage.querySelector('[aria-current]')?.getAttribute('href');
  assert.equal(current(), '#two');
  assert.equal(stage.querySelector('a[href="#two"]').getAttribute('aria-current'), 'location');
  tops.three = 0;
  window.dispatchEvent(new Event('scroll'));
  await tick(60);
  assert.equal(current(), '#three');
  assert.equal(stage.querySelectorAll('[aria-current]').length, 1);
});

test('scrollspy: links to missing or malformed targets are ignored', async (t) => {
  const { stage, errors } = withRegistry(t);
  stage.innerHTML = '<nav data-scrollspy><a href="#nowhere">x</a><a href="#%E0%A4%A">y</a></nav>';
  await tick();
  assert.equal(stage.querySelector('[aria-current]'), null);
  assert.deepEqual(errors, []);
});

// ---------- stickfit ----------

test('stickfit: a sticky element taller than the window sticks by its foot', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML =
    '<aside style="position: sticky; top: 20px" data-stickfit>tall</aside><aside style="position: sticky; top: 20px" data-stickfit__gap.40>short</aside>';
  const [tall, short] = stage.querySelectorAll('aside');
  Object.defineProperty(tall, 'offsetHeight', { value: innerHeight + 500 });
  Object.defineProperty(short, 'offsetHeight', { value: 100 });
  await tick();
  assert.equal(tall.style.top, `${innerHeight - (innerHeight + 500) - 24}px`);
  assert.equal(short.style.top, '20px', 'one that fits keeps its own offset');
});

// ---------- announce ----------

test('announce: the handler and @announce write into a live region, created if missing', async (t) => {
  const { sigmx, render } = withRegistry(t);
  for (const el of document.querySelectorAll('[data-announce]')) el.remove();
  sigmx.runtime.handle('sigmx-announce', { message: 'Saved' });
  await tick(70);
  const polite = document.querySelector('[data-announce="polite"]');
  assert.equal(polite.textContent, 'Saved');
  assert.equal(polite.getAttribute('role'), 'status');

  const button = await render(`<button data-on:click="@announce('Payment failed', 'assertive')">Pay</button>`);
  click(button);
  await tick(70);
  const assertive = document.querySelector('[data-announce="assertive"]');
  assert.equal(assertive.textContent, 'Payment failed');
  assert.equal(assertive.getAttribute('role'), 'alert');
});

test('announce: the same message twice is cleared and written again', async (t) => {
  const { sigmx } = withRegistry(t);
  sigmx.runtime.handle('sigmx-announce', { message: 'Again' });
  await tick(70);
  sigmx.runtime.handle('sigmx-announce', { message: 'Again' });
  const region = document.querySelector('[data-announce="polite"]');
  assert.equal(region.textContent, '', 'emptied first');
  await tick(70);
  assert.equal(region.textContent, 'Again');
});

// ---------- focus ----------

test('focus: opens collapsed <details>, makes a heading focusable and focuses it', async (t) => {
  const { sigmx, stage } = withRegistry(t);
  stage.innerHTML = '<details><summary>More</summary><h2 id="errors">Fix 2 errors</h2></details><input id="email">';
  await tick();
  sigmx.runtime.handle('sigmx-focus', { selector: '#errors' });
  const h2 = document.getElementById('errors');
  assert.equal(stage.querySelector('details').open, true);
  assert.equal(h2.getAttribute('tabindex'), '-1');
  assert.equal(document.activeElement, h2);
});

test('focus: @focus takes a selector; a missing target does nothing', async (t) => {
  const { render, stage } = withRegistry(t);
  const button = await render(`<button data-on:click="@focus('#email')">Go</button>`);
  stage.insertAdjacentHTML('beforeend', '<input id="email">');
  click(button);
  assert.equal(document.activeElement.id, 'email');
  assert.equal(document.getElementById('email').hasAttribute('tabindex'), false);
});

// ---------- location ----------

test('location: only same-origin destinations are accepted', () => {
  assert.equal(sameOrigin('/listings/42')?.pathname, '/listings/42');
  assert.equal(sameOrigin('next')?.pathname, '/next');
  for (const bad of ['//evil.example/x', '/\\evil.example', 'https://evil.example/', 'javascript:alert(1)', ''])
    assert.equal(sameOrigin(bad), undefined, bad);
});

test('location: the handler ignores a cross-origin path without throwing', async (t) => {
  const { sigmx, errors } = withRegistry(t);
  const before = window.location.href;
  sigmx.runtime.handle('sigmx-location', { path: '/\\evil.example' });
  await tick();
  assert.equal(window.location.href, before);
  assert.deepEqual(errors, []);
});

// ---------- track ----------

test('track: clicks, @track and the server event all reach window.plausible', async (t) => {
  const calls = [];
  window.plausible = (name, options) => {
    calls.push([name, options?.props]);
    options?.callback?.();
  };
  t.after(() => delete window.plausible);
  const { sigmx, render, $ } = withRegistry(t);
  $.plan = 'pro';
  const button = await render(
    `<div><button data-track:sign-up="{ plan: $plan }">Sign up</button><button data-on:click="@track('Checkout', { total: 3 })">Buy</button></div>`,
  );
  const [signup, buy] = button.querySelectorAll('button');
  click(signup);
  click(buy);
  sigmx.runtime.handle('sigmx-track', { name: 'Purchase', props: '{"total":42}' });
  await tick();
  assert.deepEqual(calls, [
    ['SignUp', { plan: 'pro' }],
    ['Checkout', { total: 3 }],
    ['Purchase', { total: 42 }],
  ]);
});

test('tracking events queue in order before the script loads and respect once', async (t) => {
  t.after(() => delete window.plausible);
  const { render, sigmx } = withRegistry(t);
  const button = await render('<button data-track:open__once__event.focus>Open</button>');
  button.dispatchEvent(new Event('focus'));
  button.dispatchEvent(new Event('focus'));
  sigmx.runtime.handle('sigmx-track', { name: 'Next' });
  assert.deepEqual(
    window.plausible.q.map(([name]) => name),
    ['Open', 'Next'],
  );
});

test('missing action arguments report errors without affecting the next interaction', async (t) => {
  const { render, errors } = withRegistry(t);
  const div = await render(`<div><button data-on:click="@focus()"></button><button data-on:click="@announce()"></button>
    <button data-on:click="@track()"></button><button data-on:click="@focus(el)">Go</button></div>`);
  for (const button of div.children) click(button);
  await tick();
  assert.equal(errors.length, 3);
  assert.equal(document.activeElement, div.lastElementChild);
});

test('location rejects malformed and empty paths and honors delayed same-origin replacement', async (t) => {
  const seen = [];
  for (const name of ['assign', 'replace'])
    t.mock.method(window.location, name, (url) => seen.push([name, url.pathname]));
  for (const data of [{}, { path: 'http://[' }, { path: '/a' }, { path: '/b', replace: 'true', delay: '1' }])
    location.handle(null, data);
  assert.deepEqual(seen, [['assign', '/a']]);
  await tick(10);
  assert.deepEqual(seen, [
    ['assign', '/a'],
    ['replace', '/b'],
  ]);
});

test('dialog distinguishes padding from backdrop on all four sides', async (t) => {
  const { render } = withRegistry(t);
  const dialog = await render('<dialog data-dialog><p>Content</p></dialog>');
  dialog.getBoundingClientRect = () => ({ left: 10, top: 10, right: 100, bottom: 100 });
  for (const [clientX, clientY] of [
    [5, 20],
    [120, 20],
    [20, 5],
    [20, 120],
  ]) {
    dialog.showModal();
    click(dialog.firstElementChild);
    click(dialog, { clientX: 20, clientY: 20 });
    assert.equal(dialog.open, true);
    click(dialog, { clientX, clientY });
    assert.equal(dialog.open, false);
  }
});

test('disclosure focuses an external heading and safely handles a panel removed while open', async (t) => {
  const { render, errors } = withRegistry(t);
  const root = await render(`<div data-disclosure="focus arrows"><button aria-controls="external">Open</button></div>
    <section id="external"><h2>日本語</h2><input type="checkbox" checked><button>OK</button></section>`);
  const trigger = root.firstElementChild;
  const panel = root.nextElementSibling;
  click(trigger);
  assert.equal(document.activeElement, panel.firstElementChild);
  assert.equal(panel.firstElementChild.tabIndex, -1);
  key(trigger, 'ArrowDown');
  assert.equal(document.activeElement, panel.querySelector('input'));
  key(document.activeElement, 'Enter');
  assert.equal(document.activeElement.checked, false);
  key(document.activeElement, 'ArrowUp');
  assert.equal(document.activeElement, panel.lastElementChild);
  key(document.activeElement, 'Home');
  assert.equal(document.activeElement, panel.querySelector('input'));
  key(document.activeElement, 'End');
  assert.equal(document.activeElement, panel.lastElementChild);
  key(trigger, 'ArrowUp');
  key(trigger, 'Tab');
  key(document.body, 'Escape');
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  panel.remove();
  click(trigger);
  key(document.body, 'ArrowDown');
  trigger.removeAttribute('aria-controls');
  click(trigger);
  assert.deepEqual(errors, []);
});

test('scrollspy centers fragment links on resize and selects the last visible section at the foot', async (t) => {
  const { stage } = withRegistry(t);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'scrollY');
  Object.defineProperty(globalThis, 'scrollY', { configurable: true, value: 1 });
  t.after(() => Object.defineProperty(globalThis, 'scrollY', previous));
  stage.innerHTML = `<section id="intro"></section><section id="ไทย"></section><nav data-scrollspy>
   <div style="overflow-x:auto"><a href="#intro">Intro</a><a href="#ไทย">ไทย</a></div></nav>`;
  const box = stage.querySelector('nav div');
  Object.defineProperties(box, { scrollWidth: { value: 300 }, clientWidth: { value: 100 } });
  box.lastElementChild.getBoundingClientRect = () => ({ left: 170, width: 0 });
  const seen = [];
  box.scrollTo = (o) => seen.push(o);
  const media = t.mock.method(globalThis, 'matchMedia', () => ({ matches: true }));
  document.getElementById('ไทย').getBoundingClientRect = () => ({ top: 100 });
  await tick();
  assert.equal(box.lastElementChild.getAttribute('aria-current'), 'location');
  assert.deepEqual(seen.at(-1), { left: 120, behavior: 'instant' });
  media.mock.restore();
  window.dispatchEvent(new Event('resize'));
  await tick(60);
  assert.ok(seen.length >= 2);
});

test('stickfit leaves non-sticky positioning and automatic top values alone', async (t) => {
  const { render } = withRegistry(t);
  const aside = await render(
    '<aside data-stickfit style="top:8px"></aside><aside data-stickfit style="position:sticky"></aside>',
  );
  assert.equal(aside.style.top, '8px');
  assert.equal(aside.nextElementSibling.style.top, '');
});

test('a missing focus destination and missing disclosure panel never steal focus', async (t) => {
  const { render, errors, sigmx } = withRegistry(t);
  const root = await render('<div data-disclosure="arrows" data-open><button aria-controls="">Open</button></div>');
  const trigger = root.firstElementChild;
  trigger.focus();
  sigmx.runtime.handle('sigmx-focus', { selector: '#absent' });
  key(trigger, 'ArrowDown');
  assert.equal(document.activeElement, trigger);
  assert.deepEqual(errors, []);
});

test('opening an earlier disclosure closes an already open sibling', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML = menu('first') + menu('second');
  await tick();
  const [first, second] = stage.querySelectorAll('[aria-controls]');
  click(second);
  click(first);
  assert.equal(first.getAttribute('aria-expanded'), 'true');
  assert.equal(second.getAttribute('aria-expanded'), 'false');
});

const pendingFonts = (t) => {
  const old = Object.getOwnPropertyDescriptor(document, 'fonts');
  let loaded;
  const ready = new Promise((resolve) => {
    loaded = resolve;
  });
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
  t.after(() => {
    if (old) Object.defineProperty(document, 'fonts', old);
    else delete document.fonts;
  });
  return loaded;
};

test('scrollspy re-centers after fonts arrive and uses smooth scrolling without reduced motion', async (t) => {
  const { stage } = withRegistry(t);
  const loaded = pendingFonts(t);
  t.mock.method(globalThis, 'matchMedia', () => ({ matches: false }));
  stage.innerHTML =
    '<section id="概要"></section><nav data-scrollspy><div style="overflow-x:scroll"><a href="#概要">概要</a></div></nav>';
  const box = stage.querySelector('nav div');
  const motions = [];
  box.scrollTo = (o) => motions.push(o.behavior);
  await tick();
  Object.defineProperty(box, 'scrollWidth', { value: 300 });
  loaded();
  await tick();
  assert.deepEqual(motions, ['smooth']);
});

test('dialog ignores a queued close event from a previous opening', async (t) => {
  const { render } = withRegistry(t);
  const el = await render('<dialog data-dialog><div data-dialog-body>Initial</div></dialog>');
  el.showModal();
  el.firstElementChild.textContent = 'Updated';
  el.dispatchEvent(new Event('close'));
  assert.equal(el.textContent, 'Updated');
  el.close();
});

test('closing a disclosure before the frame prevents a late focus transfer', async (t) => {
  const { render } = withRegistry(t);
  const root = await render(menu('fast', 'arrows'));
  const trigger = root.firstElementChild;
  trigger.focus();
  key(trigger, 'ArrowDown');
  key(trigger, 'Escape');
  await new Promise(requestAnimationFrame);
  assert.equal(document.activeElement, trigger);
  key(trigger, 'ArrowUp');
  root.removeAttribute('data-open');
  await new Promise(requestAnimationFrame);
  assert.equal(document.activeElement, trigger);
});

test('scroll-lock restores the original custom gap and its priority', async (t) => {
  const { render } = withRegistry(t);
  const style = document.documentElement.style;
  style.setProperty('--scroll-lock-gap', '3px', 'important');
  t.after(() => style.removeProperty('--scroll-lock-gap'));
  const panel = await render('<div data-scroll-lock data-open></div>');
  panel.remove();
  await tick();
  assert.equal(style.getPropertyValue('--scroll-lock-gap'), '3px');
  assert.equal(style.getPropertyPriority('--scroll-lock-gap'), 'important');
});

test('a disclosure opening frame respects subsequent navigation inside the panel', async (t) => {
  const { render } = withRegistry(t);
  const root = await render(menu('navigate', 'focus arrows'));
  const trigger = root.firstElementChild;
  trigger.focus();
  key(trigger, 'ArrowDown');
  assert.equal(document.activeElement, root.querySelector('[data-disclosure-close]'));
  key(document.activeElement, 'End');
  assert.equal(document.activeElement, root.querySelector('input'));
  await new Promise(requestAnimationFrame);
  assert.equal(document.activeElement, root.querySelector('input'));
});

test('disclosure skips unusable controls on open and preserves native input navigation', async (t) => {
  const { render } = withRegistry(t);
  const root = await render(`<div data-disclosure="focus arrows">
    <button aria-controls="choices">Open</button>
    <section id="choices">
      <h2 style="display:none">Hidden</h2><button disabled tabindex="0">Unavailable</button>
      <input type="hidden"><div inert><button>Inert</button></div>
      <input type="search"><select><option>A</option></select><textarea></textarea><button>Done</button>
    </section></div>`);
  click(root.firstElementChild);
  const search = root.querySelector('input[type=search]');
  assert.equal(document.activeElement, search);
  for (const el of [search, root.querySelector('select'), root.querySelector('textarea')]) {
    el.focus();
    for (const k of ['Home', 'End', 'ArrowDown', 'ArrowUp']) {
      assert.equal(key(el, k), true);
      assert.equal(document.activeElement, el);
    }
  }
  key(root.querySelector('section').lastElementChild, 'Home');
  assert.equal(document.activeElement, search);
});

test('ordinary typing inside a disclosure does not scan the menu for visible items', async (t) => {
  const { render } = withRegistry(t);
  const root = await render(menu('letters', 'arrows'));
  click(root.firstElementChild);
  const button = root.querySelector('[data-disclosure-close]');
  const visibility = t.mock.method(button, 'checkVisibility');
  assert.equal(key(button, 'a'), true);
  assert.equal(visibility.mock.callCount(), 0);
  key(button, 'End');
  assert.equal(visibility.mock.callCount(), 1);
});

test('dialog close controls and loading state belong to the nearest dialog', async (t) => {
  const { render } = withRegistry(t);
  const parent = await render(`<dialog data-dialog>
    <dialog data-dialog><button data-dialog-close>Close</button><div data-dialog-body>Loading</div></dialog>
    <div data-dialog-body>Parent</div>
  </dialog>`);
  const child = parent.querySelector('dialog');
  parent.showModal();
  child.showModal();
  click(child.querySelector('button'));
  assert.equal(child.open, false);
  assert.equal(parent.open, true);
  await tick();
  child.lastElementChild.textContent = 'Child updates';
  parent.lastElementChild.textContent = 'Parent updates';
  parent.close();
  await tick();
  assert.equal(child.lastElementChild.textContent, 'Child updates');
  assert.equal(parent.lastElementChild.textContent, 'Parent');
});

test('a pending announcement follows a replaced region without touching hidden or detached content', (t) => {
  const { sigmx, stage } = withRegistry(t);
  for (const el of document.querySelectorAll('[data-announce]')) el.remove();
  stage.innerHTML = `<dialog><div data-announce="polite">Closed</div></dialog>
    <div inert><div data-announce="polite">Inactive</div></div>
    <div data-announce="polite">Old</div>`;
  const [closed, inactive, old] = stage.querySelectorAll('[data-announce]');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  sigmx.runtime.handle('sigmx-announce', { message: '更新しました' });
  assert.equal(old.textContent, '');
  const replacement = old.cloneNode();
  old.replaceWith(replacement);
  replacement.textContent = '更新しました';
  t.mock.timers.tick(50);
  assert.equal(replacement.textContent, '', 'a replacement also gets a clear frame');
  const final = replacement.cloneNode();
  replacement.replaceWith(final);
  t.mock.timers.tick(50);
  assert.equal(final.textContent, '更新しました', 'continuous morphs cannot postpone delivery forever');
  assert.equal(replacement.textContent, '');
  assert.equal(old.textContent, '');
  assert.equal(closed.textContent, 'Closed');
  assert.equal(inactive.textContent, 'Inactive');
});

test('scrollspy does no work after teardown when fonts and queued observers arrive late', async (t) => {
  const { stage, sigmx } = withRegistry(t);
  const loaded = pendingFonts(t);
  let notify;
  t.mock.method(
    globalThis,
    'IntersectionObserver',
    class {
      constructor(callback) {
        notify = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  stage.innerHTML =
    '<section id="overview"></section><nav data-scrollspy><div style="overflow-x:auto"><a href="#overview">Overview</a></div></nav>';
  const box = stage.querySelector('div');
  Object.defineProperty(box, 'scrollWidth', { value: 300 });
  const scroll = t.mock.method(box, 'scrollTo', () => {});
  const measure = t.mock.method(stage.firstElementChild, 'getBoundingClientRect', () => ({ top: 0 }));
  await tick();
  assert.equal(scroll.mock.callCount(), 1);
  sigmx.destroy();
  const timer = t.mock.method(globalThis, 'setTimeout');
  loaded();
  notify();
  await Promise.resolve();
  assert.equal(timer.mock.callCount(), 0);
  assert.deepEqual([scroll.mock.callCount(), measure.mock.callCount()], [1, 1]);
});

test('scrollspy reads the shared scroll padding once for a long table of contents', async (t) => {
  const { stage } = withRegistry(t);
  const style = getComputedStyle;
  let reads = 0;
  t.mock.method(globalThis, 'getComputedStyle', (el) => {
    if (el === document.documentElement) reads++;
    return style(el);
  });
  const ids = Array.from({ length: 200 }, (_, i) => `part${i}`);
  stage.innerHTML =
    ids.map((id) => `<section id="${id}"></section>`).join('') +
    '<nav data-scrollspy>' +
    ids.map((id) => `<a href="#${id}">${id}</a>`).join('') +
    '</nav>';
  await tick();
  assert.equal(stage.querySelector('[aria-current]').textContent, 'part199');
  assert.equal(reads, 1);
});

test('stickfit honors a zero gap and restores the authored top priority', async (t) => {
  const { stage, sigmx } = withRegistry(t);
  stage.innerHTML = '<aside style="position:sticky;top:20px!important" data-stickfit__gap.0></aside>';
  const aside = stage.firstElementChild;
  Object.defineProperty(aside, 'offsetHeight', { value: innerHeight + 100 });
  await tick();
  assert.equal(aside.style.top, '-100px');
  sigmx.destroy();
  assert.equal(aside.style.top, '20px');
  assert.equal(aside.style.getPropertyPriority('top'), 'important');
});

test('scrollspy rebinds after target changes and ignores unrelated DOM churn', async (t) => {
  const { stage, sigmx } = withRegistry(t);
  stage.innerHTML = `<nav data-scrollspy><a href="#a">A</a><a href="#b">B</a></nav>
    <section id="a"></section><section id="b"></section><output></output>`;
  const [a, b] = stage.querySelectorAll('a');
  const [first, second] = stage.querySelectorAll('section');
  const read = t.mock.method(first, 'getBoundingClientRect', () => ({ top: 0 }));
  const measure = t.mock.method(second, 'getBoundingClientRect', () => ({ top: 100 }));
  await tick(80);
  assert.equal(a.getAttribute('aria-current'), 'location');
  const initial = read.mock.callCount();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => {
    await Promise.resolve();
    t.mock.timers.tick(40);
    await Promise.resolve();
  };
  const output = stage.lastElementChild;
  output.setAttribute('aria-current', 'step');
  await flush();
  for (let i = 0; i < 100; i++) output.innerHTML = `<span>${i}</span>`;
  await flush();
  assert.equal(read.mock.callCount(), initial);
  a.removeAttribute('aria-current');
  await flush();
  assert.equal(a.getAttribute('aria-current'), 'location');
  b.setAttribute('aria-current', 'location');
  await flush();
  assert.equal(b.hasAttribute('aria-current'), false);
  first.id = 'renamed';
  await flush();
  assert.equal(a.hasAttribute('aria-current'), false);
  assert.equal(b.getAttribute('aria-current'), 'location');
  const before = measure.mock.callCount();
  output.innerHTML = '<article id="unrelated"></article>';
  await flush();
  assert.equal(measure.mock.callCount(), before);
  second.remove();
  await flush();
  assert.equal(b.hasAttribute('aria-current'), false);
  stage.append(second);
  await flush();
  assert.equal(b.getAttribute('aria-current'), 'location');
  a.href = '#renamed';
  await flush();
  assert.equal(a.getAttribute('aria-current'), 'location');
  sigmx.destroy();
  a.removeAttribute('aria-current');
  await flush();
  assert.equal(a.hasAttribute('aria-current'), false);
});

test('a disclosure consumes only the Escape it handles, leaving IME composition and child shortcuts alone', async (t) => {
  const { render } = withRegistry(t);
  const root = await render(menu('compose', 'arrows'));
  const trigger = root.querySelector('button');
  const input = root.querySelector('input');
  click(trigger);
  input.focus();
  const composing = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true });
  assert.equal(input.dispatchEvent(composing), true);
  input.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
  key(input, 'Escape');
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  assert.ok(document.activeElement === input);
  assert.equal(key(input, 'Escape'), false);
  assert.ok(document.activeElement === trigger);
  assert.equal(key(trigger, 'Escape'), true);
});

test('dialog cleanup releases only the opened modal and resets its loading state', async (t) => {
  const { sigmx, stage, errors } = withRegistry(t);
  stage.innerHTML = `<button data-dialog-open="owned">Open</button>
    <dialog id="owned" data-dialog><div data-dialog-body>Initial</div></dialog>
    <dialog data-dialog>External</dialog>`;
  await tick();
  const [owned, external] = stage.querySelectorAll('dialog');
  const opener = stage.querySelector('button');
  click(opener);
  click(opener);
  owned.querySelector('[data-dialog-body]').textContent = 'Loaded';
  owned.remove();
  await tick();
  assert.equal(owned.open, false);
  assert.equal(owned.textContent, 'Initial');
  assert.equal(document.activeElement, opener);
  stage.append(owned);
  await tick();
  click(opener);
  assert.equal(owned.open, true);
  external.showModal();
  sigmx.destroy();
  assert.equal(owned.open, false);
  assert.equal(external.open, true);
  external.close();
  assert.deepEqual(errors, []);
});

test('a cancelled dialog opening or external reopen gives cleanup no claim on the dialog', async (t) => {
  const { render, stage, sigmx, errors } = withRegistry(t);
  const opener = await render('<button data-dialog-open="sheet">Show</button><dialog data-dialog id="sheet"></dialog>');
  const dialog = stage.querySelector('dialog');
  // Simulate the synchronous beforetoggle notifications missing in the DOM shim.
  const before = (newState) => dialog.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState }));
  const show = t.mock.method(dialog, 'showModal', () => before('open'));
  click(opener);
  assert.equal(show.mock.callCount(), 1);
  assert.equal(dialog.open, false);
  show.mock.restore();
  dialog.removeAttribute('data-dialog');
  await tick();
  assert.notEqual(document.activeElement, opener);
  dialog.setAttribute('data-dialog', '');
  await tick();
  click(opener);
  before('closed');
  dialog.open = false;
  before('open');
  dialog.showModal();
  sigmx.destroy();
  assert.equal(dialog.open, true);
  dialog.close();
  assert.deepEqual(errors, []);
});

test('dialog cleanup does not reset a replacement opening during close', async (t) => {
  const { render, stage, sigmx } = withRegistry(t);
  const opener = await render(
    '<button data-dialog-open="sheet">Show</button><dialog data-dialog id="sheet"><p data-dialog-body>Loading</p></dialog>',
  );
  const dialog = stage.querySelector('dialog');
  click(opener);
  const close = dialog.close.bind(dialog);
  t.mock.method(dialog, 'close', () => {
    close();
    dialog.showModal();
    dialog.firstChild.textContent = 'New owner';
  });
  sigmx.destroy();
  assert.equal(dialog.open, true);
  assert.equal(dialog.textContent, 'New owner');
  close();
});

test('repeated silent dismissals keep only one pending dialog cleanup', async (t) => {
  const { render, stage, sigmx } = withRegistry(t);
  const opener = await render('<button data-dialog-open="sheet">Show</button><dialog data-dialog id="sheet"></dialog>');
  const dialog = stage.querySelector('dialog');
  const close = t.mock.method(dialog, 'close');
  for (let i = 0; i < 100; i++) {
    click(opener);
    dialog.removeAttribute('open');
  }
  click(opener);
  sigmx.destroy();
  assert.equal(close.mock.callCount(), 1);
  assert.equal(dialog.open, false);
});

for (const action of ['destroy', 'redirect', 'remove', 'replace']) {
  test(`disclosure rechecks focus and panel state after opening listeners ${action}`, async (t) => {
    const { render, sigmx, errors } = withRegistry(t);
    const root = await render(menu('choices', 'focus arrows'));
    const trigger = root.firstElementChild;
    const panel = root.lastElementChild;
    const input = panel.querySelector('input');
    trigger.focus();
    document.addEventListener(
      'disclosure-open',
      () => {
        if (action === 'destroy') sigmx.destroy();
        if (action === 'redirect') input.focus();
        if (action === 'remove') panel.remove();
        if (action === 'replace') panel.outerHTML = '<section id="choices" data-open><button>New</button></section>';
      },
      { once: true },
    );
    key(trigger, 'ArrowDown');
    await new Promise(requestAnimationFrame);
    const expected =
      action === 'redirect' ? input : action === 'replace' ? root.querySelector('section button') : trigger;
    assert.equal(document.activeElement === expected, true);
    assert.equal(trigger.getAttribute('aria-expanded'), String(action !== 'remove'));
    assert.deepEqual(errors, []);
  });
}

test('a closed replacement panel can reopen on the first click and leaves Escape available when absent', async (t) => {
  const { render } = withRegistry(t);
  const root = await render(menu('dynamic', 'arrows'));
  const trigger = root.firstElementChild;
  click(trigger);
  root.lastElementChild.outerHTML = '<section id="dynamic"><button>New</button></section>';
  click(trigger);
  assert.ok(root.lastElementChild.hasAttribute('data-open'));
  assert.equal(key(document.body, 'ArrowDown'), true);
  root.lastElementChild.remove();
  assert.equal(key(trigger, 'Escape'), true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.ok(!root.hasAttribute('data-open'));
});

test('announcements follow focus into a shadow modal and back to the page', (t) => {
  const { sigmx, stage } = withRegistry(t);
  for (const el of document.querySelectorAll('[data-announce]')) el.remove();
  stage.innerHTML = '<div data-announce="polite"></div><section></section>';
  const shadow = stage.lastElementChild.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<dialog><input><div data-announce="polite"></div></dialog>';
  const dialog = shadow.firstElementChild;
  const input = dialog.firstElementChild;
  // happy-dom tracks shadow focus but does not match :modal.
  t.mock.method(input, 'closest', (selector) => (selector === 'dialog:modal' && dialog.open ? dialog : null));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  dialog.showModal();
  input.focus();
  sigmx.runtime.handle('sigmx-announce', { message: '完了' });
  t.mock.timers.tick(50);
  assert.equal(dialog.lastElementChild.textContent, '完了');
  assert.equal(stage.firstElementChild.textContent, '');
  sigmx.runtime.handle('sigmx-announce', { message: 'Closed' });
  dialog.close();
  t.mock.timers.tick(50);
  assert.equal(stage.firstElementChild.textContent, '', 'the page region gets its own clear frame');
  t.mock.timers.tick(50);
  assert.equal(dialog.lastElementChild.textContent, '');
  assert.equal(stage.firstElementChild.textContent, 'Closed');
});

test('dialog restores focus when close fires before blur and respects an outside focus transfer', async (t) => {
  const { stage } = withRegistry(t);
  stage.innerHTML =
    '<button data-dialog-open="draft">Edit</button><dialog id="draft" data-dialog><input></dialog><button>Next</button>';
  await tick();
  const [opener, dialog, next] = stage.children;
  for (const target of [dialog.firstChild, next]) {
    click(opener);
    target.focus();
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
    assert.ok(document.activeElement === (target === next ? next : opener));
  }
});
