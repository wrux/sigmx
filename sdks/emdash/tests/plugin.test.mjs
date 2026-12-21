import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pluginResponse } from 'emdash/plugin';
import {
  CSRF_HEADERS,
  patchElements,
  patchSignals,
  pluginError,
  pluginEvents,
  pluginHtml,
  pluginRouteUrl,
  pluginSignals,
  readRouteSignals,
  SignalsError,
  sigmxRoute,
} from '../dist/plugin.js';
import { readSignals, sse } from '../dist/server.js';

const text = (res) => res.body.value;
const header = (res, name) => res.headers.find(([k]) => k === name)?.[1];

test('pluginRouteUrl and the CSRF header', () => {
  assert.equal(pluginRouteUrl('guestbook', 'sign'), '/_emdash/api/plugins/guestbook/sign');
  assert.equal(pluginRouteUrl('guestbook', '/a/b'), '/_emdash/api/plugins/guestbook/a/b');
  assert.deepEqual(CSRF_HEADERS, { 'X-EmDash-Request': '1' });
});

test('responses are EmDash raw responses holding one buffered event stream', () => {
  const res = pluginEvents(patchSignals({ a: 1 }), patchElements('<p id="x">hi</p>'));
  assert.equal(res.__emdashPluginResponse, true, 'built by pluginResponse()');
  assert.equal(res.status, 200);
  assert.equal(header(res, 'content-type'), 'text/event-stream; charset=utf-8');
  assert.equal(res.body.kind, 'text');
  assert.equal(
    text(res),
    'event: sigmx-patch-signals\ndata: signals {"a":1}\n\nevent: sigmx-patch-elements\ndata: elements <p id="x">hi</p>\n\n',
  );
});

test('pluginHtml carries selector and mode inside the event, since EmDash drops sigmx-* headers', () => {
  const res = pluginHtml('<li>x</li>', { selector: '#list', mode: 'append' });
  assert.equal(header(res, 'sigmx-selector'), undefined);
  assert.equal(
    text(res),
    'event: sigmx-patch-elements\ndata: selector #list\ndata: mode append\ndata: elements <li>x</li>\n\n',
  );
});

test('pluginSignals avoids the JSON envelope; pluginError sets a status', () => {
  assert.equal(text(pluginSignals({ q: 'a' })), 'event: sigmx-patch-signals\ndata: signals {"q":"a"}\n\n');
  const err = pluginError(422, 'bad', [{ message: 'nope' }]);
  assert.equal(err.status, 422);
  assert.equal(header(err, 'content-type'), 'application/json');
  assert.deepEqual(JSON.parse(text(err)), { error: 'bad', issues: [{ message: 'nope' }] });
});

test('readRouteSignals reads every input shape EmDash hands a route', async () => {
  // Undeclared GET or body: 'none': the query record.
  assert.deepEqual(await readRouteSignals({ sigmx: '{"q":"tide","n":2}' }), { q: 'tide', n: 2 });
  assert.deepEqual(await readRouteSignals({ q: 'plain', tag: ['a', 'b'] }), { q: 'plain', tag: ['a', 'b'] });
  // Undeclared POST or body: 'json': the parsed body. An empty POST body arrives as undefined.
  assert.deepEqual(await readRouteSignals({ name: 'Ada' }), { name: 'Ada' });
  assert.deepEqual(await readRouteSignals(undefined), {});
  // body: 'text'.
  assert.deepEqual(await readRouteSignals('{"a":1}'), { a: 1 });
  // body: 'form-data'.
  const file = { name: 'f', kind: 'file', filename: 'a.txt', contentType: 'text/plain', bytes: new Uint8Array() };
  const form = await readRouteSignals({
    entries: [
      { name: 'tag', kind: 'text', value: 'a' },
      { name: 'tag', kind: 'text', value: 'b' },
      { name: 'title', kind: 'text', value: 'Hi' },
      file,
    ],
  });
  assert.deepEqual(form, { tag: ['a', 'b'], title: 'Hi', f: file });
});

test('readRouteSignals rejects bad payloads with 400 and invalid ones with 422', async () => {
  await assert.rejects(readRouteSignals({ sigmx: '{nope' }), (e) => e instanceof SignalsError && e.status === 400);
  await assert.rejects(readRouteSignals([1, 2]), (e) => e instanceof SignalsError && e.status === 400);
  const schema = {
    '~standard': {
      validate: (v) =>
        typeof v.q === 'string' ? { value: { q: v.q.toUpperCase() } } : { issues: [{ message: 'q', path: ['q'] }] },
    },
  };
  assert.deepEqual(await readRouteSignals({ q: 'a' }, schema), { q: 'A' });
  await assert.rejects(readRouteSignals({}, schema), (e) => e instanceof SignalsError && e.status === 422);
});

