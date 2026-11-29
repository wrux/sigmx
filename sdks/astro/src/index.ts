import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import {
  type AutoOptions,
  type PrecompileOptions as CorePrecompileOptions,
  sigmxAuto,
  sigmxPrecompile,
  splitExpressionTables,
  walk,
} from 'sigmx/vite';

export interface PrecompileOptions extends Omit<CorePrecompileOptions, 'root' | 'prefixes'> {
  /**
   * Keep the runtime compiler as a fallback for expressions the scan cannot see (markup built from
   * strings at render time). Default true. Set false to drop the compiler from the bundle entirely;
   * unseen expressions then throw.
   */
  fallback?: boolean;
  /**
   * Give each built page its own table: the expressions in its HTML, plus any that appear in your
   * source but on no page (markup the server sends later). Without it every page loads every
   * expression on the site. Pages rendered on demand, and dev, load the whole-site table instead.
   * Default true.
   */
  perPage?: boolean;
}

export interface SigmxIntegrationOptions {
  /**
   * Inject the client on every page (default true). Set false and import `@sigmx/astro/client`
   * from a `<script>` on the pages that need it.
   */
  inject?: boolean;
  /**
   * Module specifier of an app-local entrypoint that creates the instance itself, e.g.
   * `/src/sigmx.ts`. When set, the other client options are ignored.
   */
  entrypoint?: string;
  /**
   * `'all'` (default), `'minimal'`, `'auto'` (scan `src/` and register only what is used), or a
   * list of plugin export names from `sigmx/plugins`.
   */
  plugins?: 'all' | 'minimal' | 'auto' | string[];
  /** Options for `plugins: 'auto'`: `always`, `custom`, `dir`, `include`, `extensions`, `log`. */
  auto?: Omit<AutoOptions, 'root' | 'prefixes'>;
  /** Attribute prefix(es) to scan. Default `data-`. */
  prefix?: string | string[];
  /** Server event-name prefixes to accept. Default `sigmx-`. */
  eventPrefix?: string | string[];
  /** Name of the global the instance is exposed as (default `sigmx`); false for none. */
  expose?: string | false;
  /**
   * Compile attribute expressions at build time into a function table, so the browser never calls
   * `new Function`. `true` for defaults, or an options object.
   */
  precompile?: boolean | PrecompileOptions;
}

const AUTO = 'virtual:sigmx-plugins';
const EXPRESSIONS = 'virtual:sigmx-expressions';

/** Source of the injected client module. Exported for tests and custom entrypoints. */
export const bootScript = (o: SigmxIntegrationOptions = {}): string => {
  const options = JSON.stringify({ prefix: o.prefix, eventPrefix: o.eventPrefix });
  const imports = Array.isArray(o.plugins)
    ? `import { ${o.plugins.join(', ')} } from 'sigmx/plugins';\nconst plugins = [${o.plugins.join(', ')}];`
    : o.plugins === 'auto'
      ? `import { plugins } from '${AUTO}';`
      : `import { ${o.plugins ?? 'all'} as plugins } from 'sigmx/presets/${o.plugins ?? 'all'}';`;
  const expose = o.expose === false ? '' : `\nwindow[${JSON.stringify(o.expose ?? 'sigmx')}] = app;`;
  if (!o.precompile)
    return `import { createSigmx } from 'sigmx';\n${imports}\nconst app = createSigmx({ plugins, ...${options} });${expose}\n`;
  const po = typeof o.precompile === 'object' ? o.precompile : {};
  const fallback = po.fallback === false ? 'undefined' : 'runtimeExpressions(functionCompiler)';
  const head = `import { createRuntime, precompiled, runtimeExpressions, functionCompiler } from 'sigmx';\n`;
  if (po.perPage === false)
    return (
      `${head}import { table } from '${EXPRESSIONS}';\n${imports}\n` +
      `const app = createRuntime({ plugins, expressions: precompiled(table, ${fallback}), ...${options} });${expose}\n`
    );
  // The instance exists at once, so other scripts can call use() on it, but it mounts only once the
  // page's table has loaded: the one its <link data-sigmx-expressions> names (preloaded with the
  // page), or the whole-site table where there is none.
  return (
    `${head}${imports}\n` +
    `const table = Object.create(null);\n` +
    `const app = createRuntime({ plugins, expressions: precompiled(table, ${fallback}), ...${options}, autoStart: false });${expose}\n` +
    `const link = document.querySelector('link[data-sigmx-expressions]');\n` +
    `const start = () => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', () => app.apply(), { once: true }) : app.apply();\n` +
    `(link ? import(/* @vite-ignore */ link.href) : import('${EXPRESSIONS}')).then((m) => Object.assign(table, m.table), () => {}).then(start);\n`
  );
};

