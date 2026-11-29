import cloudflare from '@astrojs/cloudflare';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import sigmx from '@sigmx/astro';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import expressiveCode from 'astro-expressive-code';
import moved from './src/lib/moved.json' with { type: 'json' };

export default defineConfig({
  site: 'https://sigmx.dev',
  // No Astro sessions: without this the Cloudflare adapter adds a SESSION KV binding with no id, which
  // `wrangler deploy` provisions but `wrangler versions upload` (pull-request builds) cannot.
  session: false,
  // Prerendered pages are optimised with sharp at build time; the on-demand routes only stream
  // markup, so no Images binding is needed at runtime. Prerendering stays in Node: the Workers
  // sandbox forbids WebAssembly compilation, which Shiki's highlighter needs.
  adapter: cloudflare({ imageService: 'compile', prerenderEnvironment: 'node' }),
  // Pages moved when the docs split into sections (src/lib/moved.json, old URL → new URL), plus older
  // moves pointed straight at today's URLs.
  redirects: {
    ...moved,
    '/guides/auto-mode/': '/docs/tooling/auto-mode/',
    '/guides/precompiled-expressions/': '/docs/tooling/precompiled-expressions/',
    '/guides/bundle-sizes/': '/docs/tooling/bundle-sizes/',
    '/guides/csp/': '/docs/tooling/csp/',
    '/guides/plugins/': '/plugins/writing/',
    '/examples/table/': '/examples/customers/',
  },
  vite: { plugins: [tailwindcss()] },
  integrations: [
    sigmx({
      plugins: 'auto',
      // Registry plugins are synced into src/sigmx (scripts/sync-registry.mjs), where auto mode finds
      // them the way it would in any project that ran `npx sigmx add`.
      // The sequencer example's plugins live beside it; its engine is loaded lazily from there.
      auto: {
        always: ['jsonSignals'],
        custom: {
          sequencer: 'src/components/examples/sequencer/plugin.ts',
          sequencerEdit: 'src/components/examples/sequencer/plugin.ts',
        },
      },
      eventPrefix: ['sigmx-', 'datastar-'],
      precompile: true,
    }),
    // Before mdx, so fenced code in MDX goes through it too.
    // Options live in ec.config.mjs, where the <Code> component can read them too.
    expressiveCode(),
    mdx(),
    sitemap(),
  ],
});
