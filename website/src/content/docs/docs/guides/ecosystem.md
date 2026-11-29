---
title: "Coming from Alpine or htmx"
description: "The plugins people reach for in Alpine.js, htmx and Datastar, and their sigmx equivalents."
sidebar: { order: 15 }
---

Most of what the Alpine and htmx ecosystems add as plugins or extensions exists here as an opt-in directive or function. Register only what you use. Anything marked "not provided" below is a candidate for a directive of your own; see [Writing plugins](/plugins/writing/).

## Alpine.js

| Alpine | sigmx | notes |
|---|---|---|
| `x-cloak` | [`data-cloak`](/plugins/directives/cloak/) | same CSS rule, `[data-cloak] { display: none !important }` |
| `x-collapse` | [`data-collapse`](/plugins/directives/collapse/) | standalone, no `x-show` needed; `__duration` |
| `x-transition` | [`data-transition`](/plugins/directives/transition/) | fade only; class-based transitions are not provided |
| `x-mask` | [`data-mask`](/plugins/directives/mask/) | `__dynamic` for `x-mask:dynamic` |
| `x-teleport` | [`data-teleport`](/plugins/directives/teleport/) | selector value |
| `x-html` | [`data-html`](/plugins/directives/html/) | |
| `x-intersect` | [`data-on-intersect`](/plugins/directives/on-intersect/) | |
| `x-resize` | [`data-on-resize`](/plugins/directives/on-resize/) | |
| `$persist` | [`data-persist`](/plugins/directives/persist/) | |
| `$dispatch` | [`@dispatch`](/plugins/functions/dispatch/) | |
| `$watch` | [`data-on-signal-patch`](/plugins/directives/on-signal-patch/) | |
| `x-anchor`, `x-sort` | not provided | both wrap a large third-party library; use it directly from a `data-init`, or wrap it in a directive of your own |
| `x-for`, `x-if` | not provided | render on the server and patch; sigmx has no client templating |

## htmx

| htmx | sigmx | notes |
|---|---|---|
| `hx-boost` | [`data-boost`](/plugins/directives/boost/) | whole-document morph with history |
| `hx-confirm` | [`@confirm`](/plugins/functions/confirm/) | `@confirm('…') && @post('/x')` |
| `hx-ext="ws"` | [`@ws`](/plugins/functions/ws/) | messages in event-stream form |
| `hx-ext="sse"` | built in | any `@get` whose response is `text/event-stream` |
| `remove-me` | [`data-remove-me`](/plugins/directives/remove-me/) | |
| `hx-indicator`, loading states | [`data-indicator`](/plugins/directives/indicator/) with `data-show`, `data-class`, `data-attr:disabled` | |
| `hx-trigger="every 2s"` | [`data-on-interval`](/plugins/directives/on-interval/) | |
| `hx-trigger="revealed"` | [`data-on-intersect__once`](/plugins/directives/on-intersect/) | |
| `hx-trigger="keyup changed delay:300ms"` | `data-on:keyup__debounce.300ms` | |
| `hx-swap-oob` | built in | top-level elements in a response morph by id |
| `hx-preserve` | `data-ignore-morph`, `data-preserve-attr` | |
| `hx-push-url`, `hx-replace-url` | [`data-query-string`](/plugins/directives/query-string/), [`data-replace-url`](/plugins/directives/replace-url/) | |
| `hx-sync` | the `abort` request option | |
| `hx-vals`, `hx-headers` | `payload` and `headers` request options | |
| `hx-ext="json-enc"` | default; `contentType: 'form'` for forms | |
| `head-support` | built in | full-document responses morph the head |

## Datastar

Everything in the reference, plus the plugins above. Markup is compatible; see [Migration](/docs/guides/migration/).
