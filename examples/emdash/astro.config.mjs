import node from '@astrojs/node';
import react from '@astrojs/react';
import sigmx, { sigmxLive } from '@sigmx/emdash';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import emdash, { local } from 'emdash/astro';
import { sqlite } from 'emdash/db';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  vite: { plugins: [tailwindcss()] },
  integrations: [
    react(),
    emdash({
      // EXAMPLE_DB lets the end-to-end test run against a throwaway database.
      database: sqlite({ url: process.env.EXAMPLE_DB ?? 'file:./data.db' }),
      storage: local({ directory: './uploads', baseUrl: '/_emdash/api/media/file' }),
      // A native plugin that lives in this repo. Its route answers sigmx requests through
      // `sigmxRoute()` from `@sigmx/emdash/plugin`, so the same code would run sandboxed.
      plugins: [
        // Turns content saves, publishes and deletes into notices for liveContent() streams.
        sigmxLive(),
        { id: 'guestbook', version: '0.1.0', format: 'native', entrypoint: '/src/plugins/guestbook.ts', options: {} },
      ],
    }),
    // Auto mode scans src/ and bundles only the sigmx plugins the templates use. The client
    // boots on the theme's pages and stays off the admin under /_emdash/.
    sigmx({ plugins: 'auto' }),
  ],
  devToolbar: { enabled: false },
});
