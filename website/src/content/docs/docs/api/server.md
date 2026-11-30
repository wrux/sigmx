---
title: "sigmx/server"
description: "Every export of sigmx/server with its signature: reading signals, HTML, JSON and event-stream responses, the event builders, and a plain Node http adapter."
sidebar: {"order": 5.5, "label": "sigmx/server"}
---

`sigmx/server` is plain Fetch-API code: functions that take a `Request` and build a `Response`, with no framework and no dependencies. It runs anywhere `Request`, `Response` and `ReadableStream` exist: Node 20+, Bun, Deno, Cloudflare Workers, Hono, Astro, SvelteKit, Next route handlers. [`@sigmx/astro`](/docs/sdks/astro/) and [`@sigmx/emdash`](/docs/sdks/emdash/) re-export it and [`@sigmx/hono`](/docs/sdks/hono/) wraps it; the wire format it writes is described in [server events](/docs/api/server-events/).

```ts
import {
  readSignals, validateSignals, isSigmxRequest, SignalsError, fieldsToObject, // request side
  html, json, sse, sseStream,                                                // responses
  patchElements, removeElements, patchSignals, removeSignals, executeScript,  // event builders
  SigmxStream, formatEvent, SSE_HEADERS, SIGNALS_KEY,                         // lower level
  EVENT_PATCH_ELEMENTS, EVENT_PATCH_SIGNALS,
} from 'sigmx/server'
```

## Reading the request

| export | signature | does |
|---|---|---|
| `readSignals` | `(request: Request, schema?: StandardSchema<T>) => Promise<T>` | the signals a sigmx request sent: the `sigmx` query parameter (JSON) on GET and DELETE, the JSON body on POST, PUT and PATCH, or the form fields of a `contentType: 'form'` request. Validates with any [Standard Schema](https://standardschema.dev) validator (Zod, Valibot, ArkType) when given one |
| `validateSignals` | `(raw: unknown, schema?: StandardSchema<T>) => Promise<T>` | the validation step on its own, for signals you parsed yourself |
| `isSigmxRequest` | `(request: Request) => boolean` | `true` when the request came from `@get`/`@post`/… (it carries `Sigmx-Request: true`), `false` for a browser navigation; one route can serve a full page or a fragment |
| `SignalsError` | `class extends Error { issues; status: 400 \| 422; response(): Response }` | thrown by `readSignals`: `400` when the payload is not parseable or not an object, `422` when the schema rejects it. `e.response()` is a JSON `{ error, issues }` response with that status |
| `fieldsToObject` | `(entries: Iterable<[string, unknown]>) => Record<string, any>` | form fields as an object; a repeated name becomes an array |

```ts
import { z } from 'zod'
import { readSignals, SignalsError, html } from 'sigmx/server'

export async function POST(request: Request) {
  try {
    const { email } = await readSignals(request, z.object({ email: z.string().email() }))
    return html(`<p id="status">Subscribed ${email}</p>`)
  } catch (e) {
    if (e instanceof SignalsError) return e.response()
    throw e
  }
}
```

Signals whose path starts with `_` are never sent by the browser, so they never reach `readSignals`; see [`filter`](/plugins/functions/http/).

## Responses

The client decides what to do from the response's `Content-Type`: `text/html` is morphed in, `application/json` is merged into the signals, `text/event-stream` is read as a series of events. A non-2xx status is not applied.

| export | signature | sends |
|---|---|---|
| `html` | `(body: Markup, { selector?, mode?, status? }) => Response` | `text/html`. Without `selector`, each top-level element is morphed into the element with the same `id`. `selector` and `mode` travel as `sigmx-selector` and `sigmx-mode` response headers |
| `json` | `(signals: object, { onlyIfMissing?, status? }) => Response` | `application/json`, merged into the store as a JSON merge patch (`null` removes a signal) |
| `sse` | `(...events: ServerEvent[]) => Response` | a fixed `text/event-stream` body: several patches in one response, applied in order |
| `sseStream` | `(fn: (stream: SigmxStream) => Promise<void> \| void, init?: ResponseInit) => Response` | a live stream: returns at once and sends events while `fn` runs; closes when it resolves, ends with an error (so the client retries) when it rejects |

`Markup` is a string or anything with a `toString()` that yields HTML, such as a JSX node or a tagged-template result.

## Event builders

Each returns a `ServerEvent` (`{ event, lines, id?, retry? }`) for `sse()` or `stream.send()`. Every builder also takes `id` (sent back as `Last-Event-ID` when the client reconnects) and `retry` (the reconnect delay in ms).

| export | signature | the client |
|---|---|---|
| `patchElements` | `(html: Markup, { selector?, mode? })` | morphs `html` in by id, or applies it to `selector` with `mode` |
| `removeElements` | `(selector: string)` | removes every element matching `selector` |
| `patchSignals` | `(signals: object \| string, { onlyIfMissing? })` | merges the signals (a string is sent as already-serialised JSON); with `onlyIfMissing`, only signals that do not exist yet are set |
| `removeSignals` | `(paths: string[])` | removes the signals at those dotted paths (`['user.draft', 'flash']`) |
| `executeScript` | `(script: string, { autoRemove = true, attributes? })` | appends `<script>` to `<body>` and runs it; the element removes itself afterwards unless `autoRemove: false` |

`mode` is one of `outer` (default: morph the matched element), `inner` (morph its children), `replace` (swap it without morphing), `prepend`, `append`, `before`, `after` and `remove`. `outer` and `replace` work without a selector, matching by id; the others need one (error [`13`](/docs/guides/errors/) otherwise).

## SigmxStream

The object `sseStream` hands to its callback. Every method returns the stream, so calls chain.

| member | does |
|---|---|
| `patchElements(html, o?)`, `removeElements(selector, o?)`, `patchSignals(signals, o?)`, `removeSignals(paths, o?)`, `executeScript(script, o?)` | build the event and send it |
| `send(event: ServerEvent)` | send an event you built, or a custom one (`{ event: 'my-event', lines: ['key value'] }`) |
| `closed: boolean` | `true` once the client disconnected or the stream was closed; check it in long loops |
| `close()` | end the stream normally |
| `error(reason)` | end the stream with an error, so the client counts a failure and retries |
| `response: Response` | the streaming response, if you construct `new SigmxStream(init)` yourself |

```ts
import { sseStream } from 'sigmx/server'

export const POST = () =>
  sseStream(async (stream) => {
    for (let pct = 0; pct <= 100 && !stream.closed; pct += 10) {
      stream.patchSignals({ progress: pct })
      await new Promise((r) => setTimeout(r, 200))
    }
    stream.patchElements('<p id="status">Done</p>')
  })
```

## Lower level

| export | value |
|---|---|
| `formatEvent(e: ServerEvent): string` | one event in wire format, ending in a blank line. A value containing newlines becomes several `data:` lines, so no value can inject a field or an event |
| `SSE_HEADERS` | `{ 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }` |
| `SIGNALS_KEY` | `'sigmx'`, the query parameter GET and DELETE requests carry their signals in |
| `EVENT_PATCH_ELEMENTS`, `EVENT_PATCH_SIGNALS` | `'sigmx-patch-elements'`, `'sigmx-patch-signals'` |

## Node's http module and Express

Node's `http` and Express hand you an `IncomingMessage` and a `ServerResponse` rather than a `Request` and a `Response`. Two small functions bridge them, after which every helper above works unchanged, streams included:

```js
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { html, patchElements, patchSignals, readSignals, SignalsError, sse, sseStream } from 'sigmx/server'

// IncomingMessage → Request
const toRequest = (req) =>
  new Request(new URL(req.url, `http://${req.headers.host}`), {
    method: req.method,
    headers: Object.entries(req.headers).flatMap(([k, v]) => [v].flat().map((x) => [k, x])),
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req),
    duplex: 'half',
  })

