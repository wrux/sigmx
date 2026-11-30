# sigmx + EmDash

An [EmDash](https://github.com/emdash-cms/emdash) site whose posts live in the CMS, made interactive with [`@sigmx/emdash`](../../sdks/emdash).

- **Live content.** Open a post, then edit and publish it in the admin: the open page morphs the new version in within a moment, and no reload is needed. `sigmxLive()` in `astro.config.mjs` registers the plugin that hears EmDash's content hooks. `src/pages/api/live/posts/[slug].ts` answers with `liveContent()`, which renders `<PostBody>` again on every change to that post. Saving a draft re-renders the published version, so drafts never leak.
- **Live search over CMS posts.** Typing runs `@get('/api/search')`, which filters the posts loaded with `getEmDashCollection()` and sends back the same `<Results>` component the page rendered, through `componentPatch()`. The index page also keeps `/api/live/posts` open. When any post changes, the stream bumps a `$version` signal, and `data-effect` re-runs the visitor's current search.
- **A streamed digest.** `@get('/api/digest')` opens an event stream that appends a `<DigestRow>` per post and moves the progress bar as it goes.
- **A guestbook form backed by a plugin.** `src/plugins/guestbook.ts` is a native EmDash plugin with plugin storage and two `sigmxRoute()` routes. The list loads with `@get` on init, and the form posts its signals with `@post`. EmDash buffers plugin routes and refuses `text/html` from them, so each reply is one batch of sigmx events.

The integration boots sigmx in auto mode (16 directives, about 8 KB brotli) on the theme's pages and keeps it off the admin under `/_emdash/`.

## Run it

EmDash needs Node 22.16 or later (or 23.11+), for `node:sqlite`. `.node-version` asks for 24.

```bash
cd examples/emdash
npm install
```

```bash
npm run setup
```

```bash
npm run dev
```

`npm run setup` creates `data.db` from `seed/seed.json` (a `posts` collection and six posts). Then open http://localhost:4321. The admin is at http://localhost:4321/_emdash/admin; in dev, the "Dev bypass" link the server prints signs you in without a passkey. Edit a post there (sign in with the dev bypass) with the post open in another tab, then publish: the open tab updates live.

For a production build, run `npm run build`, then `npm start`.

`npm run typecheck` runs `astro check`, which needs TypeScript 6 because it doesn't support TypeScript 7 yet. `npm run test:e2e` is the end-to-end test. It seeds a throwaway database, starts `astro dev`, and checks the search, the plugin routes and the streamed digest. It also edits posts through the admin API (signed in with the dev bypass) and checks that the open live streams receive the published version and never a draft. It leaves `data.db` alone. The docs for everything used here are at [sigmx.dev/docs/sdks/emdash](https://sigmx.dev/docs/sdks/emdash/).

`@sigmx/emdash` is not on npm yet, so `package.json` installs it from `../../sdks/emdash`. `.npmrc` sets `install-links`, which installs a packed copy and not a symlink, so the site has one copy of `emdash` and `astro`. After changing the SDK, rebuild it (`npm --prefix ../../sdks/emdash run build`), delete `node_modules/@sigmx/emdash`, and run `npm install` again: npm reuses the packed copy otherwise.
