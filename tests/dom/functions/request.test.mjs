import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handler } from '../../../dist/kernel/index.js';
import {
  app,
  event,
  htmlResponse,
  jsonResponse,
  lastEvent,
  mockFetch,
  native,
  sseResponse,
  streamResponse,
  tick,
  until,
} from '../helpers.mjs';

const click = async (el) => {
  el.click();
  await tick();
};

test('@get sends signals in the query with the request headers; JSON replies merge', async (t) => {
  const calls = mockFetch(t, () => jsonResponse({ fromServer: 42 }));
  const { $, render } = app(t);
  $.q = 'hello';
  $._secret = 'no';
  $.nested = { _hidden: 1, shown: 2 };
  const el = await render('<button data-on:click="@get(\'/api/one\')"></button>');
  await click(el);
  await until(() => $.fromServer === 42);
  const req = calls[0];
  const url = new URL(req.url);
  assert.equal(url.pathname, '/api/one');
  assert.deepEqual(
    JSON.parse(url.searchParams.get('sigmx')),
    { q: 'hello', nested: { shown: 2 } },
    'underscore paths excluded',
  );
  assert.equal(req.headers.get('sigmx-request'), 'true');
  assert.match(req.headers.get('accept'), /text\/event-stream/);
});

test('@post sends a JSON body; filter, payload and headers options', async (t) => {
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { $, render } = app(t);
  $.a = 1;
  $.b = 2;
  const el = await render(
    '<div><button id="p" data-on:click="@post(\'/api/two\')"></button><button id="f" data-on:click="@put(\'/api/three\', { filter: { include: /^a$/ }, headers: { \'X-Test\': \'1\' } })"></button><button id="y" data-on:click="@patch(\'/api/four\', { payload: { only: true } })"></button></div>',
  );
  await click(el.querySelector('#p'));
  await click(el.querySelector('#f'));
  await click(el.querySelector('#y'));
  await until(() => calls.length === 3);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.get('content-type'), 'application/json');
  assert.deepEqual(await calls[0].json(), { a: 1, b: 2 });
  assert.deepEqual(await calls[1].json(), { a: 1 });
  assert.equal(calls[1].headers.get('x-test'), '1');
  assert.deepEqual(await calls[2].json(), { only: true });
});

test('HTML replies morph by id, or by the selector and mode headers', async (t) => {
  let n = 0;
  mockFetch(t, () =>
    ++n === 1
      ? htmlResponse('<p id="out" class="x">from server</p>')
      : htmlResponse('<li>appended</li>', { 'sigmx-selector': '#list', 'sigmx-mode': 'append' }),
  );
  const { render } = app(t);
  const el = await render(
    '<div><p id="out">before</p><ul id="list"><li>a</li></ul><button data-on:click="@get(\'/api/html\')"></button></div>',
  );
  const p = el.querySelector('#out');
  await click(el.querySelector('button'));
  await until(() => p.textContent === 'from server');
  assert.equal(p.className, 'x');
  await click(el.querySelector('button'));
  await until(() => el.querySelector('#list').children.length === 2);
  assert.equal(el.querySelector('#list').lastElementChild.textContent, 'appended');
});

test('JSON replies honour the only-if-missing header', async (t) => {
  mockFetch(t, () => jsonResponse({ a: 9, b: 1 }, { 'sigmx-only-if-missing': 'true' }));
  const { $, render } = app(t);
  $.a = 1;
  const el = await render('<button data-on:click="@get(\'/api/oim\')"></button>');
  await click(el);
  await until(() => $.b === 1);
  assert.equal($.a, 1);
});

test('event-stream replies route every event to handlers and announce them', async (t) => {
  mockFetch(t, () =>
    sseResponse(
      event('sigmx-patch-signals', ['signals {"s": 1}']) +
        event('sigmx-patch-elements', ['selector #t', 'mode inner', 'elements <b>x</b>']) +
        event('sigmx-custom', ['a 1', 'b two words']),
    ),
  );
  const seen = lastEvent(t, 'sigmx-server-event');
  const custom = [];
  const { $, render, sigmx } = app(t);
  sigmx.use(handler({ name: 'custom', handle: (_, data) => custom.push(data) }));
  const el = await render('<div><p id="t"></p><button data-on:click="@get(\'/api/sse\')"></button></div>');
  await click(el.querySelector('button'));
  await until(() => custom.length === 1);
  assert.equal($.s, 1);
  assert.equal(el.querySelector('#t').innerHTML, '<b>x</b>');
  assert.deepEqual(custom[0], { a: '1', b: 'two words' });
  assert.deepEqual(
    seen.map((e) => e.event),
    ['sigmx-patch-signals', 'sigmx-patch-elements', 'sigmx-custom'],
  );
});

