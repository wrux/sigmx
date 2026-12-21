<p align="center">
  <a href="https://sigmx.dev"><img src=".github/banner.png" alt="sigmx: it’s just HTML. Your server streams HTML, sigmx morphs it in, and signals handle the rest, from a 4.3 KB core." width="100%"></a>
</p>

<p align="center">
  <a href="https://github.com/wrux/sigmx/actions/workflows/ci.yml"><img src="https://github.com/wrux/sigmx/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/sigmx"><img src="https://img.shields.io/npm/v/sigmx?color=d7ff00&labelColor=0b0d0d" alt="npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-d7ff00?labelColor=0b0d0d" alt="MIT licence"></a>
</p>

<p align="center">
  <a href="https://sigmx.dev/docs/">Docs</a> ·
  <a href="https://sigmx.dev/plugins/">Plugins</a> ·
  <a href="https://sigmx.dev/registry/">Registry</a> ·
  <a href="https://sigmx.dev/ui/">UI components</a> ·
  <a href="https://sigmx.dev/examples/">Examples</a> ·
  <a href="https://www.npmjs.com/package/sigmx">npm</a>
</p>

---

Your server renders HTML, as it always has. The browser asks for more of it with `@get` and `@post`, and sigmx morphs the response into the page without losing focus, typed input or scroll position. Client state lives in signals declared in markup; binding, computed values and effects keep the page in step; and when one request should keep delivering, the same call reads a stream of patches.

Everything beyond the **4.3 KB** core is a plugin, and the build reads your markup and ships only the ones it uses.

```html
<div data-signals="{ count: 0, name: '' }">
  <input data-bind:name placeholder="Your name" />
  <p data-show="$name">Hello, <span data-text="$name"></span>!</p>
  <button data-on:click="$count++">Clicked <b data-text="$count"></b> times</button>
  <button data-on:click="@post('/save')" data-indicator:saving data-attr:disabled="$saving">Save</button>
</div>
```

