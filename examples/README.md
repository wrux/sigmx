# Examples

Standalone projects that install `sigmx`, `@sigmx/astro` and `@sigmx/hono` from npm, the way a user would. Each one is styled with Tailwind and shows the same handful of ideas against a different stack: signals in markup, HTML from the server morphed into the page, and a streamed response. Every example ships a client bundle with only the plugins it uses; the full 50-plugin script-tag build is 12.7 KB Brotli. See the [example measurements](../website/src/content/docs/docs/tooling/bundle-sizes.mdx) for details.

| directory            | shows                                                                                                                                                                                                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`vite`](vite)       | Vite with `sigmxAuto()` from `sigmx/vite`, a custom directive picked up by auto mode, and a dev and preview server endpoint returning HTML                                                                                                                                                                           |
| [`express`](express) | Express 5 with a Vite build step that bundles only the plugins `index.html` and `server.js` use (`sigmxAuto()` from `sigmx/vite`, 10.6 KB brotli), served from `public/`; HTML from GET and POST, a urlencoded form, and a streamed progress endpoint using `sseStream`                        |
| [`hono`](hono)       | Hono with the `@sigmx/hono` middleware: `c.var.sigmx.signals()`, `events()` and `stream()` in the handlers, pages and partials rendered with Hono JSX (run by `tsx`), the client bundled by Vite in auto mode and served by `serveClient({ path })` (10.6 KB brotli); the server code also runs on Bun, Deno or Cloudflare Workers                      |
| [`astro`](astro)     | `@sigmx/astro` in auto mode with precompiled expressions and no runtime compiler (`precompile: { fallback: false }`, 10.0 KB brotli plus a 0.3 KB per-page expression table), a plain HTML endpoint that morphs a list, and a streamed progress endpoint                                                                                          |
| [`emdash`](emdash)   | An EmDash CMS site with `@sigmx/emdash` (from `sdks/emdash`, not yet on npm): post pages and a search list that update live while you edit in the admin (`liveContent()` and the `sigmx-live` plugin), endpoints that send the theme's own Astro components as patches (`componentPatch()`), a guestbook form posting to a native plugin route built with `sigmxRoute()`, and a streamed digest; the client boots in auto mode on the theme's pages and stays off the admin |

```bash
cd examples/vite && npm install && npm run dev     # http://localhost:5173
cd examples/express && npm install && npm run dev  # http://localhost:3000
cd examples/hono && npm install && npm run dev     # http://localhost:3001
cd examples/astro && npm install && npm run dev    # http://localhost:4321
cd examples/emdash && npm install && npm run setup && npm run dev  # http://localhost:4321, Node 22.16+
```