// Response → ServerResponse, writing each chunk as it arrives so event streams are not buffered
const send = async (res, response) => {
  res.writeHead(response.status, Object.fromEntries(response.headers))
  if (!response.body) return res.end()
  for await (const chunk of response.body) res.write(chunk)
  res.end()
}

const towns = ['Oxford', 'Banbury', 'Bicester', 'Witney']
const list = (q) => `<ul id="results">${towns.filter((t) => t.toLowerCase().includes(q.toLowerCase())).map((t) => `<li>${t}</li>`).join('')}</ul>`

const routes = {
  // an HTML fragment, morphed into #results
  'GET /search': async (request) => {
    const { q = '' } = await readSignals(request)
    return html(list(String(q)))
  },
  // the same as an event stream: elements and signals in one response
  'GET /search/stream': async (request) => {
    const { q = '' } = await readSignals(request)
    return sse(patchElements(list(String(q))), patchSignals({ searched: String(q) }))
  },
  // a live stream
  'POST /save': async (request) => {
    const signals = await readSignals(request)
    return sseStream(async (stream) => {
      stream.patchSignals({ saving: true })
      await saveSomewhere(signals)
      stream.patchSignals({ saving: false })
    })
  },
}

createServer(async (req, res) => {
  const request = toRequest(req)
  const route = routes[`${request.method} ${new URL(request.url).pathname}`]
  try {
    await send(res, route ? await route(request) : new Response('Not found', { status: 404 }))
  } catch (e) {
    await send(res, e instanceof SignalsError ? e.response() : new Response('Server error', { status: 500 }))
  }
}).listen(3000)
```

The page that calls it:

```html
<div data-signals="{ q: '' }">
  <input type="search" data-bind:q data-on:input__debounce.250ms="@get('/search')">
  <ul id="results"></ul>
</div>
```

In Express, call the same two functions inside a route: `app.get('/search', async (req, res) => send(res, await routes['GET /search'](toRequest(req))))`. Register it before any body-parsing middleware for that route, since `readSignals` reads the body itself.
