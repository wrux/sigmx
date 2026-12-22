import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { html } from 'hono/html';
import { executeScript, patchElements, patchSignals, removeSignals, SignalsError, sigmx } from '../dist/index.js';
import { serveClient } from '../dist/node.js';

const app = () => new Hono().use(sigmx());
const sigmxHeaders = { 'sigmx-request': 'true' };

test('signals come from the query on GET and DELETE', async () => {
  const a = app().get('/s', async (c) => c.json(await c.var.sigmx.signals()));
  const res = await a.request(`/s?sigmx=${encodeURIComponent('{"q":"bri","page":2}')}`);
  assert.deepEqual(await res.json(), { q: 'bri', page: 2 });
  const empty = await a.request('/s');
  assert.deepEqual(await empty.json(), {});
});

test('signals come from a JSON body on POST', async () => {
  const a = app().post('/s', async (c) => c.json(await c.var.sigmx.signals()));
  const res = await a.request('/s', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Ada' }),
  });
  assert.deepEqual(await res.json(), { name: 'Ada' });
});

test('form posts arrive as fields', async () => {
  const a = app().post('/s', async (c) => c.json(await c.var.sigmx.signals()));
  const res = await a.request('/s', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: 'ada@example.com' }),
  });
  assert.deepEqual(await res.json(), { email: 'ada@example.com' });
});

const schema = {
  '~standard': {
    validate: (v) =>
      typeof v?.q === 'string' ? { value: { q: v.q } } : { issues: [{ message: 'q must be a string', path: ['q'] }] },
  },
};

test('schema failures become a 422 without touching the handler', async () => {
  const a = app().get('/s', async (c) => {
    const { q } = await c.var.sigmx.signals(schema);
    return c.text(q);
  });
  const ok = await a.request(`/s?sigmx=${encodeURIComponent('{"q":"x"}')}`);
  assert.equal(await ok.text(), 'x');
  const bad = await a.request(`/s?sigmx=${encodeURIComponent('{"q":1}')}`);
  assert.equal(bad.status, 422);
  const body = await bad.json();
  assert.match(body.error, /q must be a string/);
  assert.equal(body.issues.length, 1);
  const broken = await a.request('/s?sigmx=not-json');
  assert.equal(broken.status, 400);
});

test('onError customises the failure response', async () => {
  const a = new Hono()
    .use(sigmx({ onError: (e, c) => c.text(`nope: ${e.issues.length}`, 400) }))
    .get('/s', async (c) => c.text(String(await c.var.sigmx.signals(schema))));
  const res = await a.request(`/s?sigmx=${encodeURIComponent('{"q":1}')}`);
  assert.equal(res.status, 400);
  assert.equal(await res.text(), 'nope: 1');
});

test('other errors still reach app.onError', async () => {
  const a = app()
    .get('/boom', () => {
      throw new Error('boom');
    })
    .onError((e, c) => c.text(`handled ${e.message}`, 500));
  const res = await a.request('/boom');
  assert.equal(res.status, 500);
  assert.equal(await res.text(), 'handled boom');
});

test('html adds the targeting headers only when asked', async () => {
  const a = app()
    .get('/plain', (c) => c.var.sigmx.html('<p id="x">hi</p>'))
    .get('/target', (c) => c.var.sigmx.html('<li>row</li>', { selector: '#rows', mode: 'append', status: 201 }));
  const plain = await a.request('/plain');
  assert.match(plain.headers.get('content-type'), /text\/html/);
  assert.equal(plain.headers.get('sigmx-selector'), null);
  assert.equal(await plain.text(), '<p id="x">hi</p>');
  const target = await a.request('/target');
  assert.equal(target.status, 201);
  assert.equal(target.headers.get('sigmx-selector'), '#rows');
  assert.equal(target.headers.get('sigmx-mode'), 'append');
});

test('json merges signals, with an only-if-missing header on request', async () => {
  const a = app().get('/j', (c) => c.var.sigmx.json({ count: 3 }, { onlyIfMissing: true }));
  const res = await a.request('/j');
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal(res.headers.get('sigmx-only-if-missing'), 'true');
  assert.deepEqual(await res.json(), { count: 3 });
});

test('events sends several patches in one response', async () => {
  const a = app().get('/e', (c) =>
    c.var.sigmx.events(patchElements('<ul id="t">\n<li>a</li>\n</ul>'), patchSignals({ stale: false })),
  );
  const res = await a.request('/e');
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  assert.equal(
    await res.text(),
    'event: sigmx-patch-elements\ndata: elements <ul id="t">\ndata: elements <li>a</li>\ndata: elements </ul>\n\n' +
      'event: sigmx-patch-signals\ndata: signals {"stale":false}\n\n',
  );
});

