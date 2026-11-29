// Copies the plugin registry into src/sigmx, where auto mode finds it, so the docs run the registry
// exactly as a project that ran `npx sigmx add` would. The copies are generated (gitignored); edit
// ../registry instead. Only files whose contents differ are written: touching unchanged copies
// would set off a running dev server's file watcher for nothing.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const from = new URL('../../registry/', import.meta.url);
const to = new URL('../src/sigmx/', import.meta.url);
mkdirSync(to, { recursive: true });
const items = readdirSync(from).filter((f) => f.endsWith('.ts') || f === 'registry.json');
let written = 0;
for (const f of items) {
  const src = readFileSync(new URL(f, from));
  const dest = new URL(f, to);
  if (existsSync(dest) && readFileSync(dest).equals(src)) continue;
  writeFileSync(dest, src);
  written++;
}
console.log(`registry: ${items.length - 1} plugins in src/sigmx, ${written} file(s) updated`);
