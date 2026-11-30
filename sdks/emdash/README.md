# @sigmx/emdash

[sigmx](https://github.com/wrux/sigmx) for [EmDash](https://github.com/emdash-cms/emdash) sites. An EmDash site is an Astro site, so this package is `@sigmx/astro` with EmDash's two extra surfaces in mind: the admin under `/_emdash/`, and plugin routes.

```bash
npm install sigmx @sigmx/emdash
```

| entry | use it in | what it gives you |
| --- | --- | --- |
| `@sigmx/emdash` | `astro.config.mjs` | the integration: boots the client on theme pages, never on the admin |
| `@sigmx/emdash/server` | Astro endpoints in `src/pages` | `sigmx/server`: `readSignals`, `sse`, `sseStream`, `html`, `json`, the event builders. Long-lived streams work here |
| `@sigmx/emdash/plugin` | native or sandboxed plugin routes | `sigmxRoute()`, `readRouteSignals()`, `pluginEvents()` / `pluginHtml()` / `pluginSignals()`, `pluginRouteUrl()`, `CSRF_HEADERS`. Imports only `sigmx/server` and `emdash/plugin`, so it bundles into a sandboxed plugin |
| `@sigmx/emdash/client` | a custom client entrypoint | the runtime, plugins and presets |

## The client

```js
// astro.config.mjs
import react from '@astrojs/react';
import sigmx from '@sigmx/emdash';
import emdash from 'emdash/astro';

export default defineConfig({
  integrations: [react(), emdash({ /* database, storage, plugins */ }), sigmx({ plugins: 'auto' })],
});
```

It takes every `@sigmx/astro` option (`plugins: 'all' | 'minimal' | 'auto' | [...]`, `auto`, `precompile`, `prefix`, `eventPrefix`, `expose`, `inject`, `entrypoint`) plus `exclude`: the path prefixes where the client must not boot, `['/_emdash/']` by default. Astro injects page scripts into EmDash's admin too, so without it the React admin would load and scan sigmx. The page script is a 0.2 KB guard that imports the real boot module off the excluded paths; pass `exclude: []` to inject the boot script directly, exactly as `@sigmx/astro` does.

Auto mode scans `src/`, which is where an EmDash theme's templates live, so the bundle holds only the directives your theme uses.

## Astro endpoints: everything, streams included

Theme routes are ordinary Astro endpoints, so all of `sigmx/server` works, `sseStream` included:

```ts
// src/pages/api/search.ts
import { patchElements, patchSignals, readSignals, sse } from '@sigmx/emdash/server';
import { getEmDashCollection } from 'emdash';

export const prerender = false;
export const GET = async ({ request }) => {
  const { q = '' } = await readSignals(request);
  const { entries } = await getEmDashCollection('posts');
  const hits = entries.filter((p) => p.data.title.toLowerCase().includes(String(q).toLowerCase()));
  return sse(patchElements(renderList(hits)), patchSignals({ stale: false }));
};
```

## Plugin routes

A plugin route (`/_emdash/api/plugins/<id>/<route>`) does not return a `Response`, and EmDash is strict about what it lets through:

- a JSON route's result is wrapped in `{ success, data }`;
- a raw route returns `pluginResponse()`, which EmDash buffers (up to 8 MiB), strips of every header outside a short allowlist (`sigmx-selector`, `sigmx-mode` and `sigmx-only-if-missing` are dropped), and refuses outright when its type is `text/html`, JavaScript, CSS, SVG or XML.

`text/event-stream` is allowed, and a sigmx event carries HTML and signals inside it. So the plugin helpers answer every request with one batch of events: HTML goes out as a patch-elements event (with its `selector` and `mode` inside), signals as a patch-signals event.

```ts
import { patchElements, patchSignals, sigmxRoute } from '@sigmx/emdash/plugin';
import { definePlugin } from 'emdash';

export function createPlugin() {
  return definePlugin({
    id: 'guestbook',
    version: '0.1.0',
    storage: { entries: { indexes: ['createdAt'] } },
    routes: {
      sign: sigmxRoute({
        public: true,
        methods: ['POST'],
        handler: async ({ signals, ctx }) => {
          await ctx.storage.entries.put(crypto.randomUUID(), { ...signals, createdAt: new Date().toISOString() });
          return [patchElements(await renderEntries(ctx)), patchSignals({ name: '', message: '' })];
        },
      }),
    },
  });
}
```

```astro
<form data-on:submit="@post('/_emdash/api/plugins/guestbook/sign')">…</form>
```

`sigmxRoute(options)` returns a route definition with `response: 'raw'`. It reads the signals from the route's `input` (the `sigmx` query parameter on GET and DELETE, the JSON body otherwise, or a declared `text` or `form-data` body), validates them with `schema` if you pass a [Standard Schema](https://standardschema.dev) validator (a bad payload gets a 400, an invalid one a 422, as JSON), and calls `handler({ signals, ctx, route, isRequest })`. The handler returns an event, a list of events, or its own `pluginResponse()`. The same handler runs in a native plugin, where EmDash calls it with one context, and a sandboxed one, where it gets the route context and then the plugin context. Other options (`methods`, `public`, `permission`, `cacheControl`, `request`) pass through to EmDash.

Lower level, for routes you write by hand: `readRouteSignals(input, schema?)`, `pluginEvents(...events)`, `pluginHtml(html, { selector, mode })`, `pluginSignals(signals)`, `pluginError(status, message)`.

### Private routes and CSRF

A route without `public: true` needs a signed-in user and, for cookie auth, the `X-EmDash-Request: 1` header on every method. sigmx sends any header you give it:

```html
<button data-on:click="@post('/_emdash/api/plugins/notes/save', { headers: { 'X-EmDash-Request': '1' } })">Save</button>
```

`CSRF_HEADERS` holds that object for server-rendered markup. Public routes accept same-origin requests without it.

## What a plugin route cannot do

- **Stream.** The response is buffered, so `sseStream` patches arrive all at once when the handler returns. Put long-lived streams (progress, live updates) in an Astro endpoint in the site, which can read the same content through `getEmDashCollection()`.
- **Send `text/html` or `application/json` that sigmx applies directly.** Use events, as above.
- **Inject the client.** A sandboxed plugin cannot add scripts to public pages at all, and a native plugin can only through the `page:fragments` hook, which renders only where the theme includes `<EmDashHead>` / `<EmDashBodyEnd>`. Load the client from the site's Astro config with this integration instead.
- **Run long.** Sandboxed routes have a 30 s wall-time limit, and on Cloudflare 50 ms CPU and 30 subrequests per call.

## Licence

MIT
