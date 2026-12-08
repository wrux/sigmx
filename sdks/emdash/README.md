# @sigmx/emdash

[sigmx](https://github.com/wrux/sigmx) for [EmDash](https://github.com/emdash-cms/emdash) sites:

- **The client** on the theme's pages, kept out of the admin.
- **Astro components as patches**, so endpoints send the theme's own components.
- **Live content**: pages that update while an editor works in the admin.
- **Plugin routes**, native or sandboxed, that answer sigmx requests.

Full guide: [sigmx.dev/docs/sdks/emdash](https://sigmx.dev/docs/sdks/emdash/). A site using every part: [`examples/emdash`](../../examples/emdash).

```bash
npm install sigmx @sigmx/emdash
```

```js
// astro.config.mjs
import sigmx, { sigmxLive } from '@sigmx/emdash';

integrations: [react(), emdash({ database, plugins: [sigmxLive()] }), sigmx({ plugins: 'auto' })],
```

| entry | use it in | exports |
| --- | --- | --- |
| `@sigmx/emdash` | `astro.config.mjs` | the integration (every `@sigmx/astro` option, plus `exclude`, default `['/_emdash/']`), `sigmxLive()` |
| `@sigmx/emdash/render` | Astro endpoints, native plugin routes | `componentPatch()`, `componentResponse()`, `renderComponent()`, `createComponentRenderer()` |
| `@sigmx/emdash/live` | Astro endpoints; EmDash loads it as the `sigmx-live` plugin | `liveContent()`, `onContentChange()`, `emitContentChange()`, `matchesChange()` |
| `@sigmx/emdash/plugin` | native and sandboxed plugin routes | `sigmxRoute()`, `readRouteSignals()`, `pluginEvents()`, `pluginHtml()`, `pluginSignals()`, `pluginError()`, `pluginRouteUrl()`, `CSRF_HEADERS` |
| `@sigmx/emdash/server` | Astro endpoints | `sigmx/server` |
| `@sigmx/emdash/client` | a custom client entrypoint | the runtime, plugins and presets |

## Components as patches

```ts
import { componentPatch } from '@sigmx/emdash/render';
import Results from '../../components/Results.astro';

return sse(await componentPatch(Results, { props: { posts }, request, locals }), patchSignals({ stale: false }));
```

This uses Astro's container API, which Astro still exports as `experimental_AstroContainer`.

## Live content

```ts
// src/pages/api/live/posts/[slug].ts
import { liveContent } from '@sigmx/emdash/live';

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

```html
<span data-init="@get('/api/live/posts/night-trains', { reconnect: true })"></span>
```

Every render runs in a fresh EmDash request context. So it reads what a visitor would see now: not the stream's cached queries, and not the editor's draft. The change bus is in memory, so live content works where the site is one process (Node). On Cloudflare Workers it reaches only streams in the same isolate.

## Plugin routes

EmDash buffers plugin routes, strips `sigmx-*` headers and refuses `text/html` from them. `sigmxRoute()` therefore answers with one batch of sigmx events, which EmDash allows. The same handler runs in native and sandboxed plugins.

```ts
routes: {
  sign: sigmxRoute({
    public: true,
    methods: ['POST'],
    schema, // optional Standard Schema validator; invalid signals get a 422
    handler: async ({ signals, ctx }) => [patchElements(await renderList(ctx)), patchSignals({ name: '' })],
  }),
}
```

Private routes need the `X-EmDash-Request: 1` header (`CSRF_HEADERS`). Plugin routes cannot stream; put streams in Astro endpoints.

## Tests

- `npm test` runs the unit tests (Node).
- `npm run test:sandbox` builds a sandboxed plugin from `@sigmx/emdash/plugin` with EmDash's CLI. It then runs it through EmDash's production sandbox runner and route dispatcher (`@emdash-cms/plugin-test`). It needs Node 22.16 or later.

## Licence

MIT
