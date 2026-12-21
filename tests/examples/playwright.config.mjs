import { fileURLToPath } from 'node:url';
import base from '../../playwright.config.mjs';

const servers = {
  express: ['node server.js', 8766],
  hono: ['node --import tsx server.tsx', 8767],
  astro: ['node dist/server/entry.mjs', 8768],
  vite: ['npm run preview -- --host 127.0.0.1 --port 8769 --strictPort', 8769],
};

export function examples(names) {
  const webServer = names.map((app) => {
    const [command, port] = servers[app];
    return {
      command,
      cwd: fileURLToPath(new URL(`../../examples/${app}/`, import.meta.url)),
      env: { HOST: '127.0.0.1', PORT: String(port) },
      url: `http://127.0.0.1:${port}`,
    };
  });
  return {
    ...base,
    testDir: fileURLToPath(new URL('.', import.meta.url)),
    webServer,
    projects: names.flatMap((app, i) =>
      base.projects.map(({ name, use }) => ({
        name: `${app}-${name}`,
        use: { ...use, baseURL: webServer[i].url },
        metadata: { app },
        grepInvert: app === 'astro' ? /@greeting/ : app === 'vite' ? /@stream/ : undefined,
      })),
    ),
  };
}

export default examples(Object.keys(servers));
