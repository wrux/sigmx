import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getRequestContext, runWithContext } from 'emdash/request-context';
import { sigmxLive } from '../dist/index.js';
import {
  changeFromHook,
  createPlugin,
  emitContentChange,
  LIVE_PLUGIN_ID,
  liveContent,
  matchesChange,
  onContentChange,
} from '../dist/live.js';
import { patchSignals } from '../dist/server.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Read a live response's body as text until `until` matches or the time runs out. */
const reader = (res) => {
  const r = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  return {
    async until(re, ms = 1000) {
      const timer = setTimeout(() => r.cancel().catch(() => {}), ms);
      try {
        while (!re.test(text)) {
          const next = await r.read();
          if (next.done) break;
          text += next.value;
        }
        return text;
      } finally {
        clearTimeout(timer);
      }
    },
    cancel: () => r.cancel(),
  };
};

test('sigmxLive() describes the native plugin whose runtime is @sigmx/emdash/live', () => {
  assert.deepEqual(sigmxLive(), {
    id: LIVE_PLUGIN_ID,
    version: '0.3.0',
    format: 'native',
    entrypoint: '@sigmx/emdash/live',
    options: {},
  });
});

test('createPlugin hooks every content lifecycle event and announces it on the bus', async () => {
  const plugin = createPlugin();
  assert.equal(plugin.id, LIVE_PLUGIN_ID);
  const hooks = Object.keys(plugin.hooks);
  for (const h of [
    'content:afterSave',
    'content:afterPublish',
    'content:afterUnpublish',
    'content:afterDelete',
    'content:afterRestore',
    'content:afterSchedule',
    'content:afterUnschedule',
  ])
    assert.ok(hooks.includes(h), h);
  const seen = [];
  const stop = onContentChange((c) => seen.push(c));
  const run = (name, event) => {
    const h = plugin.hooks[name];
    return (typeof h === 'function' ? h : h.handler)(event, {});
  };
  await run('content:afterPublish', { collection: 'posts', content: { id: '01A', slug: 'night-trains' } });
  await run('content:afterDelete', { collection: 'posts', id: '01B', permanent: false });
  await run('content:afterUnpublish', { collection: 'posts', content: { id: '01C' } });
  await run('content:afterRestore', { collection: 'posts', content: { id: '01D' } });
  await run('content:afterSchedule', { collection: 'posts', content: { id: '01E' } });
  await run('content:afterUnschedule', { collection: 'posts', content: { id: '01F' } });
  await run('content:afterSave', { collection: 'posts', content: {} }); // no id: nothing to announce
  stop();
  assert.deepEqual(
    seen.map(({ at, ...c }) => c),
    [
      { kind: 'publish', collection: 'posts', id: '01A', slug: 'night-trains' },
      { kind: 'delete', collection: 'posts', id: '01B', slug: null },
      { kind: 'unpublish', collection: 'posts', id: '01C', slug: null },
      { kind: 'restore', collection: 'posts', id: '01D', slug: null },
      { kind: 'schedule', collection: 'posts', id: '01E', slug: null },
      { kind: 'unschedule', collection: 'posts', id: '01F', slug: null },
    ],
  );
});

test('changeFromHook and matchesChange', () => {
  const c = changeFromHook('save', { collection: 'posts', content: { id: 7, slug: 'a' } });
  assert.equal(c.id, '7');
  assert.equal(changeFromHook('save', { content: { id: 1 } }), undefined, 'no collection');
  assert.ok(matchesChange({}, c));
  assert.ok(matchesChange({ collection: ['pages', 'posts'], slug: 'a' }, c));
  assert.ok(!matchesChange({ collection: 'pages' }, c));
  assert.ok(!matchesChange({ kind: 'publish' }, c));
  assert.ok(!matchesChange({ id: '8' }, c));
  assert.ok(matchesChange((x) => x.id === '7', c));
});

