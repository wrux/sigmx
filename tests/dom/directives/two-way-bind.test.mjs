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
  const { $, render, errors } = app(t);
  $.note = 'n';
  const el = await render('<div><textarea data-bind:note></textarea><input data-bind:late__event.change></div>');
  const [ta, late] = el.children;
  assert.equal(ta.value, 'n');
  input(ta, 'changed');
  assert.equal($.note, 'changed');
  ta.value = 'committed';
  ta.dispatchEvent(new Event('change'));
  assert.equal($.note, 'committed');
  $.note = null;
  assert.equal(ta.value, '');
  // Native text inputs expose null here. happy-dom supplies an empty FileList.
  Object.defineProperty(late, 'files', { value: null });
  input(late, 'typing');
  assert.equal($.late, undefined, 'input events ignored when __event.change is set');
  late.dispatchEvent(new Event('change', { bubbles: true }));
  await tick();
  assert.equal($.late, 'typing');
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
  );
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
      Object.defineProperty(this, 'result', { value: 'data:;base64,eA==' });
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
  const form = await render('<form><input data-bind:x></form>');
  assert.equal(calls(add).length, 1);
  form.insertAdjacentHTML('beforeend', '<input data-bind:y>');
  await tick();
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

test('numeric choices and range edits keep their types and do not rename ordinary inputs', async (t) => {
  const { $, render } = app(t);
  $.plan = 1;
  $.choice = 2;
  const el = await render(`<div>
    <input type="radio" data-bind:plan value="1"><input type="radio" data-bind:plan value="2">
    <input type="range" data-bind:volume value="5">
    <select data-bind:choice><option>1</option><option>2</option></select>
  </div>`);
  const [first, second, range, select] = el.children;
  assert.equal(first.checked, true);
  assert.equal(second.checked, false);
  second.click();
  assert.equal($.plan, 2);
  first.dispatchEvent(new Event('input'));
  assert.equal($.plan, 2);
  assert.equal(range.name, '');
  input(range, '12');
  assert.equal($.volume, 12);
  select.value = '1';
  select.dispatchEvent(new Event('input'));
  assert.equal($.choice, 2);
  select.dispatchEvent(new Event('change'));
  assert.equal($.choice, 1);
});

test('checkbox writes distinguish a boolean from a named value', async (t) => {
  const { $, render } = app(t);
  $.agree = true;
  $.plan = 'other';
  const el = await render(
    '<div><input type="checkbox" data-bind:agree><input type="checkbox" value="premium" data-bind:plan></div>',
  );
  const [agree, plan] = el.children;
  assert.equal(agree.checked, true);
  assert.equal(plan.checked, false);
  $.plan = 'premium';
  assert.equal(plan.checked, true);
});

test('an incomplete number and already matching values are not rewritten', async (t) => {
  const { $, render } = app(t);
  const field = await render('<input type="number" data-bind:qty>');
  const writes = t.mock.setter(HTMLInputElement.prototype, 'value');
  Object.defineProperty(field, 'validity', { value: { badInput: true }, configurable: true });
  $.qty = 45;
  assert.equal(writes.mock.callCount(), 0);
  delete field.validity;
  input(field, '7');
  assert.equal(writes.mock.callCount(), 1);
  $.qty = null;
  assert.equal(field.value, '');
});

test('a custom field without validity binds on change and ignores a synchronous rebind', async (t) => {
  const { $, render, errors } = app(t);
  const field = await render('<span data-bind="  choice  "></span>');
  field.value = 'chosen';
  field.dispatchEvent(new Event('change'));
  assert.equal($.choice, 'chosen');
  $.choice = 'other';
  assert.equal(field.value, 'other');
  field.setAttribute('data-bind', 'newpath');
  field.value = 'pending';
  field.dispatchEvent(new Event('change'));
  assert.equal($.choice, 'other');
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
  );
});

test('multi-select changes write only options whose state changes', async (t) => {
  const { $, render } = app(t);
  $.choices = ['a'];
  const el = await render(
    '<select multiple data-bind:choices><option>a</option><option>b</option><option>c</option></select>',
  );
  const writes = t.mock.setter(HTMLOptionElement.prototype, 'selected');
  $.choices = ['a', 'b'];
  assert.equal(writes.mock.callCount(), 1);
  assert.equal(el.options[1].selected, true);
});

test('a queued reset ignores controls moved out of a form and preserves indeterminate checkboxes', async (t) => {
  const { $, render } = app(t);
  const root = await render(
    '<main><form><input data-bind:first value="one"><input type="checkbox" data-bind:box checked></form><form></form></main>',
  );
  const [form, next] = root.children;
  $.first = 'edited';
  $.box = false;
  form.reset();
  next.append(form.firstElementChild);
  const box = form.firstElementChild;
  box.indeterminate = true;
  // happy-dom lacks the native :indeterminate state.
  t.mock.method(box, 'matches', (selector) => selector === ':indeterminate');
  await tick();
  assert.equal($.first, 'edited');
  assert.equal($.box, true);
});

