import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../dist/kernel/compile.js';
import { precompiled } from '../../dist/kernel/precompiled.js';
import { signal } from '../../dist/kernel/reactive.js';
import { createStore } from '../../dist/kernel/state.js';
import { safeKey } from '../../dist/lib/objects.js';
import { readEvents } from '../../dist/lib/sse.js';
import {
  formatEvent,
  json,
  patchSignals,
  readSignals,
  removeSignals,
  SigmxStream,
  SignalsError,
  sse,
} from '../../dist/server.js';

for (const sep of ['\r', '\n', '\r\n']) {
  test(`event framing survives ${JSON.stringify(sep)} in metadata, keys and values`, async () => {
    const first = {
      id: `a${sep}b`,
      event: `x${sep}y`,
      lines: [`flag${sep}name`, `k${sep}v one${sep}${sep}two${sep}`],
    };
    const seen = [];
    await readEvents(sse(first, patchSignals('{"ok":1}', { onlyIfMissing: true })).body, (e) =>
      seen.push([e.id, e.event, e.data]),
    );
    assert.deepEqual(seen, [
      ['a b', 'x y', 'flag name\nk v one\nk v \nk v two\nk v '],
      ['a b', 'sigmx-patch-signals', 'onlyIfMissing true\nsignals {"ok":1}'],
    ]);
  });
}

test('invalid retry values are omitted even from untyped callers', () => {
  for (const retry of ['10\r20', -1, Infinity, 0.5]) {
    assert.equal(formatEvent({ event: 'x', lines: ['flag'], retry }), 'event: x\ndata: flag\n\n');
  }
});

test('query and form names are own data even when repeated or inherited', async () => {
  const params = new URLSearchParams();
  for (const key of ['constructor', 'toString', '__proto__']) {
    params.append(key, 'one');
    params.append(key, 'two');
  }
  for (const request of [
    new Request(`http://local/?${params}`),
    new Request('http://local/', { method: 'POST', body: params }),
  ]) {
    const fields = await readSignals(request);
    assert.equal(Object.getPrototypeOf(fields), Object.prototype);
    for (const key of params.keys()) {
      assert.ok(Object.hasOwn(fields, key));
      assert.deepEqual(fields[key], ['one', 'two']);
    }
  }
});

test('removal patches use the same reserved path rules as the store', () => {
  assert.deepEqual(
    removeSignals([
      '',
      '.x',
      'x.',
      'a..b',
      'user.prototype.key',
      'user.constructor',
      '__proto__',
      'user.name',
      'user.age',
    ]).lines,
    ['signals {"user":{"name":null,"age":null}}'],
  );
});

test('malformed input is rejected before validation without reflecting the request', async () => {
  const schema = { '~standard': { validate: () => assert.fail('unexpected validation') } };
  for (const request of [
    new Request('http://local/?sigmx=private-value', { method: 'DELETE' }),
    ...['private-value', 'null', 'false', '[]', '42', '"text"'].map(
      (body) =>
        new Request('http://local/', {
          method: 'POST',
          headers: { 'content-type': 'Application/JSON; charset=utf-8' },
          body,
        }),
    ),
  ]) {
    const error = await readSignals(request, schema).catch((e) => e);
    assert.ok(error instanceof SignalsError);
    const response = error.response();
    assert.equal(response.status, 400);
    assert.doesNotMatch(await response.text(), /private-value/);
  }
});

test('schema rejections expose only validation issues and never the raw input', async () => {
  const issues = [{ message: 'invalid input' }];
  const error = await readSignals(new Request('http://local/?key=private-value'), {
    '~standard': { validate: async () => ({ issues }) },
  }).catch((e) => e);
  const response = error.response();
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { error: 'invalid signals: invalid input', issues });
  assert.equal(json({}).headers.get('sigmx-only-if-missing'), null);
});