test('a failing change listener is reported without preventing other listeners', () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args);
  const seen = [];
  const stopFailing = onContentChange(() => {
    throw new Error('listener failed');
  });
  const stopWorking = onContentChange((change) => seen.push(change.id));
  try {
    emitContentChange({ kind: 'save', collection: 'posts', id: 'listener-test' });
  } finally {
    stopFailing();
    stopWorking();
    console.error = original;
  }
  assert.deepEqual(seen, ['listener-test']);
  assert.match(errors[0][0], /listener failed/);
});

test('liveContent streams a render for matching changes, batched, and ignores the rest', async () => {
  const calls = [];
  const res = liveContent({
    request: new Request('http://site/live'),
    filter: { collection: 'posts' },
    debounce: 20,
    render: ({ changes, stream }) => {
      calls.push(changes.map((c) => c.kind));
      stream.patchSignals({ n: calls.length });
    },
  });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const body = reader(res);
  assert.match(await body.until(/: open/), /^: open\n\n/);
  emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
  emitContentChange({ kind: 'publish', collection: 'posts', id: '1' });
  emitContentChange({ kind: 'save', collection: 'pages', id: '2' });
  const text = await body.until(/signals \{"n":1\}/);
  assert.match(text, /event: sigmx-patch-signals\ndata: signals \{"n":1\}/);
  assert.deepEqual(calls, [['save', 'publish']], 'one render for both hooks of one edit; pages filtered out');
  await body.cancel();
});

test('a live stream exposes its open state to render callbacks', async () => {
  let duringRender;
  let stream;
  const res = liveContent({
    request: new Request('http://site/live'),
    initial: true,
    render: (args) => {
      stream = args.stream;
      duringRender = stream.closed;
      stream.send(patchSignals({ sent: true }));
      stream.patchElements('<b id="added">added</b>');
      stream.removeElements('#removed');
      stream.patchSignals({ patched: true });
      stream.removeSignals(['old']);
      stream.executeScript('window.sigmxLiveTest = true');
    },
  });
  const body = reader(res);
  const text = await body.until(/window\.sigmxLiveTest/);
  await wait(0);
  assert.equal(duringRender, false);
  assert.match(text, /sigmx-patch-signals/);
  assert.match(text, /sigmx-patch-elements/);
  assert.match(text, /selector #removed[\s\S]*mode remove/);
  assert.match(text, /signals \{"old":null\}/);
  assert.match(text, /window\.sigmxLiveTest/);
  await body.cancel();
  assert.equal(stream.closed, true);
});

test('liveContent renders in a fresh request context, never the editor request that emitted the change', async () => {
  const contexts = [];
  const streamCtx = { editMode: false, locale: 'en', db: 'stream-db', siteSettings: { title: 'old' } };
  const res = runWithContext(streamCtx, () =>
    liveContent({
      request: new Request('http://site/live'),
      debounce: 5,
      initial: true,
      render: () => {
        contexts.push(getRequestContext());
      },
    }),
  );
  const body = reader(res);
  await body.until(/: open/);
  const editor = { editMode: true, preview: { id: 'draft' }, locale: 'en', db: 'editor-db' };
  runWithContext(editor, () => emitContentChange({ kind: 'save', collection: 'posts', id: '1' }));
  await wait(60);
  assert.equal(contexts.length, 2, 'the initial render and one for the change');
  for (const ctx of contexts) {
    assert.notEqual(ctx, streamCtx, 'a new object each time, so EmDash’s per-request cache is empty');
    assert.notEqual(ctx, editor);
    assert.equal(ctx.db, 'stream-db');
    assert.equal(ctx.editMode, false);
    assert.equal(ctx.preview, undefined);
    assert.equal(ctx.siteSettings, undefined);
  }
  assert.notEqual(contexts[0], contexts[1]);
  await body.cancel();
});

test('liveContent stops listening when the client goes away', async () => {
  const ac = new AbortController();
  let renders = 0;
  const res = liveContent({
    request: new Request('http://site/live', { signal: ac.signal }),
    debounce: 5,
    render: () => {
      renders++;
    },
  });
  const body = reader(res);
  await body.until(/: open/);
  ac.abort();
  emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
  await wait(30);
  assert.equal(renders, 0);
  // Cancelling the body (the other way a runtime reports a disconnect) closes it too.
  let after = 0;
  const res2 = liveContent({ request: new Request('http://site/live'), debounce: 5, render: () => void after++ });
  const body2 = reader(res2);
  await body2.until(/: open/);
  await body2.cancel();
  emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
  await wait(30);
  assert.equal(after, 0);
});

test('liveContent sends keep-alive comments and survives a render that throws', async () => {
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    let n = 0;
    const res = liveContent({
      request: new Request('http://site/live'),
      heartbeat: 20,
      debounce: 5,
      render: ({ stream }) => {
        if (++n === 1) throw new Error('boom');
        stream.patchSignals({ ok: n });
      },
    });
    const body = reader(res);
    assert.match(await body.until(/keep-alive/), /: keep-alive\n\n/);
    emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
    await wait(30);
    emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
    assert.match(await body.until(/"ok":2/), /signals \{"ok":2\}/);
    assert.ok(errors.some((e) => /render failed/.test(e) && /boom/.test(e)));
    await body.cancel();
  } finally {
    console.error = original;
  }
});

