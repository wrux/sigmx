import { fileURLToPath } from 'node:url';
import base from '../../playwright.config.mjs';

const baseURL = 'http://127.0.0.1:8772';
export default {
  ...base,
  projects: process.env.SIGMX_UI_FIXTURES
    ? base.projects.flatMap((project) => [
        project,
        { ...project, name: `twig-${project.name}`, metadata: { twig: true } },
      ])
    : base.projects,
  testDir: fileURLToPath(new URL('.', import.meta.url)),
  use: { ...base.use, baseURL, reducedMotion: 'reduce' },
  webServer: {
    command: 'python3 -m http.server 8772 --bind 127.0.0.1',
    cwd: fileURLToPath(new URL('../../website/dist/client/', import.meta.url)),
    url: `${baseURL}/ui/tabs/index.html`,
  },
};
