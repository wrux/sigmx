// What an example page shows in its tabs, read from the page itself: every `?raw` import in its MDX
// is a file a reader sees. From those come the facts beside the example (its files, its server
// endpoints and their methods, and the plugins its markup uses), so they can never drift from the
// code on the page.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import type { Doc } from './nav';
import { requirements } from './requirements';

export interface Endpoint {
  route: string;
  methods: string[];
  file: string;
}

export function exampleSources(entry: Doc) {
  const pageDir = dirname(resolve(entry.filePath ?? ''));
  const files = [...(entry.body ?? '').matchAll(/^import\s+\w+\s+from\s+['"]([^'"]+)\?raw['"]/gm)]
    .map((m) => resolve(pageDir, m[1]))
    .filter((f) => existsSync(f))
    .map((abs) => ({ path: relative(process.cwd(), abs), source: readFileSync(abs, 'utf8') }));

  const endpoints: Endpoint[] = files
    .filter((f) => f.path.startsWith('src/pages/api/'))
    .map((f) => ({
      file: f.path,
      route: `/${f.path
        .replace(/^src\/pages\//, '')
        .replace(/\.(ts|js)$/, '')
        .replace(/\/index$/, '')}`,
      methods: [...f.source.matchAll(/export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]),
    }));

  // Markup is what uses plugins; the endpoints only send HTML and signals back.
  const markup = files.filter((f) => !f.path.startsWith('src/pages/api/')).map((f) => f.source);
  return { files: files.map((f) => f.path), endpoints, needs: requirements(markup.join('\n')) };
}