test('every open stream gets the change, and one stream never runs two renders at once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = Promise.withResolvers();
  const open = (slow) => {
    const log = [];
    const response = liveContent({
      request: new Request('http://site/live'),
      debounce: 5,
      render: async ({ changes: [{ kind }] }) => {
        log.push(`start ${kind}`);
        if (slow && kind === 'save') await gate.promise;
        log.push(`end ${kind}`);
      },
    });
    t.after(() => response.body.cancel());
    return log;
  };
  const slow = open(true);
  const fast = open(false);
  for (const kind of ['save', 'publish']) {
    emitContentChange({ kind, collection: 'posts', id: '1' });
    t.mock.timers.tick(5);
    await new Promise((resolve) => setImmediate(resolve));
  }
  const expected = ['start save', 'end save', 'start publish', 'end publish'];
  assert.deepEqual(slow, ['start save']);
  assert.deepEqual(fast, expected);
  gate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(slow, expected);
});

test('a function filter sees every change', async () => {
  const seen = [];
  const res = liveContent({
    request: new Request('http://site/live'),
    debounce: 5,
    filter: (c) => c.slug === 'keep',
    render: ({ changes }) => seen.push(...changes.map((c) => c.slug)),
  });
  const body = reader(res);
  await body.until(/: open/);
  emitContentChange({ kind: 'save', collection: 'posts', id: '1', slug: 'skip' });
  emitContentChange({ kind: 'save', collection: 'posts', id: '2', slug: 'keep' });
  await wait(30);
  assert.deepEqual(seen, ['keep']);
  await body.cancel();
});

test('already aborted requests never start a live render', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const response = liveContent({
    request: new Request('http://site/', { signal: controller.signal }),
    initial: true,
    render: () => calls++,
  });
  const reader = response.body.getReader();
  try {
    assert.equal((await reader.read()).done, true);
    assert.equal(calls, 0);
  } finally {
    await reader.cancel();
  }
});

test('cancelling queued changes drops the timer and releases the request listener', async (t) => {
  const request = new Request('http://site/');
  const remove = t.mock.method(request.signal, 'removeEventListener');
  let calls = 0;
  const response = liveContent({ request, debounce: 10, render: () => calls++ });
  emitContentChange({ kind: 'save', collection: 'posts' });
  await response.body.cancel();
  await wait(20);
  assert.equal(calls, 0);
  assert.ok(remove.mock.calls.some((c) => c.arguments[0] === 'abort'));
});

