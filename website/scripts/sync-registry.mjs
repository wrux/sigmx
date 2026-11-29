// Copies the plugin registry into src/sigmx, where auto mode finds it, so the docs run the registry
// exactly as a project that ran `npx sigmx add` would. The copies are generated (gitignored); edit
// ../registry instead.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';

const from = new URL('../../registry/', import.meta.url);
const to = new URL('../src/sigmx/', import.meta.url);
mkdirSync(to, { recursive: true });
const items = readdirSync(from).filter((f) => f.endsWith('.ts') || f === 'registry.json');
for (const f of items) copyFileSync(new URL(f, from), new URL(f, to));
console.log(`synced ${items.length - 1} registry plugins into src/sigmx`);