test('a live stream applies patches as they arrive; the indicator tracks it', async (t) => {
  const stream = streamResponse();
  mockFetch(t, () => stream.response);
  const { $, render } = app(t);
  const el = await render('<div><button data-on:click="@get(\'/api/live\')" data-indicator:busy></button></div>');
  assert.equal($.busy, false);
  await click(el.querySelector('button'));
  await until(() => $.busy === true);
  stream.send(event('sigmx-patch-signals', ['signals {"p": 10}']));
  await until(() => $.p === 10);
  stream.send(event('sigmx-patch-signals', ['signals {"p": 20}']));
  await until(() => $.p === 20);
  stream.close();
  await until(() => $.busy === false);
});

test('status errors emit a sigmx-fetch error and do not throw; onStatusError retries with backoff', async (t) => {
  let n = 0;
  mockFetch(t, () =>
    new native.Response('nope', {
      status: ++n < 3 ? 500 : 200,
      headers: { 'content-type': 'application/json' },
    }).clone(),
  );
  const fetches = lastEvent(t, 'sigmx-fetch');
  const { $, render, errors } = app(t);
  const el = await render(
    '<div><button id="a" data-on:click="@get(\'/api/fail\')"></button><button id="b" data-on:click="@get(\'/api/retry\', { retry: { onStatusError: true, interval: 1, attempts: 5 } })"></button></div>',
  );
  await click(el.querySelector('#a'));
  await until(() => fetches.some((f) => f.type === 'finished'));
  assert.ok(fetches.some((f) => f.type === 'error' && f.status === 500));
  assert.equal(errors.length, 0);
  n = 0;
  mockFetch(t, () => (++n < 3 ? new native.Response('', { status: 503 }) : jsonResponse({ ok: n })));
  await click(el.querySelector('#b'));
  await until(() => $.ok === 3);
});

test('an exception while applying a response is reported once and not retried', async (t) => {
  const calls = mockFetch(
    t,
    () =>
      new native.Response('<p>x</p>', {
        headers: { 'content-type': 'text/html', 'sigmx-selector': '#t', 'sigmx-mode': 'sideways' },
      }),
  );
  const { render, errors } = app(t);
  const el = await render(
    '<div id="t"><button data-on:click="@get(\'/api/bad-mode\', { retry: { interval: 1 } })"></button></div>',
  );
  await click(el.querySelector('button'));
  await until(() => errors.length === 1);
  await tick(30);
  assert.equal(calls.length, 1, 'no retry for a handler error');
  assert.match(errors[0].message, /: 10$/);
});

test('a second request to the same URL aborts the first unless abort is none; unmount aborts too', async (t) => {
  const pending = [];
  mockFetch(
    t,
    (req) =>
      new Promise(
        (_, reject) =>
          req.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }) || pending.push(req),
      ),
  );
  const fetches = lastEvent(t, 'sigmx-fetch');
  const { render, errors } = app(t);
  const el = await render(
    '<div><button id="r" data-on:click="@get(\'/api/slow\')"></button><button id="n" data-on:click="@get(\'/api/slow2\', { abort: \'none\' })"></button></div>',
  );
  await click(el.querySelector('#r'));
  await click(el.querySelector('#r'));
  await until(() => pending.length === 2);
  assert.equal(pending[0].signal.aborted, true, 'replaced');
  assert.equal(pending[1].signal.aborted, false);
  await click(el.querySelector('#n'));
  await click(el.querySelector('#n'));
  await until(() => pending.length === 4);
  assert.equal(pending[2].signal.aborted, false, 'abort: none lets them overlap');
  el.remove();
  await tick();
  assert.equal(pending[1].signal.aborted, true, 'unmount aborts in-flight requests');
  assert.equal(pending[3].signal.aborted, true);
  await until(() => fetches.filter((f) => f.type === 'finished').length === 4);
  assert.equal(errors.length, 0, 'aborts are silent');
});