test('sigmxRoute declares a raw route and keeps the other route options', () => {
  const route = sigmxRoute({ public: true, methods: ['GET'], cacheControl: 'public, max-age=60', handler: () => {} });
  assert.equal(route.response, 'raw');
  assert.equal(route.public, true);
  assert.deepEqual(route.methods, ['GET']);
  assert.equal(route.cacheControl, 'public, max-age=60');
  assert.equal('schema' in route, false);
});

test('sigmxRoute runs with the native signature (one context)', async () => {
  const seen = [];
  const route = sigmxRoute({
    handler: ({ signals, ctx, isRequest }) => {
      seen.push({ signals, store: ctx.storage, isRequest });
      return [patchElements('<b id="a">1</b>'), patchSignals({ done: true })];
    },
  });
  const res = await route.handler({
    input: { sigmx: '{"q":"x"}' },
    request: new Request('http://site/x', { headers: { 'sigmx-request': 'true' } }),
    storage: 'native-storage',
  });
  assert.deepEqual(seen, [{ signals: { q: 'x' }, store: 'native-storage', isRequest: true }]);
  assert.match(text(res), /sigmx-patch-elements[\s\S]*sigmx-patch-signals/);
});

test('sigmxRoute runs with the sandboxed signature (route context, then plugin context)', async () => {
  let got;
  const route = sigmxRoute({
    handler: (args) => {
      got = args;
      return patchSignals({ ok: true });
    },
  });
  const routeCtx = { input: { name: 'Ada' }, request: { url: 'http://site/x', method: 'POST', headers: {} } };
  const res = await route.handler(routeCtx, { storage: 'sandbox-storage' });
  assert.deepEqual(got.signals, { name: 'Ada' });
  assert.equal(got.ctx.storage, 'sandbox-storage');
  assert.equal(got.route, routeCtx);
  assert.equal(got.isRequest, false);
  assert.equal(text(res), 'event: sigmx-patch-signals\ndata: signals {"ok":true}\n\n');
});

test('sigmxRoute: validation errors become a status, raw responses pass through, nothing is an empty stream', async () => {
  const schema = { '~standard': { validate: () => ({ issues: [{ message: 'no' }] }) } };
  const invalid = await sigmxRoute({ schema, handler: () => assert.fail('not called') }).handler({ input: {} });
  assert.equal(invalid.status, 422);
  const unreadable = await sigmxRoute({ handler: () => assert.fail('not called') }).handler({ input: { sigmx: '{' } });
  assert.equal(unreadable.status, 400);
  const own = pluginResponse({ status: 204 });
  assert.equal(await sigmxRoute({ handler: () => own }).handler({ input: {} }), own);
  const empty = await sigmxRoute({ handler: () => undefined }).handler({ input: {} });
  assert.equal(empty.status, 200);
  assert.equal(text(empty), '');
  await assert.rejects(
    sigmxRoute({
      handler: () => {
        throw new Error('boom');
      },
    }).handler({ input: {} }),
    /boom/,
  );
});

test('sigmxRoute lets unexpected schema failures reach the caller', async () => {
  const failure = new Error('schema implementation failed');
  const route = sigmxRoute({
    schema: {
      '~standard': {
        validate: () => {
          throw failure;
        },
      },
    },
    handler: () => assert.fail('handler must not run'),
  });
  await assert.rejects(route.handler({ input: {} }), (error) => error === failure);
});

test('the server entry is sigmx/server for Astro endpoints', async () => {
  const res = sse(patchSignals({ a: 1 }));
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  assert.deepEqual(await readSignals(new Request(`http://x/?sigmx=${encodeURIComponent('{"q":"a"}')}`)), { q: 'a' });
});

test('native requests with missing markers and empty string bodies are ordinary empty requests', async () => {
  const route = sigmxRoute({
    handler: ({ signals, isRequest }) => {
      assert.equal(isRequest, false);
      assert.deepEqual(signals, {});
    },
  });
  await route.handler({ input: '', request: new Request('http://site/x') });
});

test('route parse errors never reflect the input', async () => {
  const res = await sigmxRoute({ handler: () => assert.fail() }).handler({ input: 'private-value' });
  assert.doesNotMatch(JSON.stringify(res), /private-value/);
});