for (const scenario of ['new identity', 'more files', 'missing list', 'missing result']) {
  test(`file reads recheck the browser selection after asynchronous completion: ${scenario}`, async (t) => {
    const errors = [];
    const { $, render } = app(t, { onError: (e, info) => errors.push([e.name, e.message, info.attr]) });
    const field = await render('<input type="file" data-bind:uploads>');
    const first = new File(['a'], 'same.txt');
    const next = new File(['b'], 'same.txt');
    const select = (files) => Object.defineProperty(field, 'files', { value: files, configurable: true });
    let finish;
    t.mock.method(FileReader.prototype, 'readAsDataURL', function () {
      finish = () => this.onloadend();
    });
    select([first]);
    field.dispatchEvent(new Event('change'));
    if (scenario === 'new identity') select([next]);
    if (scenario === 'more files') select([first, next]);
    if (scenario === 'missing list') select(null);
    finish();
    await tick();
    if (scenario === 'missing result') {
      assert.deepEqual([...$.uploads], []);
      assert.deepEqual(errors, [['AbortError', '', 'data-bind:uploads']]);
    } else {
      assert.equal($.uploads, undefined);
      assert.equal(errors.length, 0);
    }
  });
}

test('file bindings never write a path to the picker or clear the signal on a plain input', async (t) => {
  const { $, render, errors } = app(t);
  const form = await render('<form><input type="file" data-bind:uploads></form>');
  const field = form.firstElementChild;
  const writes = t.mock.setter(HTMLInputElement.prototype, 'value');
  $.uploads = [{ name: 'previous.txt' }];
  field.dispatchEvent(new Event('input'));
  assert.equal(writes.mock.callCount(), 0);
  assert.equal($.uploads[0].name, 'previous.txt');
  form.reset();
  Object.defineProperty(field, 'files', { value: [new File(['x'], 'new.txt')] });
  await tick();
  assert.equal($.uploads[0].name, 'previous.txt');
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
  );
});

test('a picker with a pre-existing selection never seeds a signal with the displayed path', async (t) => {
  const { sigmx, $, errors } = app(t);
  const field = document.createElement('input');
  field.type = 'file';
  field.setAttribute('data-bind:uploads', '');
  Object.defineProperty(field, 'value', { value: 'C:\\fakepath\\photo.jpg' });
  sigmx.apply(field);
  assert.equal($.uploads, undefined);
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
  );
});

test('non-form bindings skip reset tracking and install a single change listener', async (t) => {
  const { sigmx } = app(t);
  const field = document.createElement('span');
  field.setAttribute('data-bind:label', '');
  const add = t.mock.method(field, 'addEventListener');
  sigmx.apply(field);
  assert.deepEqual(add.mock.calls.map((call) => call.arguments[0]).sort(), ['change', 'sigmx-prop-change']);
});

test('clearing a radio selection only resets the group on a form reset', async (t) => {
  const { render, $ } = app(t);
  const field = await render('<input type="radio" data-bind:plan value="a">');
  $.plan = 'b';
  t.mock.method(field, 'matches', (selector) => selector === ':indeterminate');
  field.dispatchEvent(new Event('input'));
  assert.equal($.plan, 'b');
});

test('destroy after a newer read completes cannot revive a pending read of the same file', async (t) => {
  const { $, render, sigmx } = app(t);
  const field = await render('<input type="file" data-bind:uploads>');
  Object.defineProperty(field, 'files', { value: [new File(['x'], 'same.txt')] });
  const pending = [];
  t.mock.method(FileReader.prototype, 'readAsDataURL', function () {
    Object.defineProperty(this, 'result', { value: 'data:;base64,eA==' });
    pending.push(() => this.onloadend());
  });
  field.dispatchEvent(new Event('change'));
  field.dispatchEvent(new Event('change'));
  pending[1]();
  await tick();
  assert.equal($.uploads[0].name, 'same.txt');
  sigmx.destroy();
  $.uploads = [];
  pending[0]();
  await tick();
  assert.equal($.uploads.length, 0);
});

for (const outcome of ['current', 'obsolete', 'destroyed', 'throw']) {
  test(`a failed file read cannot publish a partial selection or stale error when ${outcome}`, async (t) => {
    const { $, render, errors, sigmx } = app(t);
    const field = await render('<input type="file" multiple data-bind:uploads>');
    const choose = (...names) => {
      Object.defineProperty(field, 'files', { configurable: true, value: names.map((name) => new File(['x'], name)) });
      field.dispatchEvent(new Event('change'));
    };
    const failed = new DOMException('Permission denied', 'NotReadableError');
    let finish;
    t.mock.method(FileReader.prototype, 'readAsDataURL', function (file) {
      if (file.name === 'bad.txt') {
        if (outcome === 'throw') throw failed;
        Object.defineProperty(this, 'error', { value: failed });
        finish = () => this.onloadend();
      } else {
        Object.defineProperty(this, 'result', { value: 'data:;base64,eA==' });
        this.onloadend();
      }
    });
    $.uploads = [{ name: 'old.txt' }];
    choose('valid.txt', 'bad.txt');
    if (outcome === 'obsolete') choose('new.txt');
    if (outcome === 'destroyed') sigmx.destroy();
    finish?.();
    await tick();
    const expected = outcome === 'obsolete' ? ['new.txt'] : outcome === 'destroyed' ? ['old.txt'] : [];
    assert.deepEqual(
      $.uploads.map((file) => file.name),
      expected,
    );
    assert.deepEqual(
      errors.map((e) => [e.message, e.info.attr]),
      expected.length ? [] : [['Permission denied', 'data-bind:uploads']],
    );
  });
}

test('a failed asynchronous file signal write reports through the binding', async (t) => {
  const { render, store, errors } = app(t);
  const field = await render('<input type="file" data-bind:uploads>');
  t.mock.method(store, 'set', () => {
    throw new Error('read only');
  });
  field.dispatchEvent(new Event('change'));
  await tick();
  assert.deepEqual(
    errors.map((e) => [e.message, e.info.attr]),
    [['read only', 'data-bind:uploads']],
  );
});
