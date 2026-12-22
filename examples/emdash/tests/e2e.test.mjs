// End to end against `astro dev` and a throwaway database: the endpoints, the plugin routes, the
// streamed digest, and live content driven by a real edit through EmDash's admin API.
// Run with `npm run test:e2e` (needs Node 22.16+; seeds its own database, leaves data.db alone).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.E2E_PORT ?? 4399);
let base = '';
const bin = (name) => join(root, 'node_modules', '.bin', name);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const signals = (s) => `sigmx=${encodeURIComponent(JSON.stringify(s))}`;

let server;
let dir;
let cookie = '';

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sigmx-emdash-e2e-'));
  const db = join(dir, 'data.db');
  execFileSync(bin('emdash'), ['seed', '--database', db, '--uploads-dir', join(dir, 'uploads')], {
    cwd: root,
    stdio: 'pipe',
  });
  // --ignore-lock: a one-off server in the foreground, so killing it stops it. Without it Astro
  // backgrounds the server when it detects an AI agent, or refuses when one is already running.
  server = spawn(bin('astro'), ['dev', '--port', String(port), '--host', '127.0.0.1', '--ignore-lock'], {
    cwd: root,
    env: { ...process.env, EXAMPLE_DB: `file:${db}`, ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  const collect = (d) => {
    log += d;
  };
  server.stdout.on('data', collect);
  server.stderr.on('data', collect);
  // Use the URL this server prints (Astro moves to another port when the one asked for is taken),
  // so the tests never talk to some other server.
  const deadline = Date.now() + 90_000;
  for (;;) {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: strips ANSI colour codes
    const url = /Local\s+(http:\/\/[^\s/]+)/.exec(log.replace(/\x1b\[[0-9;]*m/g, ''))?.[1];
    if (url) {
      try {
        if ((await fetch(`${url}/`)).ok) {
          base = url;
          break;
        }
      } catch {}
    }
    if (Date.now() > deadline || server.exitCode !== null) throw new Error(`astro dev did not start:\n${log}`);
    await wait(500);
  }
});

after(() => {
  server?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Read an event stream until `re` matches, then stop reading. */
async function readUntil(res, re, ms = 15_000) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  const timer = setTimeout(() => reader.cancel().catch(() => {}), ms);
  try {
    while (!re.test(text)) {
      const next = await reader.read();
      if (next.done) break;
      text += next.value;
    }
    return text;
  } finally {
    clearTimeout(timer);
    await reader.cancel().catch(() => {});
  }
}

/** Sign in as the dev admin (astro dev only) and call EmDash's admin API. */
async function admin(path, init = {}) {
  if (!cookie) {
    const res = await fetch(`${base}/_emdash/api/setup/dev-bypass?redirect=/`, { redirect: 'manual' });
    cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    assert.ok(cookie, 'the dev bypass sets a session cookie');
  }
  const res = await fetch(`${base}/_emdash/api${path}`, {
    ...init,
    headers: { cookie, 'X-EmDash-Request': '1', 'content-type': 'application/json', ...init.headers },
  });
  assert.ok(res.ok, `${init.method ?? 'GET'} ${path}: ${res.status} ${await res.clone().text()}`);
  return (await res.json()).data;
}

async function editPost(slug, data, { publish }) {
  const list = await admin('/content/posts?limit=50');
  const item = (list.items ?? list).find((i) => i.slug === slug);
  const current = await admin(`/content/posts/${item.id}`);
  await admin(`/content/posts/${item.id}`, { method: 'PUT', body: JSON.stringify({ data, _rev: current._rev }) });
  if (publish) await admin(`/content/posts/${item.id}/publish`, { method: 'POST', body: '{}' });
}

test('the index page renders the posts and opens the live stream', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /<ul id="results"/);
  assert.match(html, /Night trains/);
  assert.match(html, /data-init="@get\('\/api\/live\/posts', \{ reconnect: true \}\)"/);
});

test('search answers with the <Results> component and the hit count', async () => {
  const res = await fetch(`${base}/api/search?${signals({ q: 'bread' })}`);
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const text = await res.text();
  assert.match(text, /event: sigmx-patch-elements\ndata: elements <ul id="results"[^\n]*A week of bread/);
  assert.doesNotMatch(text, /Night trains/);
  assert.match(text, /signals \{"stale":false,"hits":1\}/);
});

test('the guestbook plugin routes validate, store and list through EmDash', async () => {
  const url = `${base}/_emdash/api/plugins/guestbook`;
  const json = { 'content-type': 'application/json' };
  const empty = await fetch(`${url}/sign`, { method: 'POST', headers: json, body: '{"name":"","message":""}' });
  assert.match(await empty.text(), /signals \{"error":"Add a name and a message\."\}/);
  const signed = await fetch(`${url}/sign`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({ name: 'E2E', message: '<b>hi</b>' }),
  });
  assert.equal(signed.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const text = await signed.text();
  assert.match(text, /<b class="text-bright">E2E<\/b><span class="text-soft">&lt;b&gt;hi&lt;\/b&gt;<\/span>/);
  assert.match(text, /signals \{"name":"","message":"","error":""\}/);
  assert.match(await (await fetch(`${url}/entries`)).text(), /E2E/);
});

test('the digest streams one <DigestRow> at a time', async () => {
  const res = await fetch(`${base}/api/digest`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const started = Date.now();
  let text = '';
  let firstRowAt = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += value;
    if (!firstRowAt && /mode append/.test(text)) firstRowAt = Date.now() - started;
  }
  assert.equal(text.match(/mode append/g).length, 6);
  assert.ok(firstRowAt < 1500, 'the first row arrives long before the stream ends');
  assert.match(text, /signals \{"reading":false\}/);
});

test('live content: a published edit reaches an open post stream; a draft does not', async () => {
  const live = await fetch(`${base}/api/live/posts/night-trains`);
  assert.equal(live.headers.get('content-type'), 'text/event-stream');
  const seen = readUntil(live, /Night trains, live edit/);
  await wait(300); // let the stream subscribe
  await editPost('night-trains', { title: 'Night trains, draft only' }, { publish: false });
  await wait(400);
  await editPost('night-trains', { title: 'Night trains, live edit' }, { publish: true });
  const text = await seen;
  assert.match(text, /^: open/);
  assert.match(text, /data: elements <article id="post"[^\n]*Night trains, live edit/);
  assert.ok(text.match(/<article id="post"/g).length >= 2, 'the draft save rendered too, before the publish');
  assert.doesNotMatch(text, /draft only/, 'and what it rendered was the published version');
  assert.match(text, /signals \{"updated":/);
});

test('live content: the index stream bumps $version so the page searches again', async () => {
  const live = await fetch(`${base}/api/live/posts`);
  const seen = readUntil(live, /"version":\d+/);
  await wait(300);
  await editPost('a-week-of-bread', { excerpt: 'Edited by the end-to-end test.' }, { publish: true });
  const text = await seen;
  assert.match(text, /signals \{"version":\d+,"edited":"[a-z]+: [^"]+"\}/);
  // What the page then fetches reflects the edit.
  assert.match(await (await fetch(`${base}/api/search?${signals({ q: 'end-to-end' })}`)).text(), /A week of bread/);
});
