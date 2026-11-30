# sigmx + EmDash

An [EmDash](https://github.com/emdash-cms/emdash) site whose posts live in the CMS, made interactive with [`@sigmx/emdash`](../../sdks/emdash).

- **Live search over CMS posts.** Typing runs `@get('/api/search')`. The Astro endpoint `src/pages/api/search.ts` reads the `q` signal, filters the posts it loads with `getEmDashCollection()`, and sends back the result list and a hit count in one response.
- **A guestbook form backed by a plugin.** `src/plugins/guestbook.ts` is a native EmDash plugin with plugin storage and two `sigmxRoute()` routes. The list loads with `@get` on init, and the form posts its signals with `@post`. EmDash buffers plugin routes and refuses `text/html` from them, so each reply is one batch of sigmx events.
- **A streamed digest.** `@get('/api/digest')` opens an event stream from `src/pages/api/digest.ts`, which appends a row per post and moves the progress bar as it goes. This one has to be an Astro endpoint, because plugin routes cannot stream.

The integration boots sigmx in auto mode (15 directives, 8.1 KB brotli) on the theme's pages and keeps it off the admin under `/_emdash/`.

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

`npm run setup` creates `data.db` from `seed/seed.json` (a `posts` collection and six posts). Then open http://localhost:4321. The admin is at http://localhost:4321/_emdash/admin; in dev, the "Dev bypass" link the server prints signs you in without a passkey. Posts you edit there show up in the search.

For a production build, run `npm run build`, then `npm start`.

`@sigmx/emdash` is not on npm yet, so `package.json` installs it from `../../sdks/emdash`. `.npmrc` sets `install-links`, which installs a packed copy and not a symlink, so the site has one copy of `emdash` and `astro`. After changing the SDK, rebuild it (`npm --prefix ../../sdks/emdash run build`), delete `node_modules/@sigmx/emdash`, and run `npm install` again: npm reuses the packed copy otherwise.
