import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, lastEvent, tick } from '../helpers.mjs';

const fakeSocket = (t) => {
  const sockets = [];
  const original = globalThis.WebSocket;
  t.after(() => (globalThis.WebSocket = original));
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor(url, protocols) {
      super();
      this.url = String(url);
      this.protocols = protocols;
      this.sent = [];
      this.closed = false;
      sockets.push(this);
    }
    send(d) {
      this.sent.push(d);
    }
    close() {
      this.closes = (this.closes ?? 0) + 1;
      this.readyState = 2;
      this.closed = true;
    }
    receive(text) {
      this.onmessage({ data: text });
    }
  };
  return sockets;
};

test('@ws opens a socket, routes incoming blocks as server events, sends JSON and closes on unmount', async (t) => {
  const sockets = fakeSocket(t);
  const seen = lastEvent(t, 'sigmx-server-event');
  const { $, render } = app(t);
  const el = await render(
    "<div data-init=\"$sock = @ws('/live', { protocols: ['v1'] })\"><button data-on:click=\"$sock.send({ hi: 1 }); $sock.send('raw')\"></button></div>",
  );
  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].url, 'ws://localhost/live');
  assert.deepEqual(sockets[0].protocols, ['v1']);
  sockets[0].receive(
    'event: sigmx-patch-signals\ndata: signals {"a": 1}\n\nevent: sigmx-custom\ndata: k one\ndata: k two',
  );
  assert.equal($.a, 1);
  assert.deepEqual(
    seen.map((e) => [e.event, e.data]),
    [
      ['sigmx-patch-signals', { signals: '{"a": 1}' }],
      ['sigmx-custom', { k: 'one\ntwo' }],
    ],
  );
  el.querySelector('button').click();
  assert.deepEqual(sockets[0].sent, ['{"hi":1}', 'raw']);
  el.remove();
  await tick();
  assert.equal(sockets[0].closed, true);
});

const patch = (n) => `event: sigmx-patch-signals\ndata: signals {"value":${n}}`;
const live = `<div data-init="$sock = @ws('/live')"></div>`;

test('an unmounted socket cannot deliver a queued patch to a remounted owner', async (t) => {
  const sockets = fakeSocket(t);
  const seen = lastEvent(t, 'sigmx-server-event');
  const { $, render } = app(t);
  await render(live);
  const deliver = sockets[0].onmessage;
  await render(live);
  sockets[1].receive(patch(2));
  deliver({ data: patch(1) });
  assert.equal($.value, 2);
  assert.equal(seen.length, 1);
});

test('closing from a server-event listener suppresses both the current and subsequent blocks', async (t) => {
  const sockets = fakeSocket(t);
  const seen = lastEvent(t, 'sigmx-server-event');
  const { $, render } = app(t);
  await render(live);
  const close = () => $.sock.close();
  document.addEventListener('sigmx-server-event', close, { once: true });
  t.after(() => document.removeEventListener('sigmx-server-event', close));
  sockets[0].receive(`${patch(1)}\n\n${patch(2)}`);
  assert.equal($.value, undefined);
  assert.equal(seen.length, 1);
});

test('remote close releases the message handler and unregisters cleanup', async (t) => {
  const sockets = fakeSocket(t);
  const { render, sigmx } = app(t);
  await render(live);
  const [socket] = sockets;
  socket.readyState = 3;
  socket.dispatchEvent(new Event('close'));
  assert.equal(socket.onmessage, null);
  sigmx.destroy();
  assert.equal(socket.closes, undefined);
});
