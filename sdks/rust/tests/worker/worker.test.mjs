import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { handle, initSync } from '../../target/worker-tests/sigmx_worker_tests.js';

initSync({ module: readFileSync(new URL('../../target/worker-tests/sigmx_worker_tests_bg.wasm', import.meta.url)) });

const request = (route, options) => handle(route, new Request('https://example.test/?q=東京', options));

test('worker reads Unicode query strings and JSON, rejects malformed input', async () => {
  const headers = { 'sigmx-request': 'true', 'content-type': 'Application/JSON' };
  assert.equal((await request('signals')).status, 404);
  for (const method of ['GET', 'DELETE']) {
    const res = await request('signals', { method, headers });
    assert.deepEqual(await res.json(), { q: '東京' });
  }
  const post = (body) => request('signals', { method: 'POST', headers, body });
  const data = { 名前: 'العربية 👋🏽' };
  assert.deepEqual(await (await post(JSON.stringify(data))).json(), data);
  const invalid = await post(new Uint8Array([0xff]));
  assert.equal(invalid.status, 400);
  assert.equal(typeof (await invalid.json()).error, 'string');
});

test('worker preserves patch headers and revalidates the client', async () => {
  const html = await request('html');
  assert.equal(html.status, 201);
  assert.equal(html.headers.get('sigmx-selector'), '#out');
  assert.equal(await html.text(), '你好');
  const client = await request('client');
  const etag = client.headers.get('etag');
  assert.ok(etag);
  assert.ok((await client.text()).length);
  const cached = await request('client', { headers: { 'if-none-match': etag } });
  assert.equal(cached.status, 304);
  assert.equal(await cached.text(), '');
});

for (const route of ['events', 'stream', 'channel', 'run']) {
  test(`worker ${route} preserves event order and closes`, { timeout: 5000 }, async () => {
    const res = await request(route);
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    assert.equal(await res.text(), 'event: message\ndata: text ไทย 📝\n\nevent: message\ndata: text 日本語\n\n');
  });
}
