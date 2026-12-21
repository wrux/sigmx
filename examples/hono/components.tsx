import type { FC, PropsWithChildren } from 'hono/jsx';
import { styles } from './styles.js';

export const towns = ['Bath', 'Bristol', 'Cardiff', 'Exeter', 'Oxford'];

const markPath =
  'M77.77 0L77.77 35.87L20.12 72.96L62 94.31L62 125.89L7.1 97.9A13 13 0 0 1 0 86.32L0 57.14A13 13 0 0 1 5.97 46.2ZM81.44 152.44L81.44 116.58L139.09 79.48L97.21 58.13L97.21 26.55L152.11 54.54A13 13 0 0 1 159.2 66.12L159.2 95.31A13 13 0 0 1 153.24 106.24Z';

// Hono's JSX types only allow `text/css` on <style>; the browser build compiles `text/tailwindcss` blocks.
const tailwindStyle: Record<string, string> = { type: 'text/tailwindcss' };

export const Layout: FC<PropsWithChildren<{ title: string }>> = ({ title, children }) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      <link rel="preconnect" href="https://api.fontshare.com" />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700,900&display=swap" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&display=swap" />
      {/* Tailwind's browser build keeps the styling free of a build step; use the CLI or a bundler plugin in production. */}
      <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
      <style {...tailwindStyle} dangerouslySetInnerHTML={{ __html: styles }} />
    </head>
    <body>
      <main class="mx-auto grid max-w-2xl gap-6 px-[min(1rem,4vw)] py-10">{children}</main>
      <script type="module" src="/sigmx.js"></script>
    </body>
  </html>
);

export const Towns: FC<{ q?: string }> = ({ q = '' }) => {
  const matches = towns.filter((t) => t.toLowerCase().includes(q.toLowerCase()));
  return (
    <ul id="towns" aria-label="Towns" aria-live="polite" class="list" data-class="{ 'opacity-40': $stale }">
      {matches.length ? matches.map((t) => <li>{t}</li>) : <li class="text-muted">No towns match.</li>}
    </ul>
  );
};

export const Greeting: FC<{ name?: string }> = ({ name }) => (
  <p id="greeting" class="ok">
    Hello {name || 'stranger'}, from Hono at {new Date().toLocaleTimeString()}.
  </p>
);

export const Subscribed: FC<{ email: string; ok: boolean }> = ({ email, ok }) =>
  ok ? (
    <div id="subscribe" class="ok">
      Thanks, {email} is on the list.
    </div>
  ) : (
    <div id="subscribe" class="bad">
      That does not look like an email address.
    </div>
  );

const CardHead: FC<{ title: string; tag: string }> = ({ title, tag }) => (
  <div class="card-head">
    <h2>{title}</h2>
    <span class="tag">{tag}</span>
  </div>
);

// JSX attribute names cannot contain dots, so modifiers with arguments are spread from an object.
// Valueless attributes are written as `attr=""`: Hono renders a bare boolean prop as `attr="true"`.
const debouncedSearch = { 'data-on:input__debounce.200ms': "@get('/api/towns')" };

