import tailwindcss from '@tailwindcss/vite';
import { sigmxAuto } from 'sigmx/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    tailwindcss(),
    // Scans src/ and index.html and bundles only the plugins they use; `upper` is our own.
    sigmxAuto({ include: ['src', '.'], extensions: ['.html', '.ts'], custom: { upper: 'src/plugins/upper.ts' } }),
    // A tiny endpoint so the example can show a server round trip in `vite dev`.
    {
      name: 'example-api',
      configureServer(server) {
        server.middlewares.use('/api/greet', (req, res) => {
          const url = new URL(req.url ?? '/', 'http://x');
          const { name = '' } = JSON.parse(url.searchParams.get('sigmx') ?? '{}');
          const safe = String(name).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
          res.setHeader('content-type', 'text/html');
          res.end(
            `<p id="greeting" class="ok">Hello ${safe || 'stranger'}, from the server at ${new Date().toLocaleTimeString()}.</p>`,
          );
        });
      },
    },
  ],
});