> **Status: an experiment, nearly 1.0.** sigmx is a personal exploration of what a hypermedia framework looks like when it starts from a tiny, plugin-based core and lets the build do the heavy lifting. It draws on [htmx](https://htmx.org) (the server sends HTML, the browser swaps it in), [Alpine.js](https://alpinejs.dev) (declarative attributes with a little reactivity) and [Datastar](https://data-star.dev) (which fused the two, and whose attribute syntax sigmx keeps). The code is original, the public surface follows semantic versioning, and it has not yet run in production. Try it, break it, and [open an issue](https://github.com/wrux/sigmx/issues) with what you find.

## Why sigmx

- **Tiny.** Just 10.2 KB Brotli for the default standalone build with 40 plugins; auto mode can shrink your bundle further by including only the plugins your markup uses. The full 50-plugin build is 10.8 KB. Zero runtime dependencies.
- **Server-driven.** Return HTML from any endpoint and it is morphed in by id. Return JSON to merge signals, or an event stream to push many patches over one request, with `Last-Event-ID` reconnects.
- **Reactive where it matters.** Signals declared in markup; `bind`, `show`, `class`, computed values and effects. No component model, no virtual DOM.
- **The build decides what ships.** Auto mode scans your source and bundles only the plugins it finds. Precompilation turns every expression into a function at build time, so the browser never calls `new Function` and a strict CSP needs no exceptions.
- **Batteries included.** The Alpine plugins (`collapse`, `mask`, `teleport`…) and htmx extensions (`boost`, `ws`, `remove-me`…) people bolt on are built in.
- **Made to be extended.** Directives, functions and server-event handlers are plain objects made with three helpers, and yours are scanned, precompiled and torn down like the built-ins.
- **Datastar-compatible markup.** Existing Datastar templates run unchanged.

## Install

```bash
npm install sigmx
```

```ts
import { createSigmx } from 'sigmx';
import { essentials } from 'sigmx/presets/essentials';

createSigmx({ plugins: essentials });
```

Or pick plugins by hand (`sigmx/plugins` is tree-shakeable), use the `minimal` or `all` preset, let [auto mode](https://sigmx.dev/docs/tooling/auto-mode/) choose, or drop in the script-tag build:

```html
<script type="module" src="/sigmx.standalone.js"></script>
```

This default script includes 40 plugins. To serve all 50 in one file, use `dist/sigmx.standalone.all.js`; every plugin is also available through `sigmx/plugins` and `sigmx/presets/all`.

| your stack | |
| --- | --- |
| **Astro** | `npm install sigmx @sigmx/astro`, add `sigmx()` to the integrations ([sdks/astro](sdks/astro)) |
| **EmDash** | `npm install sigmx @sigmx/emdash`: the client on theme pages, Astro components as patches, pages that update live while content is edited, and EmDash plugin routes ([sdks/emdash](sdks/emdash)) |
| **Hono** | `npm install sigmx @sigmx/hono`; `app.use(sigmx())` gives every handler `c.var.sigmx` ([sdks/hono](sdks/hono)) |
| **Rust** | the `sigmx` crate for axum and Cloudflare Workers, with the client embedded ([sdks/rust](sdks/rust)) |
| **Anything else** | `sigmx/server` has the event builders, responses, streams and signal reading as plain Fetch-API code |

## How it works

Attributes are `data-<plugin>[:key][__modifier.arg]="expression"`, and expressions are plain JavaScript in which `$name` is a signal and `@name()` a function:

```html
<button data-on:click__debounce.300ms="@get('/search')">Search</button>
<li data-class:active="$page === 3"></li>
<input data-bind:user.email />
```

State is one JSON-like store addressed by dotted paths. Requests send it (minus `_`-prefixed paths) and apply whatever comes back, by content type:

| the server returns | sigmx does |
| --- | --- |
| `text/html` | morphs it in: top-level elements by `id`, or a target named in the `sigmx-selector` and `sigmx-mode` headers |
| `application/json` | merges it into the signals |
| `text/event-stream` | applies each event as it arrives: `patch-elements`, `patch-signals`, or your own handlers |

The everyday case is the first row: render a partial with the templating you already use and return it. The morph keeps every element whose id appears on both sides, so a re-rendered form keeps what the user typed. Streams are for progress, chat and dashboards:

```
event: sigmx-patch-signals
data: signals {"progress": 40}

event: sigmx-patch-elements
data: selector #log
data: mode append
data: elements <li>Validating…</li>
```

Nothing on the server needs JavaScript: any language that can write an HTTP response speaks sigmx. The SDKs only save you the formatting.

## The build

The runtime stays small because choosing plugins and compiling expressions happens at build time. Like a CSS framework scanning for class names, sigmx scans your source for the directives and functions you use:

```bash
npx sigmx scan src --out src/sigmx-plugins.js
```

The same scanner is a Vite plugin for any framework (`sigmxAuto` from `sigmx/vite`), an option of the Astro integration (`plugins: 'auto'`) and part of the Rust crate. [Precompilation](https://sigmx.dev/docs/tooling/precompiled-expressions/) ships every expression as a real function; with Astro, each page gets a table of only its own expressions.

## Plugins

| | |
| --- | --- |
| **State** | `signals` `computed` `effect` `ref` `json-signals` |
| **Rendering** | `text` `show` `class` `style` `attr` `html` `cloak` |
| **Events** | `on` `init` `on-interval` `on-intersect` `on-signal-patch` `on-resize` `on-raf` `match-media` |
| **Forms** | `bind` `indicator` `custom-validity` `mask` |
| **Navigation and storage** | `boost` `replace-url` `query-string` `persist` |
| **Motion** | `transition` `animate` `collapse` `scroll-into-view` |
| **DOM** | `teleport` `remove-me` |
| **Functions** | `@get` `@post` `@put` `@patch` `@delete` `@ws` `@peek` `@setAll` `@toggleAll` `@clipboard` `@confirm` `@dispatch` `@intl` `@fit` |

Every plugin has [a page](https://sigmx.dev/plugins/) with a live example and its measured size.

## Beyond the core

- **[Registry](https://sigmx.dev/registry/)**: plugins you copy into your project with `npx sigmx add` and then own: disclosure (with full keyboard control), dialog, scroll lock, scrollspy, stickfit, announce, focus, location and track.
- **[UI components](https://sigmx.dev/ui/)**: dialogs, sheets, menus, selects, comboboxes, chips, tabs, accordions and toasts, built from HTML, Tailwind classes and sigmx attributes, each as HTML, Astro and Twig, with the plugins it needs listed.
- **[Example apps](https://sigmx.dev/examples/)**: an inbox, a kanban board, a customer admin, a streaming chat agent, a live dashboard, a checkout and a social feed, each with its server code beside it.

## Writing a plugin

```ts
import { attribute } from 'sigmx';

export const upper = attribute({
  name: 'upper',
  value: 'required',
  mount({ el, evaluate, effect }) {
    effect(() => {
      el.textContent = String(evaluate()).toUpperCase();
    });
  },
});
```

Plugins are plain objects; nothing registers on import. The mount context gives you `evaluate`, `effect`, `listen`, `cleanup`, the store and the runtime, and everything registered through it is torn down when the element goes away. Functions and server-event handlers work the same way with `action()` and `handler()`; see [Writing plugins](https://sigmx.dev/plugins/writing/).

## Sizes

Brotli, measured from the real source by `npm run size` and `npm run compare`:

| | brotli |
| --- | ---: |
| **sigmx** core | **4.3 KB** |
| **sigmx** core, precompiled expressions | **3.6 KB** |
| **sigmx** essentials (state, rendering, forms, requests, morph) | **8.7 KB** |
| **sigmx** compact standalone, 40 plugins | **10.2 KB** |
| **sigmx** everything, 50 plugins | **10.8 KB** |
| Datastar 1.0.3 | 11.8 KB |
| htmx 4.0.2 | 11.8 KB |
| Alpine.js 3.17.6 | 17.6 KB |

## For language models

The docs are published as Markdown for agents to read: [`sigmx.dev/llms.txt`](https://sigmx.dev/llms.txt) is the index (citation facts, every error code, a link per page), [`llms-small.txt`](https://sigmx.dev/llms-small.txt) holds the docs and plugin reference in one file, [`llms-full.txt`](https://sigmx.dev/llms-full.txt) adds the full source of every example, and any page is available as Markdown by swapping its trailing slash for `.md`. Runtime errors are numeric codes (`data-on: 5`), looked up in [`errors.json`](https://sigmx.dev/errors.json). Citation metadata is in [`CITATION.cff`](CITATION.cff).

## Repository

```
src/kernel/     reactive graph, store, expression compiler, runtime, scanner, precompiler (DOM-free core)
src/plugins/    directives, functions, server-event handlers, the morph
src/presets/    minimal, essentials, all
src/server.ts   sigmx/server: event builders, sse/html/json responses, readSignals
src/vite.ts     sigmx/vite: auto mode and precompilation; src/cli.ts is `npx sigmx`
registry/       plugins for `npx sigmx add`
sdks/           @sigmx/astro, @sigmx/emdash, @sigmx/hono and the Rust crate
examples/       standalone Vite, Express, Hono, Astro and EmDash projects
website/        sigmx.dev: docs, UI components and example apps (Astro, Tailwind)
tests/          unit (node:test), dom (happy-dom) and browser (Playwright) suites
```

```bash
npm install
npm test              # build, then unit and happy-dom tests for every plugin
npm run test:browser  # Playwright: transitions, observers, WebSocket, the standalone build
npm run lint          # Biome
npm run size          # bundle sizes for representative plugin sets
cd website && pnpm install && pnpm dev  # the docs site
```

Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Open an issue first for anything larger than a fix.

## Licence

[MIT](LICENSE). sigmx is an independent implementation: its attribute syntax is compatible with Datastar's public API so that markup can be migrated, and it contains no Datastar code.