/** Writes one table per distinct set of expressions and links each built page to its own. */
const writePageTables = (
  dir: URL,
  assets: string,
  base: string,
  options: CorePrecompileOptions,
  log: (msg: string) => void,
) => {
  const out = fileURLToPath(dir);
  const html = walk(out, ['.html']);
  if (!html.length) return;
  const pages = html.map((file) => ({ file, html: readFileSync(file, 'utf8') }));
  const split = splitExpressionTables(pages, options);
  const assetDir = fileURLToPath(new URL(`${assets.replace(/^\/|\/$/g, '')}/`, dir));
  mkdirSync(assetDir, { recursive: true });
  for (const [name, code] of split.modules) writeFileSync(`${assetDir}${name}`, code);
  const prefix = `${base.replace(/\/$/, '')}/${assets.replace(/^\/|\/$/g, '')}/`;
  for (const { file, html: source } of pages) {
    const name = split.pages.get(file);
    if (!name || source.includes('data-sigmx-expressions')) continue;
    const link = `<link rel="modulepreload" href="${prefix}${name}" data-sigmx-expressions>`;
    writeFileSync(file, source.includes('</head>') ? source.replace('</head>', `${link}</head>`) : link + source);
  }
  log(
    `[sigmx] per-page expressions: ${split.modules.size} tables for ${pages.length} pages; ${split.shared} expressions are in no page and go in every table`,
  );
};

export default function sigmx(options: SigmxIntegrationOptions = {}): AstroIntegration {
  let perPage: CorePrecompileOptions | undefined;
  let assets = '_astro';
  let base = '/';
  return {
    name: '@sigmx/astro',
    hooks: {
      'astro:config:setup': ({ injectScript, updateConfig, config }) => {
        const root = new URL(config.root).pathname;
        const prefixes = ([] as string[]).concat(options.prefix ?? 'data-');
        const plugins: any[] = [];
        if (options.plugins === 'auto') plugins.push(sigmxAuto({ ...options.auto, root, prefixes }));
        if (options.precompile) {
          const po = typeof options.precompile === 'object' ? options.precompile : {};
          plugins.push(
            sigmxPrecompile({
              include: po.include,
              extensions: po.extensions,
              custom: po.custom ?? options.auto?.custom,
              dir: po.dir ?? options.auto?.dir,
              root,
              prefixes,
            }),
          );
        }
        if (plugins.length) updateConfig({ vite: { plugins } });
        if (options.precompile && (typeof options.precompile !== 'object' || options.precompile.perPage !== false))
          perPage = {
            root,
            prefixes,
            include: typeof options.precompile === 'object' ? options.precompile.include : undefined,
            extensions: typeof options.precompile === 'object' ? options.precompile.extensions : undefined,
            custom: (typeof options.precompile === 'object' && options.precompile.custom) || options.auto?.custom,
            dir: (typeof options.precompile === 'object' ? options.precompile.dir : undefined) ?? options.auto?.dir,
          };
        if (options.inject === false) return;
        injectScript(
          'page',
          options.entrypoint ? `import ${JSON.stringify(options.entrypoint)};` : bootScript(options),
        );
      },
      'astro:config:done': ({ config }) => {
        assets = config.build.assets;
        base = config.base;
      },
      'astro:build:done': ({ dir, logger }) => {
        // Only the injected boot script knows to look for the link; a custom entrypoint does not.
        if (perPage && options.inject !== false && !options.entrypoint)
          writePageTables(dir, assets, base, perPage, (m) => logger.info(m));
      },
    },
  };
}
