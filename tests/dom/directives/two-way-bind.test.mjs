import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, tick, until } from '../helpers.mjs';

const input = (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

test('bind on a text input works both ways and seeds the signal from the element', async (t) => {
  const { $, render } = app(t);
  const el = await render('<input data-bind:name value="seed">');
  assert.equal($.name, 'seed');
  $.name = 'Ada';
  assert.equal(el.value, 'Ada');
  input(el, 'Grace');
  assert.equal($.name, 'Grace');
});

test('bind with a value instead of a key, and dotted paths', async (t) => {
  const { $, render } = app(t);
  $.user = { email: 'a@b' };
  const el = await render('<input data-bind="user.email">');
  assert.equal(el.value, 'a@b');
  input(el, 'c@d');
  assert.equal($.user.email, 'c@d');
});

test('number and range inputs bind numbers', async (t) => {
  const { $, render } = app(t);
  const el = await render('<input type="number" data-bind:qty value="2">');
  assert.equal($.qty, 2);
  input(el, '7');
  assert.equal($.qty, 7);
  input(el, '');
  assert.equal($.qty, '');
});

test('checkboxes: boolean alone, array when the signal is an array, own value when set', async (t) => {
  const { $, render } = app(t);
  $.tags = ['a'];
  const el = await render(
    '<div><input type="checkbox" data-bind:agree><input type="checkbox" data-bind:tags value="a"><input type="checkbox" data-bind:tags value="b"><input type="checkbox" data-bind:plan value="pro"></div>',
  );
  const [agree, a, b, plan] = el.children;
  assert.equal($.agree, false, 'seeded from the element');
  agree.click();
  assert.equal($.agree, true);
  assert.equal(a.checked, true);
  assert.equal(b.checked, false);
  b.click();
  assert.deepEqual([...$.tags].sort(), ['a', 'b']);
  a.click();
  assert.deepEqual([...$.tags], ['b']);
  plan.click();
  assert.equal($.plan, 'pro');
  plan.click();
  assert.equal($.plan, '');
});

test('radios bind the checked value and share a name', async (t) => {
  const { $, render } = app(t);
  $.size = 'm';
  const el = await render(
    '<div><input type="radio" data-bind:size value="s"><input type="radio" data-bind:size value="m"></div>',
  );
  const [s, m] = el.children;
  assert.equal(m.checked, true);
  assert.equal(s.name, 'size');
  s.click();
  assert.equal($.size, 's');
});

test('select single and multiple', async (t) => {
  const { $, render } = app(t);
  $.one = 'b';
  $.many = ['x'];
  const el = await render(
    '<div><select data-bind:one><option>a</option><option>b</option></select><select multiple data-bind:many><option>x</option><option>y</option></select></div>',
  );
  const [single, multi] = el.children;
  assert.equal(single.value, 'b');
  single.value = 'a';
  single.dispatchEvent(new Event('change', { bubbles: true }));
  assert.equal($.one, 'a');
  assert.equal(multi.options[0].selected, true);
  multi.options[1].selected = true;
  multi.dispatchEvent(new Event('change', { bubbles: true }));
  assert.deepEqual([...$.many], ['x', 'y']);
  $.many = ['y'];
  assert.equal(multi.options[0].selected, false);
});

test('multi-select matches exact string values across groups, duplicates and in-place edits', async (t) => {
  const { $, render } = app(t);
  $.items = [1, '東京', 1];
  const el = await render(`<select multiple data-bind:items>
    <optgroup label="A"><option>1</option><option>01</option></optgroup>
    <optgroup label="B"><option>東京</option><option>1</option><option>🚀</option></optgroup>
  </select>`);
  const selected = () => [...el.options].filter((o) => o.selected).map((o) => o.value);
  assert.deepEqual(selected(), ['1', '東京', '1']);
  $.items.splice(0, 3, '01', '🚀');
  assert.deepEqual(selected(), ['01', '🚀']);
  $.items = '01';
  assert.deepEqual(selected(), []);
  $.items = ['東京'];
  assert.deepEqual(selected(), ['東京']);
});

test('textarea and __event adapters', async (t) => {
  const { $, render } = app(t);
  $.note = 'n';
  const el = await render('<div><textarea data-bind:note></textarea><input data-bind:late__event.change></div>');
  const [ta, late] = el.children;
  assert.equal(ta.value, 'n');
  input(ta, 'changed');
  assert.equal($.note, 'changed');
  input(late, 'typing');
  assert.equal($.late, undefined, 'input events ignored when __event.change is set');
  late.dispatchEvent(new Event('change', { bubbles: true }));
  assert.equal($.late, 'typing');
});

test('bind resyncs when the morph changes a default value', async (t) => {
  const { $, render } = app(t);
  const el = await render('<input data-bind:v value="one">');
  el.value = 'server';
  el.dispatchEvent(new Event('sigmx-prop-change', { bubbles: true }));
  assert.equal($.v, 'server');
});

test('file inputs bind selected files as data URLs without the prefix', async (t) => {
  const { $, render } = app(t);
  const el = await render('<input type="file" data-bind:uploads>');
  const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
  Object.defineProperty(el, 'files', { configurable: true, value: [file] });
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => $.uploads);
  assert.equal($.uploads.length, 1);
  const [upload] = $.uploads;
  assert.equal(upload.name, 'hello.txt');
  assert.equal(upload.type, 'text/plain');
  assert.equal(upload.size, 5);
  assert.equal(upload.contents, 'aGVsbG8=');
});

test('bind falls back to a value attribute for elements without a value property', async (t) => {
  const { $, render } = app(t);
  const el = await render('<div data-bind:label value="initial"></div>');
  assert.equal($.label, 'initial');
  $.label = 'updated';
  assert.equal(el.getAttribute('value'), 'updated');
});