test('contentType form posts urlencoded fields, appends them to GET queries, and respects validity', async (t) => {
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { render } = app(t);
  const reported = [];
  const original = HTMLFormElement.prototype.reportValidity;
  t.after(() => (HTMLFormElement.prototype.reportValidity = original));
  HTMLFormElement.prototype.reportValidity = function () {
    const ok = this.checkValidity();
    if (!ok) reported.push(this.id);
    return ok;
  };
  const el = await render(
    '<div><form id="f" data-on:submit="@post(\'/api/form\', { contentType: \'form\' })"><input name="email" value="a@b"><input name="tag" value="x"><button type="submit"></button></form>' +
      '<form id="g" data-on:submit="@get(\'/api/formget\', { contentType: \'form\' })"><input name="q" value="hi"></form>' +
      '<form id="h" data-on:submit="@post(\'/api/invalid\', { contentType: \'form\' })"><input name="r" required></form>' +
      '<form id="s"><input name="from" value="sel"></form><button id="sel" data-on:click="@post(\'/api/selector\', { contentType: \'form\', selector: \'#s\' })"></button></div>',
  );
  const submit = (id) =>
    el.querySelector(`#${id}`).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  submit('f');
  submit('g');
  submit('h');
  await click(el.querySelector('#sel'));
  await until(() => calls.length === 3);
  // fetch labels a URLSearchParams body itself, charset included.
  assert.match(calls[0].headers.get('content-type'), /^application\/x-www-form-urlencoded\b/);
  assert.equal(await calls[0].text(), 'email=a%40b&tag=x');
  assert.equal(new URL(calls[1].url).searchParams.get('q'), 'hi');
  assert.deepEqual(reported, ['h'], 'invalid form reported, nothing sent');
  assert.equal(await calls[2].text(), 'from=sel');
});

test('reconnect resumes with Last-Event-ID and 204 ends a request', async (t) => {
  const calls = mockFetch(t, (_, n) =>
    n === 1
      ? sseResponse('id: 5\nevent: sigmx-patch-signals\ndata: signals {"a":1}\n\n')
      : new native.Response(null, { status: 204 }),
  );
  const { $, render } = app(t);
  const el = await render(
    '<button data-on:click="@get(\'/api/reconnect\', { reconnect: true, retry: { interval: 1, attempts: 2 } })"></button>',
  );
  await click(el);
  await until(() => calls.length === 2);
  assert.equal($.a, 1);
  assert.equal(calls[1].headers.get('last-event-id'), '5');
});

test('a missing URL is an error; requests made inside an attribute are cleaned up with it', async (t) => {
  const { render, errors } = app(t);
  const el = await render('<button data-on:click="@get(\'\')"></button>');
  await click(el);
  assert.match(errors.at(-1).message, /: 11$/);
});

test('@delete sends signals in the query like GET, without a body', async (t) => {
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { $, render } = app(t);
  $.id = 7;
  const el = await render('<button data-on:click="@delete(\'/api/items\')"></button>');
  await click(el);
  await until(() => calls.length === 1);
  assert.equal(calls[0].method, 'DELETE');
  assert.deepEqual(JSON.parse(new URL(calls[0].url).searchParams.get('sigmx')), { id: 7 });
  assert.equal(calls[0].body, null);
});

for (const order of [
  [0, 1, 2],
  [2, 1, 0],
  [1, 2, 0],
]) {
  test(`overlapping requests finishing in order ${order.join(',')} keep the indicator until the last response`, async (t) => {
    const pending = [];
    const requests = mockFetch(t, () => new Promise((resolve) => pending.push(resolve)));
    const events = lastEvent(t, 'sigmx-fetch');
    const { render, $, errors } = app(t);
    const button = await render(
      `<button data-indicator:busy data-on:click="@get('/parallel',{abort:'none'})"></button>`,
    );
    for (let i = 0; i < 3; i++) button.click();
    await until(() => pending.length === 3);
    assert.ok(requests.every((r) => !r.signal.aborted));
    for (const [index, id] of order.entries()) {
      pending[id](jsonResponse({ latest: id }));
      await until(() => events.filter((e) => e.type === 'finished').length === index + 1);
      assert.equal($.latest, id);
      assert.equal($.busy, index < 2);
    }
    assert.deepEqual(errors, []);
  });
}

