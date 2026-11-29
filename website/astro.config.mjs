import cloudflare from '@astrojs/cloudflare';
import starlight from '@astrojs/starlight';
import sigmx from '@sigmx/astro';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://sigmx.dev',
  // No Astro sessions: without this the Cloudflare adapter adds a SESSION KV binding with no id, which
  // `wrangler deploy` provisions but `wrangler versions upload` (pull-request builds) cannot.
  session: false,
  // Prerendered pages are optimised with sharp at build time; the on-demand routes only stream
  // markup, so no Images binding is needed at runtime. Prerendering stays in Node: the Workers
  // sandbox forbids WebAssembly compilation, which Shiki's highlighter needs.
  adapter: cloudflare({ imageService: 'compile', prerenderEnvironment: 'node' }),
  redirects: {
    '/guides/auto-mode/': '/tooling/auto-mode/',
    '/guides/precompiled-expressions/': '/tooling/precompiled-expressions/',
    '/guides/bundle-sizes/': '/tooling/bundle-sizes/',
    '/guides/csp/': '/tooling/csp/',
    '/guides/plugins/': '/extending/',
  },
  integrations: [
    sigmx({
      plugins: 'auto',
      // Registry plugins are synced into src/sigmx (scripts/sync-registry.mjs), where auto mode finds
      // them the way it would in any project that ran `npx sigmx add`.
      auto: { always: ['jsonSignals'] },
      eventPrefix: ['sigmx-', 'datastar-'],
      precompile: true,
    }),
    starlight({
      title: 'sigmx',
      logo: {
        light: './src/assets/logo-light.svg',
        dark: './src/assets/logo-dark.svg',
        alt: 'sigmx',
        replacesTitle: true,
      },
      favicon: '/favicon.svg',
      description:
        'A small hypermedia library: declarative attributes, signals, streaming server patches. Zero dependencies.',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/wrux/sigmx' }],
      editLink: { baseUrl: 'https://github.com/wrux/sigmx/edit/main/website/' },
      customCss: ['./src/styles/custom.css', './src/styles/home.css'],
      components: { Hero: './src/components/home/Hero.astro' },
      head: [
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' } },
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16x16.png' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' } },
        { tag: 'link', attrs: { rel: 'manifest', href: '/site.webmanifest' } },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#0b0d0d' } },
        { tag: 'meta', attrs: { property: 'og:image', content: 'https://sigmx.dev/og.png' } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: 'https://sigmx.dev/og.png' } },
        { tag: 'link', attrs: { rel: 'preconnect', href: 'https://api.fontshare.com' } },
        { tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' } },
        {
          tag: 'link',
          attrs: {
            rel: 'stylesheet',
            href: 'https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700,900&display=swap',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'stylesheet',
            href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&display=swap',
          },
        },
      ],
      sidebar: [
        { label: 'Start here', items: [{ autogenerate: { directory: 'start' } }] },
        { label: 'Guides', items: [{ autogenerate: { directory: 'guides' } }] },
        { label: 'Build tooling', items: [{ autogenerate: { directory: 'tooling' } }] },
        { label: 'Extending', items: [{ autogenerate: { directory: 'extending' } }] },
        { label: 'Registry', items: [{ autogenerate: { directory: 'registry' } }] },
        { label: 'Examples', items: [{ autogenerate: { directory: 'examples' } }] },
        { label: 'Directives', items: [{ autogenerate: { directory: 'reference/directives' } }] },
        { label: 'Functions', items: [{ autogenerate: { directory: 'reference/functions' } }] },
        { label: 'Reference', items: [{ autogenerate: { directory: 'reference/api' } }] },
        { label: 'SDKs', items: [{ autogenerate: { directory: 'sdks' } }] },
      ],
    }),
  ],
});
