// The site uses two packages from this repository through links: `sigmx` (the repo root) and
// `@sigmx/astro` (sdks/astro). Both resolve to their built `dist/`, which a fresh checkout does not
// have, so a plain `npm run build` (what Cloudflare runs) would fail to load the Astro config.
// Build whichever is missing; locally, where they are already built, this does nothing.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const run = (cmd, cwd) => {
  console.log(`[prepare] ${cmd}  (in ${cwd})`);
  execSync(cmd, { cwd, stdio: 'inherit' });
};

const root = resolve('..');
const astro = resolve('../sdks/astro');

if (!existsSync(resolve(root, 'dist/vite.js'))) {
  run('npm ci', root);
  run('npm run build', root);
}
if (!existsSync(resolve(astro, 'dist/index.js'))) {
  run('npm ci', astro);
  run('npm run build', astro);
}
