// What a piece of markup needs, found the way auto mode finds it: sigmx's own scanner over the
// rendered HTML, with the registry's plugins added as custom plugins. So the list on each UI page
// is always what the component really uses.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { discoverPluginMeta, implied, selectPlugins } from 'sigmx/scan';
import sizes from '../data/sizes.json';
import registry from '../sigmx/registry.json';

// Resolved from the project root (where astro runs), since this module is bundled into dist/.
const REGISTRY_DIR = resolve('src/sigmx');

export interface BuiltinNeed {
  export: string;
  /** How it is written in markup: `data-show`, `@get()`. */
  written: string;
  href?: string;
  brotli?: number;
}
export interface RegistryNeed {
  name: string;
  title: string;
  href: string;
  exports: string[];
}

const registryMeta = () =>
  readdirSync(REGISTRY_DIR)
    .filter((f) => f.endsWith('.ts'))
    .flatMap((f) => discoverPluginMeta(readFileSync(resolve(REGISTRY_DIR, f), 'utf8'), f));

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
// Plugin pages are named after the attribute or function, with a few exceptions.
const PAGE: Record<string, string> = {
  className: 'directives/class',
  httpGet: 'functions/http',
  httpPost: 'functions/http',
  httpPut: 'functions/http',
  httpPatch: 'functions/http',
  httpDelete: 'functions/http',
  websocket: 'functions/ws',
};

export function requirements(html: string): { builtin: BuiltinNeed[]; registry: RegistryNeed[] } {
  const custom = registryMeta();
  const sel = selectPlugins([html], { custom, prefixes: ['data-'] });
  // Plugins pulled in by another (the network helpers) are part of that one's cost, not listed.
  const dependency = new Set(Object.values(implied).flat());
  const builtin = sel.plugins
    .filter((p) => p.from === 'sigmx/plugins' && !(dependency.has(p.export) && sel.reasons[p.export] !== 'used'))
    .map((p) => ({
      export: p.export,
      written: p.type === 'action' ? `@${p.name}()` : `data-${p.name}`,
      href: `/plugins/${PAGE[p.export] ?? `${p.type === 'action' ? 'functions' : 'directives'}/${kebab(p.name)}`}/`,
      brotli: sizes.perPlugin.find((s) => s.export === p.export)?.brotli,
    }));
  const used = new Set(sel.plugins.filter((p) => p.from !== 'sigmx/plugins').map((p) => p.from));
  const reg = registry.items
    .filter((i) => used.has(i.file))
    .map((i) => ({ name: i.name, title: i.title, href: `/registry/${i.name}/`, exports: Object.keys(i.exports) }));
  return { builtin, registry: reg };
}
