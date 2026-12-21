import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { type Extracted, extractExpressions, generateTable, lintSource } from './kernel/precompile.js';
import { expressionKey } from './kernel/precompiled.js';
import {
  builtinPlugins,
  customPluginMeta,
  discoverPluginMeta,
  generatePluginsModule,
  type PluginImport,
  type PluginMeta,
  type Selection,
  selectPlugins,
} from './kernel/scan.js';

export type ScanOptions = {
  /** Project root; defaults to the current working directory. */
  root?: string;
  /** Directories to scan, relative to root. Default `['src']`. */
  include?: string[];
  extensions?: string[];
  /** Attribute prefixes in use. Default `['data-']`. */
  prefixes?: string[];
};
export type AutoOptions = ScanOptions & {
  /** Export names that ship no matter what, e.g. `['signals', 'httpGet']`. */
  always?: string[];
  /** Custom plugins: export name → module path (absolute or root-relative), e.g. `{ upper: 'src/plugins/upper.ts' }`. */
  custom?: Record<string, string>;
  /**
   * Directory of your own plugins, root-relative; every plugin defined in it is found without listing
   * it in `custom`. `sigmx add` copies registry items here. Default `'src/sigmx'`; `false` turns it off.
   */
  dir?: string | false;
  /** Print the selection at build time. Default true. */
  log?: boolean;
};
export type PrecompileOptions = ScanOptions & {
  /** Custom plugins whose expressions should be precompiled too. */
  custom?: Record<string, string>;
  /** Directory of your own plugins, as for auto mode. Default `'src/sigmx'`. */
  dir?: string | false;
};

/** Where `sigmx add` puts plugins and where auto mode looks for them unless told otherwise. */
export const DEFAULT_PLUGIN_DIR = 'src/sigmx';

export const DEFAULT_EXTENSIONS = [
  '.astro',
  '.html',
  '.mdx',
  '.md',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.svelte',
  '.vue',
  '.php',
  '.erb',
  '.twig',
  '.hbs',
];

export const walk = (dir: string, exts: string[], out: string[] = []): string[] => {
  // `include` entries may be files (index.html) as well as directories.
  const self = statSync(dir, { throwIfNoEntry: false });
  if (self?.isFile()) {
    if (exts.some((x) => dir.endsWith(x))) out.push(dir);
    return out;
  }
  let entries: import('node:fs').Dirent[] = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (e.isFile() && exts.some((x) => p.endsWith(x))) out.push(p);
  }
  return out;
};

const files = (o: ScanOptions) => {
  const root = o.root ?? process.cwd();
  const exts = o.extensions ?? DEFAULT_EXTENSIONS;
  const found = (o.include ?? ['src', 'index.html']).flatMap((d) => walk(join(root, d), exts));
  if (!found.length) console.warn('[sigmx] no source files found to scan; check the `include` option');
  return found;
};

const rootPath = (root: string, abs: string) => `/${relative(root, abs).replace(/\\/g, '/')}`;

const customMeta = (root: string, custom: Record<string, string> = {}): { meta: PluginImport; file: string }[] =>
  Object.entries(custom).map(([exp, path]) => {
    const abs = isAbsolute(path) ? path : join(root, path);
    const from = rootPath(root, abs);
    const meta = customPluginMeta(exp, readFileSync(abs, 'utf8'), from);
    if (!meta)
      console.warn(
        `[sigmx] could not read plugin metadata for "${exp}" in ${path}. Only "always" can select it. Its expressions cannot be precompiled.`,
      );
    return { meta: meta ?? { export: exp, from }, file: abs };
  });

/**
 * Your own plugins: the ones named in `custom`, plus every plugin defined in `dir`. Returns their
 * metadata and the files that define them (which are left out of the scan, since a plugin's own
 * file always mentions its name).
 */
const ownPlugins = (root: string, o: { custom?: Record<string, string>; dir?: string | false }) => {
  const found = customMeta(root, o.custom);
  const dir = o.dir ?? DEFAULT_PLUGIN_DIR;
  if (dir) {
    const seen = new Set(found.map((f) => f.meta.export));
    for (const file of walk(isAbsolute(dir) ? dir : join(root, dir), ['.ts', '.js', '.mjs'])) {
      if (file.endsWith('.d.ts') || /\.(test|spec)\.[mc]?[jt]s$/.test(file)) continue;
      for (const meta of discoverPluginMeta(readFileSync(file, 'utf8'), rootPath(root, file))) {
        if (seen.has(meta.export)) {
          console.warn(`[sigmx] two plugins are exported as "${meta.export}"; keeping the first, ignoring ${file}`);
          continue;
        }
        seen.add(meta.export);
        found.push({ meta, file });
      }
    }
  }
  return { meta: found.map((f) => f.meta), files: new Set(found.map((f) => f.file)) };
};

/** Scan once and pick plugins: what the Vite plugin and the CLI both do. */
export const scanProject = (o: AutoOptions = {}): Selection<PluginImport> & { files: string[] } => {
  const root = o.root ?? process.cwd();
  const own = ownPlugins(root, o);
  const list = files(o).filter((f) => !own.files.has(f));
  const sources = list.map((f) => readFileSync(f, 'utf8'));
  list.forEach((f, i) => {
    for (const w of lintSource(sources[i], o.prefixes)) console.warn(`[sigmx] ${relative(root, f)}: ${w}`);
  });
  const sel = selectPlugins(sources, { prefixes: o.prefixes, always: o.always, custom: own.meta });
  return { ...sel, files: [...list, ...own.files] };
};