test('replacing a stream during dispatch stops later patches already buffered in the same chunk', async (t) => {
  const stream = streamResponse();
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const requests = mockFetch(t, (_, i) => (i === 1 ? stream.response : pending));
  const events = lastEvent(t, 'sigmx-fetch');
  const { render, sigmx, $, errors } = app(t);
  const button = await render(`<button data-on:click="@get('/replace')"></button>`);
  sigmx.use(handler({ name: 'refresh', handle: () => button.click() }));
  $.text = 'original';
  button.click();
  stream.send(event('sigmx-refresh', ['now true']) + event('sigmx-patch-signals', ['signals {"text":"stale"}']));
  stream.close();
  await until(() => events.some((e) => e.type === 'finished'));
  const during = $.text;
  finish(jsonResponse({ text: 'current' }));
  await until(() => events.filter((e) => e.type === 'finished').length === 2);
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(during, 'original');
  assert.equal($.text, 'current');
  assert.deepEqual(errors, []);
});

test('moving the requesting button keeps its request and a later removal cancels it', async (t) => {
  const requests = mockFetch(
    t,
    (req) => new Promise((_, reject) => req.signal.addEventListener('abort', () => reject(req.signal.reason))),
  );
  const events = lastEvent(t, 'sigmx-fetch');
  const { render, sigmx, $, errors } = app(t);
  const button = `<button id="load" data-on:click="@get('/move')"></button>`;
  const root = await render(`<main id="page" data-indicator:busy>${button}</main>`);
  root.firstElementChild.click();
  await until(() => requests.length === 1);
  const patch = (elements) =>
    sigmx.runtime.handle('sigmx-patch-elements', { selector: '#page', mode: 'inner', elements });
  patch(`<section>${button}</section>`);
  await tick();
  assert.equal($.busy, true);
  assert.equal(requests[0].signal.aborted, false);
  patch('');
  await until(() => events.some((e) => e.type === 'finished'));
  assert.equal(requests[0].signal.aborted, true);
  assert.equal($.busy, false);
  assert.deepEqual(errors, []);
});

for (const [type, body, expected] of [
  ['Text/HTML; charset=UTF-8', '<p id="target">updated</p>', 'updated'],
  ['Application/JSON; charset=utf-8', '{"status":"updated"}', 'updated'],
  ['text/plain', '<p id="target">ignored</p>', 'original'],
]) {
  test(`response routing for ${type}`, async (t) => {
    mockFetch(t, () => new native.Response(body, { headers: { 'Content-Type': type } }));
    const events = lastEvent(t, 'sigmx-fetch');
    const { render, $ } = app(t);
    $.status = 'original';
    const root = await render(
      `<main><p id="target">original</p><button data-on:click="@get('/type')"></button></main>`,
    );
    root.querySelector('button').click();
    await until(() => events.some((e) => e.type === 'finished'));
    assert.equal(type.includes('JSON') ? $.status : root.querySelector('p').textContent, expected);
  });
}

test('a streamed list of server updates can be replayed without losing a draft or duplicating listeners', async (t) => {
  const stream = streamResponse();
  mockFetch(t, () => stream.response);
  const { render, $, errors } = app(t);
  const fetches = lastEvent(t, 'sigmx-fetch');
  const controls = '<input id="note" value="original"><button id="count" data-on:click="$clicks++">count</button>';
  const root = await render(
    `<main><section id="panel">${controls}</section><button id="load" data-on:click="@get('/updates')">load</button></main>`,
  );
  const input = root.querySelector('#note');
  input.value = 'local';
  $.clicks = 0;
  root.querySelector('#load').click();
  for (let i = 1; i <= 100; i++) {
    stream.send(event('sigmx-patch-elements', ['selector #panel', 'mode inner', `elements ${controls}<b>${i}</b>`]));
    stream.send(event('sigmx-patch-signals', [`signals {"revision":${i}}`]));
  }
  stream.close();
  await until(() => fetches.some((e) => e.type === 'finished'));
  await tick();
  assert.equal($.revision, 100);
  assert.equal(root.querySelector('b').textContent, '100');
  assert.ok(root.querySelector('#note') === input);
  assert.equal(input.value, 'local');
  root.querySelector('#count').click();
  assert.equal($.clicks, 1);
  assert.deepEqual(errors, []);
});

