#!/usr/bin/env node
// `sigmx scan [dirs...] [--out file] [--always a,b] [--custom name=path,...] [--dir src/sigmx] [--prefix data-,hx-]`
// `sigmx add [names...] [--dir src/sigmx] [--ts|--js] [--force]`
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { generatePluginsModule } from './kernel/scan.js';
import { DEFAULT_PLUGIN_DIR, scanProject } from './vite.js';

const USAGE = `usage:
  sigmx scan [paths...] [--out src/sigmx-plugins.js] [--always signals,httpGet] [--custom upper=src/plugins/upper.ts] [--dir src/sigmx] [--prefix data-,hx-]
  sigmx add [names...] [--dir src/sigmx] [--ts | --js] [--force]   copy registry plugins into your project; no names lists them`;

const args = process.argv.slice(2);
const cmd = args.shift();
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const dirOpt = () => {
  const d = opt('dir');
  return d === 'false' ? false : d;
};

type Item = {
  name: string;
  title: string;
  category: string;
  description: string;
  file: string;
  exports: Record<string, string>;
};

const scan = () => {
  const out = opt('out');
  const always = opt('always')?.split(',').filter(Boolean);
  const prefixes = opt('prefix')?.split(',').filter(Boolean);
  const custom = Object.fromEntries(
    (opt('custom')?.split(',') ?? []).map((pair) => pair.split('=') as [string, string]),
  );
  const dir = dirOpt();
  const sel = scanProject({ include: args.length ? args : undefined, always, prefixes, custom, dir });
  const code = generatePluginsModule(sel);
  if (out) {
    writeFileSync(out, code);
    console.log(`wrote ${out}: ${sel.plugins.length} plugins, ${sel.unused.length} unused`);
  } else process.stdout.write(code);
  for (const [exp, why] of Object.entries(sel.reasons)) console.error(`  ${exp.padEnd(16)} ${why}`);
};

const add = () => {
  const registry = new URL('./registry/', import.meta.url);
  const { items } = JSON.parse(readFileSync(new URL('registry.json', registry), 'utf8')) as { items: Item[] };
  const dir = dirOpt() || DEFAULT_PLUGIN_DIR;
  const force = flag('force');
  const ts = flag('ts') || (!flag('js') && existsSync('tsconfig.json'));
  const names = args.filter((a) => !a.startsWith('--'));

  if (!names.length) {
    console.log('sigmx registry: plugins you copy into your project and own from then on.\n');
    for (const category of [...new Set(items.map((i) => i.category))]) {
      console.log(category);
      for (const i of items.filter((i) => i.category === category))
        console.log(`  ${i.name.padEnd(12)} ${i.description}`);
      console.log('');
    }
    console.log(`add one with: npx sigmx add ${items[0].name}`);
    return;
  }

  const unknown = names.filter((n) => !items.some((i) => i.name === n));
  if (unknown.length) {
    console.error(`[sigmx] no registry plugin named ${unknown.map((n) => `"${n}"`).join(', ')}`);
    console.error(`        available: ${items.map((i) => i.name).join(', ')}`);
    process.exit(1);
  }

  mkdirSync(dir, { recursive: true });
  let skipped = 0;
  for (const name of names) {
    const item = items.find((i) => i.name === name) as Item;
    const file = ts ? item.file : item.file.replace(/\.ts$/, '.js');
    const target = join(dir, file);
    if (existsSync(target) && !force) {
      console.log(`  skipped ${relative('.', target)}: it already exists (yours now; --force replaces it)`);
      skipped++;
      continue;
    }
    writeFileSync(target, readFileSync(new URL(file, registry)));
    console.log(`  added   ${relative('.', target)}  ${Object.values(item.exports).join(', ')}`);
  }
  console.log(
    dir === DEFAULT_PLUGIN_DIR
      ? '\nAuto mode finds plugins in src/sigmx on its own. Without auto mode, import them and add them to `plugins`.'
      : `\nPoint auto mode at this folder with \`dir: '${dir}'\` (or \`--dir ${dir}\` for \`sigmx scan\`), or import them and add them to \`plugins\`.`,
  );
  if (skipped) process.exitCode = 1;
};

if (cmd === 'scan') scan();
else if (cmd === 'add') add();
else {
  console.log(USAGE);
  process.exit(cmd ? 1 : 0);
}