test('stream delivers patches over time and closes when the callback ends', async () => {
  const a = app().get('/p', (c) =>
    c.var.sigmx.stream(async (s) => {
      await s.patchSignals({ progress: 0 });
      await s.sleep(10);
      await s.patchElements('<b id="x">done</b>');
      await s.removeSignals(['tmp.a']);
    }),
  );
  const res = await a.request('/p');
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const text = await res.text();
  assert.equal(
    text,
    'event: sigmx-patch-signals\ndata: signals {"progress":0}\n\n' +
      'event: sigmx-patch-elements\ndata: elements <b id="x">done</b>\n\n' +
      'event: sigmx-patch-signals\ndata: signals {"tmp":{"a":null}}\n\n',
  );
});

test('isRequest reflects the client header', async () => {
  const a = app().get('/r', (c) => c.text(String(c.var.sigmx.isRequest)));
  assert.equal(await (await a.request('/r')).text(), 'false');
  assert.equal(await (await a.request('/r', { headers: sigmxHeaders })).text(), 'true');
});

test('executeScript wraps code in a self-removing script appended to body', () => {
  const e = executeScript('console.log(1)');
  assert.equal(e.lines[0], 'selector body');
  assert.equal(e.lines[1], 'mode append');
  assert.match(e.lines[2], /^elements <script data-init="el\.remove\(\)">console\.log\(1\)<\/script>$/);
  assert.deepEqual(removeSignals(['a', 'b.c']).lines, ['signals {"a":null,"b":{"c":null}}']);
  assert.equal(new SignalsError('x').status, 422);
});

test('serveClient({ path }) serves a bundle of your own with the same headers', async () => {
  const file = new URL('./fixture-bundle.js', import.meta.url);
  await writeFile(file, 'console.log("custom bundle")');
  try {
    const a = new Hono().get('/sigmx.js', serveClient({ path: fileURLToPath(file) }));
    const r = await a.request('/sigmx.js');
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'console.log("custom bundle")');
    assert.match(r.headers.get('content-type'), /javascript/);
    const again = await a.request('/sigmx.js', { headers: { 'if-none-match': r.headers.get('etag') } });
    assert.equal(again.status, 304);
  } finally {
    await unlink(file);
  }
});

