# @sigmx/emdash

[sigmx](https://github.com/wrux/sigmx) for [EmDash](https://github.com/emdash-cms/emdash) sites. On top of the `@sigmx/astro` client it gives you:

- **Live content.** Pages update while an editor works in the admin: a small native plugin turns EmDash's content hooks into change notices, and `liveContent()` streams fresh markup to the pages that care.
- **Astro components as patches.** Endpoints send the theme's own components (`componentPatch(PostCard, { props })`) and not hand-built HTML strings.
- **Plugin routes that speak sigmx**, despite EmDash buffering them and refusing HTML.
- **No client in the admin.** The client boots on theme pages and stays out of `/_emdash/`.

```bash
npm install sigmx @sigmx/emdash
```

| entry | use it in | what it gives you |
| --- | --- | --- |
| `@sigmx/emdash` | `astro.config.mjs` | the integration: boots the client on theme pages, never on the admin |
| `@sigmx/emdash/server` | Astro endpoints in `src/pages` | `sigmx/server`: `readSignals`, `sse`, `sseStream`, `html`, `json`, the event builders. Long-lived streams work here |
| `@sigmx/emdash/live` | Astro endpoints, plus EmDash's plugin loader | `liveContent()`, `onContentChange()`, `emitContentChange()`, and the runtime of the `sigmx-live` plugin (register it with `sigmxLive()` from `@sigmx/emdash`) |
| `@sigmx/emdash/render` | Astro endpoints and native plugin routes | `componentPatch()`, `componentResponse()`, `renderComponent()`, `createComponentRenderer()` |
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

## Live content

Register the plugin next to your others, then answer an endpoint with `liveContent()`:

```js
// astro.config.mjs
import sigmx, { sigmxLive } from '@sigmx/emdash';

integrations: [react(), emdash({ plugins: [sigmxLive()] }), sigmx({ plugins: 'auto' })],
```

```ts
// src/pages/api/live/posts/[slug].ts
import { liveContent } from '@sigmx/emdash/live';
import { componentPatch } from '@sigmx/emdash/render';
import { getEmDashEntry } from 'emdash';
import PostBody from '../../../../components/PostBody.astro';

export const prerender = false;
export const GET = ({ request, locals, params }) =>
  liveContent({
    request,
    filter: { collection: 'posts', slug: params.slug },
    render: async ({ stream }) => {
      const { entry } = await getEmDashEntry('posts', params.slug);
      stream.send(await componentPatch(PostBody, { props: { post: entry }, request, locals }));
    },
  });
```

```astro
<span data-init="@get('/api/live/posts/night-trains', { reconnect: true })"></span>
<PostBody post={post} />  <!-- its root is <article id="post"> -->
```

The `sigmx-live` plugin hooks `content:afterSave`, `afterPublish`, `afterUnpublish`, `afterDelete`, `afterRestore`, `afterSchedule` and `afterUnschedule`, and announces each as `{ kind, collection, id, slug, at }`. `liveContent()` keeps the response open, filters the notices (`filter` takes `collection`, `id`, `slug` and `kind`, each a value or a list, or a function), gathers the ones that arrive within `debounce` ms (150 by default; one edit fires several hooks) and calls `render({ changes, stream })` once for them. `stream` has the sigmx event builders. Pass `initial: true` to render once as soon as the stream opens. A keep-alive comment goes out every 20 s (`heartbeat`), and the stream stops listening when the visitor leaves.

**Each render reads fresh content.** EmDash caches queries for the life of a request, and a live request lives for minutes. A change notice also arrives inside the editor's request, which may be in preview or edit mode. So `liveContent()` runs every render in a new EmDash request context, copied from the stream's own but without its cache, preview, edit mode or site settings. Saving a draft therefore re-renders the published version, and only a publish shows the new text.

**Re-running a query instead.** When the right markup depends on what the visitor has typed, send a signal and let the page fetch again. The example's index page does this: `stream.patchSignals({ version: Date.now() })` plus `data-effect="$version && @get('/api/search')"`.

`onContentChange(fn)` and `emitContentChange(change)` are the bus itself, for other transports or for changes EmDash does not hook.

**One process only.** The bus lives in memory, so live content works where the site runs as one process: Node with `@astrojs/node`, which is what the EmDash templates use. On Cloudflare Workers, each isolate has its own memory, so an edit reaches only the streams that happen to share its isolate. Carrying notices across isolates would need a Durable Object. The plugin is native: a sandboxed plugin cannot share memory with the site.

## Astro components as patches

```ts
import { componentPatch, componentResponse, renderComponent } from '@sigmx/emdash/render';
import Results from '../../components/Results.astro';

return sse(await componentPatch(Results, { props: { hits }, request, locals }), patchSignals({ stale: false }));
return componentResponse(Results, { props: { hits } }); // a plain HTML response; the client morphs it by id
const html = await renderComponent(Results, { props: { hits } }); // a string, e.g. for stream.patchElements
```

The page and the endpoint render the same component, so the markup lives in one place. The options are `props`, `slots`, `request` and `locals` (pass the endpoint's, so `Astro.url` and `Astro.locals` match the page), `params`, plus the patch options `selector`, `mode`, `id` and `retry`. EmDash's own components, such as `<PortableText>`, render this way too.

Rendering goes through Astro's container API, which Astro still exports as `experimental_AstroContainer`, so a future Astro release may change it. A component rendered on its own brings no scoped `<style>`. Style patched components with utility classes or global CSS, or render them somewhere on the page as well, or import them with `?container`, which prepends their styles. For framework islands (React and others), build a renderer with `createComponentRenderer({ renderers })`. This runs in the site process: in Astro endpoints and native plugin routes, not in sandboxed plugins.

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
