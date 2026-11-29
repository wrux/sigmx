---
title: "Error handling"
description: "What happens when an expression throws, and how to observe it."
sidebar: { order: 9 }
---

Every attribute mounts inside its own error boundary. A syntax error, a thrown exception in an event handler, or an effect that fails is reported and the rest of the page keeps mounting and reacting.

```ts
createSigmx({
  plugins,
  onError: (error, { plugin, el, attr }) => {
    console.warn(`${attr} on`, el, error)
    telemetry.capture(error, { plugin })
  },
})
```

The default handler is `console.error`. Errors thrown by an expression are the JavaScript errors themselves (`ReferenceError`, `SyntaxError`, …). Errors raised by sigmx carry a numeric code instead of a sentence, to keep the client small; the code is meant to be looked up, usually by a language model, in the table below. The `info` passed to `onError` names the plugin, element and attribute, which together with the code say what went wrong and where.

## Reading an error

| message | thrown by | example |
|---|---|---|
| `<prefix><plugin>: <code>` | a directive or function, while mounting or running | `data-on: 5`: the `on` directive's key or value contract was broken |
| `<code>` | the kernel, the store, the expression compiler or the request client | `1`: a computed was assigned |

The prefix is the first of the instance's attribute prefixes (`data-` unless you changed it). The same table is published as [`/errors.json`](/errors.json) (`{ "codes": { "5": "…" } }`) and at the top of [`/llms.txt`](/llms.txt); see [docs for language models](/docs/project/llms/).

## Error codes

| code | meaning and fix |
|---|---|
| `1` | a computed signal was assigned; computeds are read-only, so write to the signals it reads instead |
| `2` | effect loop: an effect writes a signal it reads, directly or through other effects; read it with `@peek` or restructure |
| `3` | `recase` got an unknown style; use `camel`, `kebab`, `snake` or `pascal` (`__case.<style>`) |
| `4` | an `@action(…)` is not registered; add its plugin |
| `5` | the directive's key or value contract was broken: it needs a key (`:name`) or a value it was not given, or was given one it does not take; the attribute in `info` shows which |
| `6` | the expression is missing from a precompiled table and no fallback compiler was given; rebuild the table or pass a fallback to `precompiled()` |
| `7` | `cspCompiler()` was called without the page nonce |
| `8` | the Content-Security-Policy blocked expression compilation; allow the nonce (and the `sigmx` Trusted Types policy) |
| `9` | a request ran out of retries. Never thrown to you: it is the `message` of the `sigmx-fetch` `error` event that comes just before the code `10` |
| `10` | a request failed for good: retries exhausted after network errors or a stream that kept failing, or a reply that is `application/json` but not JSON. The request's promise rejects with `data-<attribute>: 10` and `onError` receives it; the reason is on the `sigmx-fetch` `error` event before it, as `message`. A 4xx or 5xx reply alone does not cause it (see Requests below) |
| `11` | `@get` (or another request function) was called without a URL |
| `12` | `contentType: 'form'` found no form: the element is outside one and no `selector` was given (the selector, if any, is in `info`) |
| `13` | `patch-elements` got an insertion mode other than `outer` or `replace` without a `selector` |
| `14` | `data-teleport` found no element matching its selector |
| `15` | retired: `data-remove-me` no longer rejects a value that is not a delay (it removes the element at once) |
| `16` | `data-custom-validity` is on an element that is not a form field |
| `17` | `@intl` got a name that is not an `Intl` constructor, such as `NumberFormat` or `DateTimeFormat` |

The server and build tools (`sigmx/server`, `sigmx/vite`, the precompiler and the CLI) do not ship to browsers and keep plain-language messages.

## Requests

A request never throws into your markup synchronously; everything it does is reported as a `sigmx-fetch` event on `document` with `type` `started`, `error` or `finished` (see [DOM events](/docs/api/events/)).

| what happened | `sigmx-fetch` events | the promise from `@get(…)` | `onError` |
|---|---|---|---|
| a 2xx reply | `started`, `finished` | resolves with `{ url, status, redirected }` | not called |
| a 4xx or 5xx reply | `started`, `error` with `status`, `finished` | resolves with that `status`; the body is not applied | not called |
| the same with `retry: { onStatusError: true }` | `error` with `status` per attempt; once retries run out, `error` with `message: '9'`, `finished` | rejects with code `10` once retries run out | called with the `10` |
| a network error | nothing while it retries (5 more attempts by default, waiting 1 s, 2 s, 4 s… up to 30 s); then `error` with `message: '9'`, `finished` | rejects with code `10` once retries run out | called with the `10` |
| aborted (a newer request to the same URL, or the element was removed) | `finished` | resolves | not called |

Listen with `data-on:sigmx-fetch__document="evt.detail.type === 'error' && …"` or from JavaScript, and use `.then()`/`.catch()` on the call when one element needs to react: `data-on:click="@post('/save').catch(() => $failed = true)"`.
