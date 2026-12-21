// Node's coverage thresholds check only files loaded during the run.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tap } from 'node:test/reporters';

function verify(summary) {
  const measured = new Set(summary.files.map((f) => resolve(f.path)));
  // The two bundled copies are exercised separately in all three browsers.
  const bundles = new Set(['sigmx.standalone.js', 'sigmx.standalone.all.js']);
  for (const path of readdirSync('dist', { recursive: true })) {
    if (!path.endsWith('.js') || bundles.has(path)) continue;
    const file = resolve('dist', path);
    if (measured.has(file)) continue;
    // Type-only modules emit a source map comment and no executable code.
    if (
      readFileSync(file, 'utf8')
        .replace(/^\/\/# sourceMappingURL=.*$/gm, '')
        .trim()
    )
      throw new Error(`Missing coverage for ${path}`);
  }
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
  // Node's table lists uncovered lines only. A missed branch on a covered
  // line otherwise fails CI without identifying the condition to inspect.
  for (const file of summary.files) {
    const missed = file.branches.filter((b) => b.count === 0).map((b) => b.line);
    if (missed.length) yield `# Uncovered branches in ${file.path} at lines ${missed.join(', ')}\n`;
  }
  verify(summary);
}