test('late writes and queued renders are ignored after disconnect', async () => {
  const controller = new AbortController();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0,
    writer;
  const response = liveContent({
    request: new Request('http://site/', { signal: controller.signal }),
    initial: true,
    debounce: 0,
    render: async ({ stream }) => {
      calls++;
      writer = stream;
      await gate;
      stream.patchSignals({ late: true });
    },
  });
  emitContentChange({ kind: 'save', collection: 'posts' });
  await wait(10);
  controller.abort();
  release();
  await wait(5);
  assert.equal(writer.closed, true);
  assert.equal(calls, 1);
  assert.equal(await response.text(), ': open\n\n');
});

test('a disconnect during enqueue closes the subscription exactly once', async (t) => {
  const ac = new AbortController();
  const request = new Request('http://site/', { signal: ac.signal });
  const remove = t.mock.method(request.signal, 'removeEventListener');
  const response = liveContent({ request, debounce: 0, render: ({ stream }) => stream.patchSignals({ x: 1 }) });
  const r = response.body.getReader();
  await r.read();
  t.mock.method(ReadableStreamDefaultController.prototype, 'enqueue', () => {
    ac.abort();
    throw new TypeError('stream closed');
  });
  emitContentChange({ kind: 'save', collection: 'posts', id: '1', at: Date.now() });
  assert.equal((await r.read()).done, true);
  assert.equal(remove.mock.calls.filter((c) => c.arguments[0] === 'abort').length, 1);
});

test('edits spanning 100 debounce windows during a slow render produce one ordered follow-up', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const gate = Promise.withResolvers();
  const response = liveContent({
    request: new Request('http://site/live'),
    initial: true,
    debounce: 5,
    render: async ({ changes }) => {
      calls.push(changes.map((c) => c.id));
      if (calls.length === 1) await gate.promise;
    },
  });
  t.after(() => response.body.cancel());
  await new Promise((resolve) => setImmediate(resolve));
  const ids = Array.from({ length: 100 }, (_, i) => String(i));
  for (const id of ids) {
    emitContentChange({ kind: 'save', collection: 'posts', id });
    t.mock.timers.tick(5);
  }
  assert.deepEqual(calls, [[]]);
  gate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], ids);
});

test('a slow reader does not accumulate keep-alive comments ahead of content', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const response = liveContent({
    request: new Request('http://site/live'),
    heartbeat: 10,
    debounce: 1,
    render: ({ stream }) => stream.patchSignals({ ready: true }),
  });
  const r = response.body.getReader();
  t.after(() => r.cancel());
  t.mock.timers.tick(1000);
  emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  const read = async () => new TextDecoder().decode((await r.read()).value);
  assert.equal(await read(), ': open\n\n');
  assert.match(await read(), /signals {"ready":true}/);
  t.mock.timers.tick(10);
  assert.equal(await read(), ': keep-alive\n\n');
});

test('finishing a render early preserves the remaining debounce window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = Promise.withResolvers();
  const batches = [];
  const response = liveContent({
    request: new Request('http://site/live'),
    initial: true,
    debounce: 10,
    render: async ({ changes }) => {
      batches.push(changes.map((c) => c.kind));
      if (!changes.length) await gate.promise;
    },
  });
  t.after(() => response.body.cancel());
  await new Promise((resolve) => setImmediate(resolve));
  emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
  t.mock.timers.tick(9);
  gate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(batches, [[]]);
  emitContentChange({ kind: 'publish', collection: 'posts', id: '1' });
  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(batches, [[], ['save', 'publish']]);
});

test('a filter that disconnects its own stream cannot leave a debounce timer behind', async (t) => {
  const ac = new AbortController();
  const res = liveContent({
    request: new Request('http://site/live', { signal: ac.signal }),
    filter: () => {
      ac.abort();
      return true;
    },
    render: assert.fail,
  });
  const schedule = t.mock.method(globalThis, 'setTimeout');
  emitContentChange({ kind: 'save', collection: 'posts', id: '1' });
  assert.equal(schedule.mock.callCount(), 0);
  assert.equal(await res.text(), ': open\n\n');
});