test('serveClient serves the standalone build with an ETag', async () => {
  const a = new Hono().get('/sigmx.js', serveClient({ maxAge: 60 }));
  const res = await a.request('/sigmx.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=60');
  const etag = res.headers.get('etag');
  assert.match(etag, /^"[A-Za-z0-9_-]{16}"$/);
  const body = await res.text();
  assert.ok(body.length > 10_000);
  const again = await a.request('/sigmx.js', { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
  assert.equal(again.headers.get('etag'), etag);
  assert.equal(again.headers.get('cache-control'), 'public, max-age=60');
  assert.equal(await again.text(), '');
});

test('markup helpers accept anything that renders to a string, such as html templates and JSX', async () => {
  const name = '<Ada>';
  const fragment = html`<p id="g">Hello ${name}</p>`;
  assert.deepEqual(patchElements(fragment).lines, ['elements <p id="g">Hello &lt;Ada&gt;</p>']);
  const a = app().get('/h', (c) => c.var.sigmx.html(fragment, { selector: '#out', mode: 'inner' }));
  const res = await a.request('/h');
  assert.equal(await res.text(), '<p id="g">Hello &lt;Ada&gt;</p>');
  assert.equal(res.headers.get('sigmx-mode'), 'inner');
});

test('stream stops when the client disconnects', async () => {
  let observedClosed = false;
  let writes = 0;
  const a = app().get('/forever', (c) =>
    c.var.sigmx.stream(async (s) => {
      while (!s.closed) {
        await s.patchSignals({ tick: ++writes });
        await s.sleep(5);
      }
      observedClosed = true;
    }),
  );
  const res = await a.request('/forever');
  const reader = res.body.getReader();
  await reader.read();
  await reader.cancel(); // what a browser does when the user navigates away
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(observedClosed, true);
  assert.ok(writes < 20, `stopped early (${writes} writes)`);
});

test('isRequest lets one route answer a page or a partial', async () => {
  const a = app().get('/page', (c) =>
    c.var.sigmx.isRequest ? c.html('<p id="x">partial</p>') : c.html('<html><body><p id="x">page</p></body></html>'),
  );
  assert.equal(await (await a.request('/page')).text(), '<html><body><p id="x">page</p></body></html>');
  assert.equal(await (await a.request('/page', { headers: sigmxHeaders })).text(), '<p id="x">partial</p>');
});

test('live and fixed responses match the shared multilingual wire fixtures', async () => {
  const { readFile } = await import('node:fs/promises');
  const cases = JSON.parse(await readFile(new URL('../../../tests/wire.json', import.meta.url), 'utf8'));
  const a = app()
    .get('/live', (c) =>
      c.var.sigmx.stream(async (s) => {
        for (const event of cases) await s.send(event);
      }),
    )
    .get('/fixed', (c) => c.var.sigmx.events(...cases));
  for (const path of ['/fixed', '/live'])
    assert.equal(await (await a.request(path)).text(), cases.map((e) => e.wire).join(''));
});

test('closing a stream completes pending writes and ignores later writes', async () => {
  const a = app().get('/stream', (c) =>
    c.var.sigmx.stream(async (s) => {
      s.onAbort(() => assert.fail('unexpected disconnect'));
      await s.removeElements('#old');
      await s.executeScript('void 0');
      await s.close();
      await s.patchSignals({ late: true });
    }),
  );
  const text = await (await a.request('/stream')).text();
  assert.match(text, /selector #old\ndata: mode remove/);
  assert.match(text, /void 0/);
  assert.doesNotMatch(text, /late/);
});

test('query lists, empty bodies and mixed case JSON follow the server contract', async () => {
  const a = app().all('/s', async (c) => c.json(await c.var.sigmx.signals()));
  assert.deepEqual(await (await a.request('/s?q=1&q=2&n=a', { method: 'DELETE' })).json(), { q: ['1', '2'], n: 'a' });
  for (const [type, body, expected] of [
    ['text/plain', 'hi', {}],
    ['application/json', '', {}],
    ['Application/JSON', '{"名前":1}', { 名前: 1 }],
  ]) {
    const response = await a.request('/s', { method: 'POST', headers: { 'content-type': type }, body });
    assert.deepEqual(await response.json(), expected);
  }
});

test('malformed input is not echoed and non-object signals are rejected', async () => {
  const a = app().get('/s', async (c) => c.json(await c.var.sigmx.signals()));
  for (const data of ['null', '[]', '42', 'private-value']) {
    const res = await a.request(`/s?sigmx=${encodeURIComponent(data)}`);
    assert.equal(res.status, 400);
    assert.doesNotMatch(await res.text(), /private-value/);
  }
});

test('unexpected validator errors reach the application error handler', async () => {
  const failure = new Error('validator offline');
  const a = app()
    .get('/s', async (c) =>
      c.json(
        await c.var.sigmx.signals({
          '~standard': {
            validate() {
              throw failure;
            },
          },
        }),
      ),
    )
    .onError((e, c) => c.text(e === failure ? 'handled' : 'wrong error', 500));
  const res = await a.request('/s');
  assert.equal(res.status, 500);
  assert.equal(await res.text(), 'handled');
});

test('a disconnected client clears concurrent sleeps and suppresses later writes', async (t) => {
  const { SigmxStream } = await import('../dist/index.js');
  let abort;
  const api = {
    onAbort(fn) {
      abort = fn;
    },
    write: assert.fail,
  };
  const stream = new SigmxStream(api);
  const schedule = t.mock.method(globalThis, 'setTimeout');
  const cancel = t.mock.method(globalThis, 'clearTimeout');
  const waits = [stream.sleep(10000), stream.sleep(20000)];
  const timers = schedule.mock.calls.map((c) => c.result);
  t.after(() => timers.forEach(clearTimeout));
  api.aborted = true;
  abort();
  assert.equal(timers.length, 2);
  assert.ok(timers.every((timer) => cancel.mock.calls.some((c) => c.arguments[0] === timer)));
  await Promise.all(waits);
  await stream.sleep(30000);
  assert.equal(schedule.mock.callCount(), 2);
  await stream.patchSignals({ late: true });
});

test('Hono agrees with Fetch on signal decoding', async () => {
  const { readFileSync } = await import('node:fs');
  const cases = JSON.parse(readFileSync(new URL('../../../tests/signals.json', import.meta.url), 'utf8'));
  const a = app().all('/s', async (c) => c.json(await c.var.sigmx.signals()));
  for (const { method, query = '', type, body, expected } of cases.requests) {
    const res = await a.request(`/s?${query}`, { method, body, headers: type ? { 'content-type': type } : {} });
    assert.deepEqual(await res.json(), expected);
  }
});

test('serveClient retries a missing bundle after it becomes available and then caches the successful read', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sigmx-hono-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'late.js');
  const a = new Hono().get('/client.js', serveClient({ path: file }));
  a.onError((error, c) => c.text(error.code, 500));
  const missing = await a.request('/client.js');
  assert.equal(missing.status, 500);
  assert.equal(await missing.text(), 'ENOENT');
  await writeFile(file, 'window.ready = true');
  const loaded = await a.request('/client.js');
  assert.equal(loaded.status, 200);
  assert.equal(await loaded.text(), 'window.ready = true');
  await unlink(file);
  const cached = await a.request('/client.js');
  assert.equal(await cached.text(), 'window.ready = true');
});

test('an already aborted request never starts its stream producer', async () => {
  let starts = 0;
  const a = app().get('/live', (c) =>
    c.var.sigmx.stream(() => {
      starts++;
    }),
  );
  const res = await a.request('/live', { signal: AbortSignal.abort() });
  assert.equal(await res.text(), '');
  assert.equal(starts, 0);
});

test('request abort wakes a sleeping producer without waiting for response cancellation', async (t) => {
  const controller = new AbortController();
  const schedule = t.mock.method(globalThis, 'setTimeout');
  t.after(() => {
    for (const call of schedule.mock.calls) if (call.arguments[1] === 60000) clearTimeout(call.result);
  });
  let aborts = 0;
  let closed;
  const a = app().get('/live', (c) =>
    c.var.sigmx.stream(async (s) => {
      s.onAbort(() => {
        aborts++;
      });
      await s.sleep(60000);
      closed = s.closed;
      await s.patchSignals({ late: true });
    }),
  );
  const res = await a.request('/live', { signal: controller.signal });
  try {
    controller.abort();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(closed, true);
    assert.equal(aborts, 1);
    assert.equal(await res.text(), '');
  } finally {
    if (!res.bodyUsed) await res.body.cancel();
  }
  assert.equal(aborts, 1);
});

test('returning from a stream ends outstanding sleeps and releases the abort listener', async (t) => {
  const controller = new AbortController();
  let resumed = 0;
  let aborts = 0;
  const schedule = t.mock.method(globalThis, 'setTimeout');
  const cancel = t.mock.method(globalThis, 'clearTimeout');
  const a = app().get('/live', (c) =>
    c.var.sigmx.stream((s) => {
      s.onAbort(() => {
        aborts++;
      });
      for (const ms of [30000, 60000])
        s.sleep(ms).then(() => {
          resumed++;
        });
    }),
  );
  const res = await a.request('/live', { signal: controller.signal });
  const timers = schedule.mock.calls
    .filter((call) => [30000, 60000].includes(call.arguments[1]))
    .map((call) => call.result);
  t.after(() => timers.forEach(clearTimeout));
  assert.equal(await res.text(), '');
  controller.abort();
  assert.equal(aborts, 0);
  assert.equal(resumed, 2);
  assert.equal(timers.length, 2);
  assert.ok(timers.every((timer) => cancel.mock.calls.some((c) => c.arguments[0] === timer)));
});

for (const action of ['close', 'cancel']) {
  test(`stream ${action} detaches the request listener even before the callback returns`, async () => {
    const { getEventListeners } = await import('node:events');
    const controller = new AbortController();
    const request = new Request('http://localhost/live', { signal: controller.signal });
    const listeners = () => getEventListeners(request.signal, 'abort').length;
    const before = listeners();
    let finish;
    const gate = new Promise((resolve) => {
      finish = resolve;
    });
    let aborts = 0;
    const a = app().get('/live', (c) =>
      c.var.sigmx.stream(async (s) => {
        s.onAbort(() => {
          aborts++;
        });
        if (action === 'close') await s.close();
        await gate;
      }),
    );
    try {
      const response = await a.fetch(request);
      if (action === 'cancel') await response.body.cancel();
      else assert.equal(await response.text(), '');
      assert.equal(listeners(), before);
      controller.abort();
      assert.equal(aborts, action === 'cancel' ? 1 : 0);
    } finally {
      finish();
    }
  });
}

test('request abort unblocks a writer under backpressure without a client read', async () => {
  const controller = new AbortController();
  let writes = 0;
  let closed = false;
  const a = app().get('/live', (c) =>
    c.var.sigmx.stream(async (s) => {
      for (let i = 0; i < 10 && !s.closed; i++) {
        await s.patchSignals({ i });
        writes++;
      }
      closed = s.closed;
    }),
  );
  const res = await a.request('/live', { signal: controller.signal });
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(writes < 10, 'writes should wait for the unread response');
    controller.abort();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(closed, true);
    assert.ok(writes < 10);
  } finally {
    await res.body.cancel();
  }
});
