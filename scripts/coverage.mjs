// Node's coverage thresholds check only files loaded during the run.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tap } from 'node:test/reporters';
import { fileURLToPath } from 'node:url';

function verify(summary) {
  const measured = new Set(summary.files.map((f) => resolve(f.path)));
  // The two bundled copies are exercised separately in all three browsers.
  const bundles = new Set(
    ['sigmx.standalone.js', 'sigmx.standalone.all.js'].map((name) =>
      fileURLToPath(new URL(`../dist/${name}`, import.meta.url)),
    ),
  );
  let executable = false;
  for (const path of readdirSync('dist', { recursive: true })) {
    if (!/\.[cm]?js$/.test(path)) continue;
    const file = resolve('dist', path);
    if (bundles.has(file)) continue;
    // Type-only modules emit a source map comment and no executable code.
    const code = readFileSync(file, 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '');
    if (!code.trim()) continue;
    executable = true;
    if (!measured.has(file)) throw new Error(`Missing coverage for ${path}`);
  }
  if (!executable) throw new Error('No executable modules in dist');
}

export default async function* coverage(source) {
  let summary;
  async function* events() {
    for await (const event of source) {
      if (event.type === 'test:coverage') summary = event.data.summary;
      yield event;
    }
  }
  yield* tap(events());
  if (!summary) throw new Error('No coverage report received');
  // A line can be covered even when a branch or function on it was never reached.
  for (const file of summary.files) {
    for (const kind of ['branches', 'functions']) {
      const missed = file[kind].filter((entry) => entry.count === 0).map((entry) => entry.line);
      if (missed.length) yield `# Uncovered ${kind} in ${file.path} at lines ${missed.join(', ')}\n`;
    }
  }
  verify(summary);
}
