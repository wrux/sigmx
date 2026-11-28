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

The default handler is `console.error`. Errors thrown by an expression are the JavaScript errors themselves (`ReferenceError`, `SyntaxError`, …). Errors raised by sigmx carry a numeric code instead of prose, to keep the client small: the code comes first, followed by the detail that identifies the problem. Errors from plugins are prefixed with the attribute name, so `data-on: 5 required key` means the `on` directive was written without a key. The `info` passed to `onError` names the plugin, element and attribute.

## Error codes

| code | detail | meaning and fix |
|---|---|---|
| `1` | path, when raised by the store | a computed signal was assigned; computeds are read-only, so write to the signals it reads instead |
| `2` | | effect loop: an effect writes a signal it reads, directly or through other effects; read it with `@peek` or restructure |
| `3` | style | `recase` got an unknown style; use `camel`, `kebab`, `snake` or `pascal` (`__case.<style>`) |
| `4` | action name | an `@action(…)` is not registered; add its plugin |
| `5` | rule and part, e.g. `required key`, `forbidden value` | the directive's key or value contract was broken: `required key` needs `:name`, `forbidden value` takes no expression |
| `6` | expression source | the expression is missing from a precompiled table and no fallback compiler was given; rebuild the table or pass a fallback to `precompiled()` |
| `7` | | `cspCompiler()` was called without the page nonce |
| `8` | | the Content-Security-Policy blocked expression compilation; allow the nonce (and the `sigmx` Trusted Types policy) |
| `9` | | a request ran out of retries; this is the reason inside a code `10` |
| `10` | method, URL and reason | a request failed for good (network error, retries exhausted, or a reply that is `application/json` but not JSON); the `sigmx-fetch` `error` event carries the same reason |
| `11` | action name | `@get` (or another request function) was called without a URL |
| `12` | | `contentType: 'form'` found no form: the element is outside one and no `selector` was given (the selector, if any, is in `info`) |
| `13` | mode | `patch-elements` got an insertion mode other than `outer` or `replace` without a `selector` |
| `14` | selector | `data-teleport` found no element matching its selector |
| `15` | the delay | `data-remove-me` could not parse its delay; use `500`, `500ms` or `2s` |
| `16` | | `data-custom-validity` is on an element that is not a form field |
| `17` | the name | `@intl` got a name that is not an `Intl` constructor, such as `NumberFormat` or `DateTimeFormat` |

The build-time tools (`sigmx/server`, `sigmx/vite`, the precompiler and the CLI) do not ship to browsers and keep plain-language messages.

## Requests

Failed requests do not throw into your markup. They emit `sigmx-fetch` with `type: 'error'` and `status` or `message`; the retry policy runs quietly, and a `finished` event follows once it gives up. Listen with `data-on:sigmx-fetch__document="…"` or from JavaScript.