test('a disconnected stream stops accepting writes and preserves response headers', async () => {
  for (const headers of [
    new Headers({ 'x-content-type-options': 'nosniff' }),
    [['x-content-type-options', 'nosniff']],
  ]) {
    const stream = new SigmxStream({ headers });
    assert.equal(stream.response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(stream.closed, false);
    stream
      .patchElements('<p/>')
      .removeElements('#old')
      .removeSignals(['old'])
      .executeScript('void 0', { attributes: { title: '"quoted"' } });
    await stream.response.body.cancel();
    assert.equal(stream.closed, true);
    assert.equal(stream.patchSignals({ late: true }), stream);
    stream.close();
    stream.error(new Error('late'));
  }
});

test('a strict expression table accepts only explicitly compiled entries', () => {
  const misses = [];
  const lookup = precompiled({ ok: () => 1 }, undefined, (src) => misses.push(src));
  for (const key of ['unknown', 'constructor', 'toString', '__proto__'])
    assert.throws(() => lookup(key, []), /Error: 6$/);
  assert.deepEqual(misses, ['unknown', 'constructor', 'toString', '__proto__']);
  assert.equal(lookup(' ok ', [])({}, {}), 1);
});

test('store proxies isolate namespaces and ignore symbols and reserved paths', () => {
  const store = createStore();
  const root = store.$;
  root.user = { name: 'Ada' };
  const user = root.user;
  for (const key of ['__proto__', 'constructor', 'prototype', Symbol('local')]) {
    user[key] = 1;
    assert.equal(key in user, false);
    assert.equal(Object.getOwnPropertyDescriptor(user, key), undefined);
    delete user[key];
  }
  assert.equal('name' in user, true);
  assert.deepEqual({ ...user }, { name: 'Ada' });
  delete root.user;
  assert.deepEqual(Object.keys(user), []);
  assert.deepEqual(store.snapshot(), {});
});

test('compiler caches cannot share results across policies and evict old entries', () => {
  const allow = (_, body) => () => body;
  const deny = () => {
    throw new Error('denied');
  };
  const first = compile(allow, '1', []);
  assert.throws(() => compile(deny, '1', []), /denied/);
  assert.equal(compile(allow, '1', []), first);
  for (let n = 2; n <= 2001; n++) compile(allow, String(n), []);
  assert.notEqual(compile(allow, '1', []), first);
});

test('reserved segments cannot create hidden leaves through dotted paths', () => {
  const store = createStore();
  for (const path of ['profile.__proto__.name', 'constructor.x', 'profile.prototype']) {
    store.set(path, 1);
    store.define(path, signal(1));
    store.merge({ [path]: 2 });
    store.merge({ value: 3 }, { at: path });
    assert.equal(store.has(path), false);
  }
  assert.deepEqual(store.paths(), []);
  store.set('profile.constructor', { name: 'ignored' });
  store.merge({ 'settings.prototype.value': 1 });
  assert.equal(store.has('profile'), false);
  assert.equal(store.has('settings'), false);
  store.set('user', { toString: 'original' });
  store.set('user', { constructorId: 1 });
  assert.deepEqual(store.snapshot(), { user: { constructorId: 1 } });
});

test('request marker needs an exact value and script options preserve explicit metadata', async () => {
  const { isSigmxRequest, executeScript } = await import('../../dist/server.js');
  for (const v of ['true', 'false', '1', 'TRUE', '']) {
    assert.equal(isSigmxRequest(new Request('http://local/', { headers: { 'Sigmx-Request': v } })), v === 'true');
  }
  assert.equal(
    formatEvent(executeScript('void 0', { autoRemove: false, retry: 0 })),
    'retry: 0\nevent: sigmx-patch-elements\ndata: selector body\ndata: mode append\ndata: elements <script>void 0</script>\n\n',
  );
});

test('fallback compilers are called explicitly for missing expressions', () => {
  const fallback = (src, params) => () => [src, params];
  assert.deepEqual(precompiled({}, fallback)('unknown', ['el'])(), ['unknown', ['el']]);
});

test('stream headers keep separate cookies and an explicit cache policy', () => {
  const stream = new SigmxStream({
    headers: [
      ['Set-Cookie', 'first=a; HttpOnly'],
      ['Set-Cookie', 'second=b; HttpOnly'],
      ['Cache-Control', 'no-store'],
    ],
  });
  stream.close();
  const { headers } = stream.response;
  assert.deepEqual(headers.getSetCookie(), ['first=a; HttpOnly', 'second=b; HttpOnly']);
  assert.equal(headers.get('content-type'), 'text/event-stream');
  assert.equal(headers.get('cache-control'), 'no-store');
});

test('dotted path validation agrees with checking each name independently', () => {
  const invalid = new Set(['', 'constructor', 'prototype', '__proto__']);
  const names = [
    ...invalid,
    'constructorId',
    'Prototype',
    'toString',
    'a',
    'ชื่อ',
    '日本語',
    '👍🏾',
    ' ',
    '\n',
    'x\0y',
    '\ud800',
  ];
  const check = (parts) => {
    const path = parts.join('.');
    assert.equal(
      safeKey(path),
      parts.every((name) => !invalid.has(name)),
      path,
    );
    if (parts.length < 4) for (const name of names) check([...parts, name]);
  };
  for (const name of names) check([name]);
});

test('empty signal names cannot replace the root or create unreachable paths', () => {
  for (const key of ['', '.name', 'user.', 'user..name']) {
    const store = createStore();
    store.set('user', 1);
    const patches = [];
    store.onPatch((patch) => patches.push(patch));
    store.merge({ [key]: 2 });
    assert.deepEqual(store.snapshot(), { user: 1 }, key);
    store.merge({ [key]: null });
    store.set(key, 3);
    store.define(key, signal(4));
    store.$[key] = 5;
    delete store.$[key];
    if (key) store.merge({ value: 6 }, { at: key });
    assert.equal(store.$[key], undefined);
    assert.deepEqual(Object.keys(store.$), ['user']);
    assert.deepEqual(store.paths(), ['user']);
    assert.deepEqual(patches, []);
    store.merge({ user: { '': 7 }, '名前.ชื่อ': 8 }, { at: '' });
    assert.deepEqual(store.snapshot(), { user: 1, 名前: { ชื่อ: 8 } });
    store.remove('');
    assert.deepEqual(store.snapshot(), {});
  }
});