export const AUTO_ID = 'virtual:sigmx-plugins';
export const EXPRESSIONS_ID = 'virtual:sigmx-expressions';

/**
 * In dev, a file that is added or removed changes the answer too: `sigmx add` drops a plugin into
 * the plugin directory, or a new page starts using a directive. Watched files already invalidate the
 * virtual module when they change; this covers files that did not exist when it was last built.
 */
const watchNewFiles = (id: string, o: ScanOptions) => (server: any) => {
  const root = o.root ?? server.config?.root ?? process.cwd();
  const exts = [...(o.extensions ?? DEFAULT_EXTENSIONS), '.mjs'];
  const refresh = (file: string) => {
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel) || /(^|[\\/])(node_modules|\.)/.test(rel)) return;
    if (!exts.some((x) => file.endsWith(x))) return;
    const graphs = [server.moduleGraph, ...Object.values(server.environments ?? {}).map((e: any) => e.moduleGraph)];
    let stale = false;
    for (const graph of graphs) {
      const mod = graph?.getModuleById?.(`\0${id}`);
      if (mod) {
        graph.invalidateModule(mod);
        stale = true;
      }
    }
    if (stale) server.ws?.send?.({ type: 'full-reload' });
  };
  server.watcher?.on('add', refresh);
  server.watcher?.on('unlink', refresh);
};

/** Serves `virtual:sigmx-plugins`, exporting the `plugins` array your source actually uses. */
export const sigmxAuto = (o: AutoOptions = {}) => ({
  name: 'sigmx-auto',
  configureServer: watchNewFiles(AUTO_ID, o),
  resolveId: (id: string) => (id === AUTO_ID ? `\0${AUTO_ID}` : undefined),
  load(this: any, id: string) {
    if (id !== `\0${AUTO_ID}`) return;
    const sel = scanProject(o);
    for (const f of sel.files) this.addWatchFile?.(f);
    if (o.log ?? true) {
      const names = Object.keys(sel.reasons);
      console.info(`[sigmx] auto: ${names.length} plugins (${names.join(', ')}); ${sel.unused.length} unused`);
    }
    return generatePluginsModule(sel);
  },
});

/** Serves `virtual:sigmx-expressions`, a table of every attribute expression compiled at build time. */
export const sigmxPrecompile = (o: PrecompileOptions = {}) => ({
  name: 'sigmx-precompile',
  configureServer: watchNewFiles(EXPRESSIONS_ID, o),
  resolveId: (id: string) => (id === EXPRESSIONS_ID ? `\0${EXPRESSIONS_ID}` : undefined),
  load(this: any, id: string) {
    if (id !== `\0${EXPRESSIONS_ID}`) return;
    const root = o.root ?? process.cwd();
    const own = ownPlugins(root, o);
    const meta = [...builtinPlugins(), ...own.meta].filter((p): p is PluginMeta => p.type === 'attribute');
    for (const f of own.files) this.addWatchFile?.(f);
    const items = [];
    // A plugin's own file is skipped: the examples in its comments are not expressions to compile.
    for (const f of files(o).filter((f) => !own.files.has(f))) {
      this.addWatchFile?.(f);
      items.push(...extractExpressions(readFileSync(f, 'utf8'), meta, o.prefixes ?? ['data-']));
    }
    return generateTable(items);
  },
});

export type PageTables = {
  /** Module file name → its source (`export const table = {…}`). Pages with the same set share one. */
  modules: Map<string, string>;
  /** Each page's `file` → the name of the module it loads. */
  pages: Map<string, string>;
  /** How many expressions appear in source but on no page; every table carries them. */
  shared: number;
};

/**
 * Split the precompiled table by page, for a static or prerendered build. Each page gets the
 * expressions in its own HTML, plus every expression that appears in your source but on no built
 * page: those arrive later, in HTML the server sends or that scripts build, and could turn up on any
 * page. So no page loses an expression it can reach, and none carries another page's.
 *
 * Reading the built HTML also catches expressions put together at render time, which the source
 * scan cannot see, so a per-page table usually covers more than the whole-site one.
 */
export const splitExpressionTables = (
  pages: { file: string; html: string }[],
  o: PrecompileOptions = {},
): PageTables => {
  const root = o.root ?? process.cwd();
  const prefixes = o.prefixes ?? ['data-'];
  const own = ownPlugins(root, o);
  const meta = [...builtinPlugins(), ...own.meta].filter((p): p is PluginMeta => p.type === 'attribute');
  const onPages = pages.map((p) => extractExpressions(p.html, meta, prefixes));
  const seen = new Set(onPages.flat().map((e) => expressionKey(e.src, e.params)));
  const unseen = files(o)
    .filter((f) => !own.files.has(f))
    .flatMap((f) => extractExpressions(readFileSync(f, 'utf8'), meta, prefixes))
    .filter((e) => !seen.has(expressionKey(e.src, e.params)));
  // Sorted by key, so two pages with the same expressions produce the same module.
  const byKey = (list: Extracted[]) => {
    const items = new Map(list.map((e) => [expressionKey(e.src, e.params), e]));
    return [...items.keys()].sort().map((key) => items.get(key) as Extracted);
  };
  const modules = new Map<string, string>();
  const map = new Map<string, string>();
  pages.forEach((p, i) => {
    const code = generateTable(byKey([...onPages[i], ...unseen]));
    const name = `sigmx-expressions.${createHash('sha256').update(code).digest('base64url').slice(0, 10)}.js`;
    modules.set(name, code);
    map.set(p.file, name);
  });
  return { modules, pages: map, shared: new Set(unseen.map((e) => expressionKey(e.src, e.params))).size };
};