test('UTF-8 stream ids survive reconnect and an empty id clears the header', async (t) => {
  const calls = mockFetch(t, (_, n) =>
    n <= 2
      ? sseResponse(`id: ${n === 1 ? '東京📝' : ''}\nevent: sigmx-patch-signals\ndata: signals {"step":${n}}\n\n`)
      : new native.Response(null, { status: 204 }),
  );
  const { $, render, errors } = app(t);
  const el = await render(
    `<button data-on:click="@get('/resume',{reconnect:true,retry:{interval:1,attempts:2}})"></button>`,
  );
  await click(el);
  await until(() => calls.length === 3);
  assert.equal($.step, 2);
  assert.deepEqual(errors, []);
  assert.equal(calls[1].headers.get('last-event-id'), Buffer.from('東京📝').toString('latin1'));
  assert.equal(calls[2].headers.get('last-event-id'), null);
});

test('id-only blocks update the resume point even without a data line', async (t) => {
  const calls = mockFetch(t, (_, n) =>
    n === 1 ? sseResponse('id: 42\nretry: 1\n\n') : new native.Response(null, { status: 204 }),
  );
  const { render } = app(t);
  await click(await render(`<button data-on:click="@get('/id',{reconnect:true})"></button>`));
  await until(() => calls.length === 2);
  assert.equal(calls[1].headers.get('last-event-id'), '42');
});

test('teardown clears a long retry timeout before it fires', async (t) => {
  const calls = mockFetch(t, () => {
    throw new Error('offline');
  });
  const { render, sigmx } = app(t);
  const el = await render(`<button data-on:click="@get('/slow',{retry:{interval:60000}})"></button>`);
  const schedule = t.mock.method(globalThis, 'setTimeout');
  const cancel = t.mock.method(globalThis, 'clearTimeout');
  el.click();
  await until(() => schedule.mock.calls.some((c) => c.arguments[1] === 60000));
  const timer = schedule.mock.calls.find((c) => c.arguments[1] === 60000).result;
  t.after(() => clearTimeout(timer));
  sigmx.destroy();
  assert.ok(cancel.mock.calls.some((c) => c.arguments[0] === timer));
  assert.equal(calls.length, 1);
});

test('separate runtimes may load the same endpoint independently', async (t) => {
  const pending = [];
  const requests = mockFetch(t, () => new Promise((resolve) => pending.push(resolve)));
  const a = app(t),
    b = app(t);
  for (const instance of [a, b]) (await instance.render(`<button data-on:click="@get('/shared')"></button>`)).click();
  const overlap = requests.every((r) => !r.signal.aborted);
  pending[1](jsonResponse({ result: 2 }));
  pending[0](jsonResponse({ result: 1 }));
  await tick();
  assert.deepEqual([overlap, a.$.result, b.$.result], [true, 1, 2]);
});

test('teardown during a status error cannot start a new retry timer', async (t) => {
  const { render, sigmx } = app(t);
  const events = lastEvent(t, 'sigmx-fetch');
  mockFetch(t, () => new native.Response('unavailable', { status: 503 }));
  const button = await render(
    `<button data-on:click="@get('/down',{retry:{onStatusError:true,interval:60000}})"></button>`,
  );
  const stop = ({ detail }) => {
    if (detail.type === 'error') sigmx.destroy();
  };
  document.addEventListener('sigmx-fetch', stop);
  t.after(() => document.removeEventListener('sigmx-fetch', stop));
  const schedule = t.mock.method(globalThis, 'setTimeout');
  await click(button);
  const timers = schedule.mock.calls.filter((c) => c.arguments[1] === 60000);
  for (const timer of timers) clearTimeout(timer.result);
  assert.equal(timers.length, 0);
  assert.deepEqual(
    events.map((e) => e.type),
    ['started', 'error', 'finished'],
  );
});

test('a late error response after replacement emits no stale error', async (t) => {
  const pending = [];
  mockFetch(t, () => new Promise((resolve) => pending.push(resolve)));
  const events = lastEvent(t, 'sigmx-fetch');
  const { render } = app(t);
  const button = await render(`<button data-on:click="@get('/late')"></button>`);
  button.click();
  button.click();
  pending[0](new native.Response('ignored', { status: 500 }));
  pending[1](jsonResponse({ ok: true }));
  await tick();
  assert.deepEqual(
    events.map((e) => e.type),
    ['started', 'started', 'finished', 'finished'],
  );
});