export const Home: FC = () => (
  <>
    <header class="grid gap-8 pb-2">
      <nav class="flex flex-wrap items-center justify-between gap-2 whitespace-nowrap">
        <a
          href="https://sigmx.dev"
          class="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-bright"
        >
          <svg class="h-6 w-auto" viewBox="0 0 159.2 152.44" aria-hidden="true">
            <path fill="#d7ff00" d={markPath} />
          </svg>
          sigmx
        </a>
        <a href="https://sigmx.dev" class="text-sm font-medium text-muted transition-colors hover:text-bright">
          Docs ↗
        </a>
      </nav>
      <div class="grid gap-2">
        <h1 class="text-3xl font-black tracking-tight text-bright sm:text-4xl">
          sigmx <span class="text-accent">+</span> Hono
        </h1>
        <p class="max-w-xl text-muted">
          Installed from npm. Pages and partials are rendered with Hono JSX, and the client is bundled by Vite in auto
          mode and served by <code>serveClient()</code>. Hono answers with HTML and event streams using nothing but Web{' '}
          <code>Request</code> and <code>Response</code>.
        </p>
      </div>
    </header>

    <section class="card" data-signals="{ count: 0 }">
      <CardHead title="Signals" tag="data-signals" />
      <div class="row">
        <button type="button" class="btn-round" data-on:click="$count--" aria-label="Decrease">
          −
        </button>
        <output
          aria-label="Count"
          class="min-w-[3ch] text-center font-mono text-3xl font-medium text-bright tabular-nums"
          data-text="$count"
        >
          0
        </output>
        <button type="button" class="btn-round" data-on:click="$count++" aria-label="Increase">
          +
        </button>
        <span class="chip" data-cloak="" data-show="$count > 4">
          that is a lot of clicks
        </span>
      </div>
    </section>

    <section class="card" data-signals="{ name: '' }">
      <CardHead title="HTML from a POST" tag="POST /api/greet" />
      <form class="grid gap-4" data-on:submit__prevent="@post('/api/greet')" data-indicator:loading="">
        <label for="name">Your name</label>
        <input id="name" class="field" data-bind:name="" placeholder="Your name" />
        <div class="row">
          <button type="submit" class="btn" data-attr:disabled="$loading">
            Ask the server
          </button>
          <span class="busy" data-cloak="" data-show="$loading">
            asking…
          </span>
        </div>
      </form>
      <div role="status">
        <p id="greeting" class="hint">
          The signals travel in the JSON body; <code>c.var.sigmx.signals()</code> reads them.
        </p>
      </div>
    </section>

    <section class="card" data-signals="{ q: '', stale: false }">
      <CardHead title="Server-rendered search" tag="GET /api/towns" />
      <label for="filter">Filter towns</label>
      <div class="row">
        <input
          class="field"
          id="filter"
          type="search"
          placeholder="Filter towns…"
          data-bind:q=""
          data-on:input="$stale = true"
          {...debouncedSearch}
          data-indicator:searching=""
        />
        <span class="busy" data-cloak="" data-show="$searching">
          searching…
        </span>
      </div>
      <Towns />
    </section>

    <section class="card">
      <CardHead title="A real form" tag="POST /api/subscribe" />
      <label for="email">Email address</label>
      <form
        class="row"
        data-on:submit__prevent="@post('/api/subscribe', { contentType: 'form' })"
        data-indicator:sending=""
      >
        <input id="email" class="field" type="email" name="email" placeholder="you@example.com" required />
        <button type="submit" class="btn" data-attr:disabled="$sending">
          Subscribe
        </button>
      </form>
      <div role="status">
        <div id="subscribe" class="hint">
          Posted as a normal form body; <code>c.var.sigmx.signals()</code> returns its fields.
        </div>
      </div>
    </section>

    <section class="card" data-signals="{ progress: 0, _started: false }">
      <CardHead title="Streamed progress" tag="GET /api/progress · event stream" />
      <div class="row">
        <button
          type="button"
          class="btn aria-disabled:pointer-events-none aria-disabled:opacity-60"
          data-indicator="_running"
          data-on:click="if (!$_running) { $progress = 0; @get('/api/progress'); $_started = true }"
          data-attr:aria-disabled="String($_running)"
        >
          Start
        </button>
        <span class="font-mono text-sm text-soft tabular-nums" data-text="$progress + '%'">
          0%
        </span>
      </div>
      <p
        role="status"
        class="text-sm text-soft"
        data-text="$_running ? 'Streaming' : $progress === 100 ? 'Stream complete' : $_started ? 'Stream interrupted' : 'Ready'"
      >
        Ready
      </p>
      <div class="track" role="progressbar" aria-label="Streamed progress" data-attr:aria-valuenow="$progress">
        <div class="fill" data-style:width="$progress + '%'"></div>
      </div>
    </section>
  </>
);