for (const action of ['replace', 'clear', 'remove', 'destroy', 'rebind', 'change type']) {
  test(`late file reads cannot publish after ${action}`, async (t) => {
    const { $, render, sigmx } = app(t);
    const el = await render('<input type="file" data-bind="uploads">');
    const pending = new Map();
    t.mock.method(FileReader.prototype, 'readAsDataURL', function (file) {
      pending.set(file.name, () => this.onloadend());
    });
    const choose = (...names) => {
      Object.defineProperty(el, 'files', { configurable: true, value: names.map((name) => new File(['x'], name)) });
      el.dispatchEvent(new Event('change'));
    };
    choose('old.txt', '古い.txt');
    pending.get('古い.txt')();
    if (action === 'replace') {
      choose('ใหม่.txt', 'جديد.txt');
      pending.get('جديد.txt')();
      pending.get('ใหม่.txt')();
    } else if (action === 'clear') choose();
    else if (action === 'remove') el.remove();
    else if (action === 'destroy') sigmx.destroy();
    else if (action === 'rebind') el.setAttribute('data-bind', 'next');
    else el.type = 'text';
    await tick();
    pending.get('old.txt')();
    await tick();
    assert.deepEqual(
      $.uploads?.map((f) => f.name),
      action === 'replace' ? ['ใหม่.txt', 'جديد.txt'] : action === 'clear' ? [] : undefined,
    );
    assert.equal($.next, undefined);
  });
}

test('form reset updates one form after default handling and leaves siblings alone', async (t) => {
  const { $, render } = app(t);
  const root = await render(
    '<main><form><input data-bind:city value="東京"><input type="radio" value="s" data-bind:size></form><form><input data-bind:other></form></main>',
  );
  $.city = 'دبي';
  $.size = 's';
  $.other = 'unchanged';
  // happy-dom does not implement :indeterminate for radio groups.
  const radio = root.querySelector('input[type=radio]');
  t.mock.method(radio, 'matches', (selector) => selector === ':indeterminate' && !radio.checked);
  root.firstElementChild.reset();
  await tick();
  assert.equal($.city, '東京');
  assert.equal($.size, '');
  assert.equal($.other, 'unchanged');
});

for (const action of ['cancel', 'destroy', 'remove', 'rebind']) {
  test(`queued reset ignores ${action} before the default action settles`, async (t) => {
    const { $, sigmx, render } = app(t);
    const form = await render('<form><input data-bind="name" value="start"></form>');
    $.name = 'edited';
    if (action === 'cancel') form.addEventListener('reset', (e) => e.preventDefault());
    form.reset();
    if (action === 'destroy') sigmx.destroy();
    if (action === 'remove') form.remove();
    if (action === 'rebind') form.firstElementChild.setAttribute('data-bind', 'next');
    await tick();
    assert.equal($.name, 'edited');
  });
}

test('a reset clears completed file reads without creating unused file signals', async (t) => {
  const { $, render } = app(t);
  const form = await render('<form><input type="file" data-bind:done><input type="file" data-bind:unused></form>');
  $.done = [{ name: 'draft.txt' }];
  form.reset();
  await tick();
  assert.deepEqual([...$.done], []);
  assert.equal($.unused, undefined);
});

test('a rejected reset write reports the field and lets other fields reset', async (t) => {
  const { $, render, errors, store } = app(t);
  const form = await render('<form><input data-bind:city value="東京"><input data-bind:note value="initial"></form>');
  $.city = 'دبي';
  $.note = 'draft';
  const set = store.set;
  t.mock.method(store, 'set', (path, value) => {
    if (path === 'city') throw new Error('read only');
    return set(path, value);
  });
  form.reset();
  await tick();
  assert.equal(errors[0]?.message, 'read only');
  assert.equal($.note, 'initial');
});

test('bindings share a reset listener and release it when the last field is removed', async (t) => {
  const { render } = app(t);
  const add = t.mock.method(document, 'addEventListener');
  const remove = t.mock.method(document, 'removeEventListener');
  const calls = (method) => method.mock.calls.filter(({ arguments: args }) => args[0] === 'reset');
  const form = await render('<form><input data-bind:x><input data-bind:y></form>');
  assert.equal(calls(add).length, 1);
  form.firstElementChild.remove();
  await tick();
  assert.equal(calls(remove).length, 0);
  form.remove();
  await tick();
  assert.deepEqual(
    calls(remove).map((c) => c.arguments),
    calls(add).map((c) => c.arguments),
  );
});

test('reset timers belong only to fields that participated in that reset', async (t) => {
  const { $, render } = app(t);
  const root = await render(
    '<main><form><input data-bind:first value="one"><input data-bind:second value="two"></form><form><input data-bind:third></form><form></form></main>',
  );
  const [form, other, empty] = root.children;
  $.first = $.second = $.third = 'edited';
  const schedule = t.mock.method(globalThis, 'setTimeout');
  const cancel = t.mock.method(globalThis, 'clearTimeout');
  empty.reset();
  assert.equal(schedule.mock.callCount(), 0);
  form.reset();
  other.reset();
  assert.equal(schedule.mock.callCount(), 2);
  const [first, second] = schedule.mock.calls.map((c) => c.result);
  form.firstElementChild.remove();
  other.remove();
  await Promise.resolve();
  const cancelled = (timer) => cancel.mock.calls.some((c) => c.arguments[0] === timer);
  assert.ok(cancelled(second));
  assert.ok(!cancelled(first));
  await tick();
  assert.equal($.first, 'edited');
  assert.equal($.second, 'two');
  assert.equal($.third, 'edited');
  form.remove();
  await tick();
  assert.ok(!cancelled(first), 'finished resets unregister their cleanup');
});
