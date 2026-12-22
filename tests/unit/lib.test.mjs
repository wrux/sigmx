import assert from 'node:assert/strict';
import { test } from 'node:test';
import { camel, kebab, pascal, recase, snake } from '../../dist/lib/casing.js';
import { expand, isPlain, toPredicate } from '../../dist/lib/objects.js';
import { debounce, delay, throttle, toMs, withTiming } from '../../dist/lib/schedule.js';
import { parseFields, readEvents } from '../../dist/lib/sse.js';

test('casing helpers', () => {
  assert.equal(camel('user-first_name'), 'userFirstName');
  assert.equal(kebab('userFirstName'), 'user-first-name');
  assert.equal(snake('UserFirstName'), 'user_first_name');
  assert.equal(pascal('user-first-name'), 'UserFirstName');
  assert.equal(recase('user.first-name', 'camel'), 'user.firstName');
  assert.equal(recase('a.b-c', 'kebab'), 'a.b-c');
});

test('object helpers: isPlain, expand and filters', () => {
  assert.equal(isPlain({}), true);
  assert.equal(isPlain(Object.create(null)), true);
  assert.equal(isPlain([]), false);
  assert.equal(isPlain(new Date()), false);
  assert.deepEqual(expand({ a: { keep: 1 } }, 'a.b.c', 2), { a: { keep: 1, b: { c: 2 } } });
  assert.deepEqual(expand({ a: 'scalar' }, 'a.b', 1), { a: { b: 1 } });
  const inc = toPredicate({ include: /^user\./ });
  assert.equal(inc('user.name'), true);
  assert.equal(inc('other'), false);
  const exc = toPredicate({ exclude: /^_/ });
  assert.equal(exc('_private'), false);
  assert.equal(exc('public'), true);
  assert.equal(toPredicate()('anything'), true);
  const match = toPredicate((p) => p === 'x');
  assert.equal(match('x'), true);
  assert.equal(match('other'), false);
});

test('toMs parses durations and falls back', () => {
  assert.equal(toMs(['300ms']), 300);
  assert.equal(toMs(['2s']), 2000);
  assert.equal(toMs(['150']), 150);
  assert.equal(toMs(['leading', '1.5s']), 1500);
  assert.equal(toMs(['1', '25s']), 1250);
  assert.equal(toMs(['noleading', '0', '25s', 'trailing']), 250);
  for (const invalid of ['leading', '-3ms', 'ms2', '5sec', '2.3.4s', '']) {
    assert.equal(toMs([invalid], 250), 250);
  }
  assert.equal(toMs(undefined, 7), 7);
});

for (const kind of ['debounce', 'throttle']) {
  for (const viaMods of [false, true]) {
    test(`${kind} ${viaMods ? 'modifier' : 'helper'} uses the correct trailing deadline`, (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const calls = [];
      const record = (...args) => calls.push(args);
      const restart = kind === 'debounce';
      const flags = restart ? [] : ['noleading', 'trailing'];
      const run = viaMods
        ? withTiming(record, new Map([[kind, ['20ms', ...flags]]]))
        : restart
          ? debounce(record, 20)
          : throttle(record, 20, false, true);
      run('first');
      t.mock.timers.tick(10);
      run('last', 2);
      t.mock.timers.tick(9);
      assert.deepEqual(calls, []);
      t.mock.timers.tick(1);
      if (restart) {
        assert.deepEqual(calls, []);
        t.mock.timers.tick(10);
      }
      assert.deepEqual(calls, [['last', 2]]);
      t.mock.timers.tick(20);
      assert.equal(calls.length, 1);
    });
  }
}

test('leading and trailing throttle only repeats when a second call arrives', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const run = throttle((v) => calls.push(v), 20, true, true);
  run(1);
  t.mock.timers.tick(20);
  assert.deepEqual(calls, [1]);
  run(2);
  run(3);
  assert.deepEqual(calls, [1, 2]);
  t.mock.timers.tick(20);
  assert.deepEqual(calls, [1, 2, 3]);
});

test('default throttle and leading-only debounce suppress trailing calls', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const make of [
    (fn) => throttle(fn, 20),
    (fn) => debounce(fn, 20, true, false),
    (fn) => withTiming(fn, new Map([['debounce', ['20ms', 'leading', 'notrailing']]])),
  ]) {
    const calls = [];
    const run = make((x) => calls.push(x));
    run(1);
    run(2);
    assert.deepEqual(calls, [1]);
    t.mock.timers.tick(20);
    run(3);
    assert.deepEqual(calls, [1, 3]);
    t.mock.timers.tick(20);
    assert.deepEqual(calls, [1, 3]);
  }
});