test('removing the caller cancels an idle event stream even when fetch ignores abort', async (t) => {
  let cancelled = 0;
  const body = new native.ReadableStream({
    cancel() {
      cancelled++;
    },
  });
  mockFetch(t, () => new native.Response(body, { headers: { 'content-type': 'text/event-stream' } }));
  const events = lastEvent(t, 'sigmx-fetch');
  const { render, $, errors } = app(t);
  const root = await render(`<div data-indicator:busy><button data-on:click="@get('/idle')"></button></div>`);
  await click(root.firstChild);
  assert.equal($.busy, true);
  root.firstChild.remove();
  await tick();
  await tick();
  assert.deepEqual([cancelled, $.busy, events.map((e) => e.type), errors], [1, false, ['started', 'finished'], []]);
});

test('a server-event listener can replace the request before its stale patch is applied', async (t) => {
  const { render, $, errors } = app(t);
  const pending = [];
  const calls = mockFetch(t, (_, i) =>
    i === 1
      ? sseResponse(event('sigmx-patch-signals', ['signals {"obsolete":true}']))
      : new Promise((r) => pending.push(r)),
  );
  const button = await render(`<button data-on:click="@get('/event')"></button>`);
  const replace = () => button.click();
  document.addEventListener('sigmx-server-event', replace, { once: true });
  t.after(() => document.removeEventListener('sigmx-server-event', replace));
  await click(button);
  assert.equal(calls.length, 2);
  pending[0](jsonResponse({ latest: true }));
  await tick();
  assert.equal($.obsolete, undefined);
  assert.equal($.latest, true);
  assert.deepEqual(errors, []);
});

test('failed attempts release unread response bodies before retrying', async (t) => {
  let released = 0;
  const before = [];
  const { render, $, errors } = app(t);
  mockFetch(t, (_, i) => {
    before.push(released);
    return i === 3
      ? jsonResponse({ done: true })
      : new native.Response(
          new native.ReadableStream({
            cancel() {
              released++;
            },
          }),
          { status: 503 },
        );
  });
  const button = await render(
    `<button data-on:click="@get('/retry',{retry:{onStatusError:true,interval:1}})"></button>`,
  );
  button.click();
  await until(() => $.done);
  assert.deepEqual(before, [0, 1, 2]);
  assert.deepEqual(errors, []);
});

test('an absent or already errored body does not mask a status error', async (t) => {
  const body = new native.ReadableStream({
    start(c) {
      c.error(new Error('disconnected'));
    },
  });
  const calls = mockFetch(t, (_, i) => new native.Response(i === 1 ? body : null, { status: 503 }));
  const { render, errors } = app(t);
  const events = lastEvent(t, 'sigmx-fetch');
  const button = await render(`<button data-on:click="@get('/offline')"></button>`);
  await click(button);
  await click(button);
  assert.equal(calls.length, 2);
  assert.deepEqual(
    events.filter((e) => e.type === 'error').map((e) => e.status),
    [503, 503],
  );
  assert.deepEqual(errors, []);
});

test('304 finishes without retrying or reporting an error', async (t) => {
  const calls = mockFetch(t, () => new native.Response(null, { status: 304 }));
  const events = lastEvent(t, 'sigmx-fetch');
  const { render, errors } = app(t);
  const button = await render(
    `<button data-on:click="@get('/cached',{retry:{onStatusError:true, attempts:1,interval:1}})"></button>`,
  );
  button.click();
  await until(() => events.some((e) => e.type === 'finished'));
  assert.equal(calls.length, 1);
  assert.deepEqual(
    events.map((e) => e.type),
    ['started', 'finished'],
  );
  assert.equal(events[1].status, 304);
  assert.deepEqual(errors, []);
});

test('formnovalidate lets an incomplete draft submit with the button encoding', async (t) => {
  const { render, errors } = app(t);
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    bodies.push(init.body);
    return new native.Response(null, { status: 204 });
  });
  const form = await render(
    `<form data-on:submit="@post('/draft',{contentType:'form'})"><input required name="title"><button formnovalidate formenctype="multipart/form-data">Draft</button></form>`,
  );
  form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: form.lastChild }));
  await tick();
  assert.deepEqual(errors, []);
  assert.ok(bodies[0] instanceof FormData);
  assert.equal(bodies[0].get('title'), '');
});

