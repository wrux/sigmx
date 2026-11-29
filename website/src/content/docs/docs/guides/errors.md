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
| `9` | a request ran out of retries; this is the reason inside a code `10` |
| `10` | a request failed for good (network error, retries exhausted, or a reply that is `application/json` but not JSON); the reason is on the `sigmx-fetch` `error` event, as `message` or `status` |
| `11` | `@get` (or another request function) was called without a URL |
| `12` | `contentType: 'form'` found no form: the element is outside one and no `selector` was given (the selector, if any, is in `info`) |
| `13` | `patch-elements` got an insertion mode other than `outer` or `replace` without a `selector` |
| `14` | `data-teleport` found no element matching its selector |
| `15` | retired: `data-remove-me` no longer rejects a value that is not a delay (it removes the element at once) |
| `16` | `data-custom-validity` is on an element that is not a form field |
| `17` | `@intl` got a name that is not an `Intl` constructor, such as `NumberFormat` or `DateTimeFormat` |

The build-time tools (`sigmx/server`, `sigmx/vite`, the precompiler and the CLI) do not ship to browsers and keep plain-language messages.

## Requests

Failed requests do not throw into your markup. They emit `sigmx-fetch` with `type: 'error'` and `status` or `message`; the retry policy runs quietly, and a `finished` event follows once it gives up. Listen with `data-on:sigmx-fetch__document="…"` or from JavaScript.