test('delay forwards arguments once and only at its deadline', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  delay((...args) => calls.push(args), 5)('d', 2);
  t.mock.timers.tick(4);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(calls, [['d', 2]]);
});

test('aborting a pending event read propagates the reason to the source', async () => {
  const controller = new AbortController();
  const cancelled = [];
  const body = new ReadableStream({
    cancel: (reason) => {
      cancelled.push(reason);
    },
  });
  const reading = readEvents(body, assert.fail, {}, controller.signal);
  const reason = new Error('unmounted');
  controller.abort(reason);
  await assert.rejects(reading, (error) => error === reason);
  assert.deepEqual(cancelled, [reason]);
});

test('readEvents parses chunked event streams with ids, retry and comments', async () => {
  const chunks = [
    'event: a\nid: 1\ndata: x 1\ndata: y',
    ' 2\n\n: comment\nretry: 250\r\nevent: b\r\ndata: z\r\n\r\ndata: tail',
  ];
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(encoder.encode(ch));
      c.close();
    },
  });
  const events = [];
  await readEvents(body, (e) => events.push(e));
  assert.deepEqual(events, [
    { event: 'a', data: 'x 1\ny 2', id: '1', retry: undefined },
    { event: 'b', data: 'z', id: '1', retry: 250 },
    { event: 'message', data: 'tail', id: '1', retry: 250 },
  ]);
});

test('parseFields splits key and value and joins repeated keys', () => {
  assert.deepEqual(parseFields('selector #x\nelements <p>\nelements </p>\nflag'), {
    selector: '#x',
    elements: '<p>\n</p>',
    flag: '',
  });
});

for (const [name, newline] of [
  ['LF', '\n'],
  ['CRLF', '\r\n'],
  ['CR', '\r'],
]) {
  test(`streamed patches with ${name} boundaries decode correctly one byte at a time`, async () => {
    const text = [
      ': heartbeat',
      'id: 17',
      'event: sigmx-patch-elements',
      'data: selector #status',
      'data: mode inner',
      'data: elements <b>café 🚀</b>',
      '',
      'event: sigmx-patch-signals',
      'data: signals {"label":"更新"}',
      '',
      '',
    ].join(newline);
    const body = new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    const events = [];
    await readEvents(body, (e) => events.push([e.id, e.event, parseFields(e.data)]));
    assert.deepEqual(events, [
      ['17', 'sigmx-patch-elements', { selector: '#status', mode: 'inner', elements: '<b>café 🚀</b>' }],
      ['17', 'sigmx-patch-signals', { signals: '{"label":"更新"}' }],
    ]);
  });
}

test('emoji-only labels have no casing tokens and non-Latin words retain their marks', () => {
  assert.equal(camel('👩🏽‍💻'), '');
  assert.equal(kebab('ชื่อ ผู้ใช้'), 'ชื่อ-ผู้ใช้');
});

test('a trailing debounce callback can start another debounce window', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const seen = [];
  const run = debounce((v) => {
    seen.push(v);
    if (v === 1) run(2);
  }, 20);
  run(1);
  t.mock.timers.tick(20);
  t.mock.timers.tick(20);
  assert.deepEqual(seen, [1, 2]);
});

test('a leading throttle callback can cancel its own window during cleanup', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let cancel;
  const seen = [];
  const run = withTiming(
    (v) => {
      seen.push(v);
      cancel();
    },
    new Map([['throttle', ['100ms']]]),
    (fn) => {
      cancel = fn;
    },
  );
  run(1);
  run(2);
  assert.deepEqual(seen, [1, 2]);
});

test('abort during dispatch cannot deliver buffered events or advance the resume cursor', async () => {
  const controller = new AbortController();
  const body = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode('id: 1\ndata: one\n\nid: 2\ndata: two\n\nid: 3\nretry: 0\n\n'));
    },
  });
  const events = [];
  const state = {};
  const reason = new Error('replaced');
  await assert.rejects(
    readEvents(
      body,
      (e) => {
        events.push(e.data);
        controller.abort(reason);
      },
      state,
      controller.signal,
    ),
    (e) => e === reason,
  );
  assert.deepEqual(events, ['one']);
  assert.deepEqual(state, { id: '1' });
});