test('a throwing event handler releases the live response and skips later blocks without retrying', async (t) => {
  const chunk = event('sigmx-broken', ['key value']) + event('sigmx-patch-signals', ['signals {"late":true}']);
  let cancelled = 0;
  const body = new native.ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(chunk));
    },
    cancel() {
      cancelled++;
    },
  });
  const calls = mockFetch(t, () => new native.Response(body, { headers: { 'content-type': 'text/event-stream' } }));
  const events = lastEvent(t, 'sigmx-fetch');
  const { sigmx, render, $, errors } = app(t);
  sigmx.use(
    handler({
      name: 'broken',
      handle() {
        throw new Error('handler failed');
      },
    }),
  );
  const el = await render(`<button data-indicator:busy data-on:click="@get('/broken')"></button>`);
  await click(el);
  await until(() => cancelled === 1);
  assert.equal(body.locked, false);
  assert.equal($.late, undefined);
  assert.equal($.busy, false);
  assert.equal(calls.length, 1);
  assert.equal(errors.length, 1);
  assert.deepEqual(
    events.map((e) => e.type),
    ['started', 'error', 'finished'],
  );
  assert.equal(events[1].message, 'handler failed');
});

test('repeated SSE body failures consume the retry budget and back off even after successful headers', async (t) => {
  const calls = mockFetch(t, (_, n) => {
    // A final successful sentinel keeps a broken retry loop finite.
    if (n > 4) return jsonResponse({ unexpected: true });
    const body = new native.ReadableStream({
      start(c) {
        c.error(new Error('connection lost'));
      },
    });
    return new native.Response(body, { headers: { 'content-type': 'text/event-stream' } });
  });
  const events = lastEvent(t, 'sigmx-fetch');
  const { render, errors, $ } = app(t);
  const el = await render(
    `<button data-indicator:busy data-on:click="@get('/broken-stream',{retry:{attempts:3,interval:11,factor:2,max:30}})"></button>`,
  );
  const schedule = t.mock.method(globalThis, 'setTimeout');
  el.click();
  await until(() => events.some((e) => e.type === 'finished'));
  assert.equal(calls.length, 4);
  assert.deepEqual(
    schedule.mock.calls.map((c) => c.arguments[1]).filter((ms) => ms >= 11),
    [11, 22, 30],
  );
  assert.equal($.unexpected, undefined);
  assert.equal($.busy, false);
  assert.deepEqual(
    events.map((e) => e.type),
    ['started', 'error', 'finished'],
  );
  assert.equal(events[1].message, '9');
  assert.match(errors[0].message, /: 10$/);
});

test('urlencoded form requests preserve file names, CRLF and repeated fields in order', async (t) => {
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { render } = app(t);
  const form = await render(
    `<form data-on:submit="@post('/save', {contentType:'form'})"><textarea name="note"></textarea><input type="file" name="tag"><input name="tag" value="last"></form>`,
  );
  const files = new DataTransfer();
  files.items.add(new File(['private'], '東京 + notes.txt'));
  form.querySelector('input').files = files.files;
  form.querySelector('textarea').value = 'one\ntwo\r\nthree';
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await until(() => calls.length);
  assert.deepEqual(
    [...new URLSearchParams(await calls[0].text())],
    [
      ['note', 'one\r\ntwo\r\nthree'],
      ['tag', '東京 + notes.txt'],
      ['tag', 'last'],
    ],
  );
});

test('a submit button from another form cannot override the selected form', async (t) => {
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { render, errors } = app(t);
  const root = await render(`<main><form id="profile"><input name="title" required></form>
    <form data-on:submit="@post('/save',{contentType:'form',selector:'#profile'})">
      <button formnovalidate formenctype="multipart/form-data">Save</button>
    </form></main>`);
  const button = root.querySelector('button');
  const submit = () => button.form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, submitter: button }));
  submit();
  root.querySelector('input').value = '東京';
  submit();
  await tick();
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
  );
  assert.equal(calls.length, 1);
  assert.equal(await calls[0].text(), new URLSearchParams({ title: '東京' }).toString());
});
