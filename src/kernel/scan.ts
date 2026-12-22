// Node only; never bundled for the browser.
import * as builtins from '../plugins/index.js';
import type { Plugin } from './contracts.js';

export type PluginMeta = {
  export: string;
  name: string;
  type: Plugin['type'];
  from: string;
  literal?: boolean;
  args?: string[];
};

const NETWORK = ['httpGet', 'httpPost', 'httpPut', 'httpPatch', 'httpDelete', 'websocket'];

export const implied: Record<string, string[]> = {
  ...Object.fromEntries(NETWORK.map((n) => [n, ['applyElements', 'applyState']])),
  boost: ['httpGet', 'httpPost', 'applyElements', 'applyState'],
};

export const builtinPlugins = (): PluginMeta[] =>
  Object.entries(builtins)
    .filter(([, v]) => v && typeof v === 'object' && 'type' in (v as object))
    .map(([key, v]) => {
      const p = v as Plugin;
      return {
        export: key,
        name: p.name,
        type: p.type,
        from: 'sigmx/plugins',
        literal: (p as any).literal,
        args: (p as any).args,
      };
    });

/**
 * Read a custom plugin's metadata from its source without executing it: finds
 * `attribute({ name: 'x', ... })`, `action({...})` or `handler({...})` near `export const <exportName>`.
 */
export const customPluginMeta = (exportName: string, source: string, from: string): PluginMeta | undefined => {
  const re = new RegExp(
    `export\\s+const\\s+${esc(exportName)}\\s*(?::[^=]+)?=\\s*(attribute|action|handler)\\s*\\(\\s*\\{([\\s\\S]*?)\\}\\s*\\)`,
  );
  const m = re.exec(source);
  if (!m) return;
  const body = m[2];
  const name = /\bname\s*:\s*['"`]([^'"`]+)['"`]/.exec(body)?.[1];
  if (!name) return;
  const literal = /\bliteral\s*:\s*true/.test(body);
  const args = /\bargs\s*:\s*\[([^\]]*)\]/.exec(body)?.[1];
  return {
    export: exportName,
    name,
    type: m[1] as Plugin['type'],
    from,
    literal: literal || undefined,
    args: args
      ?.split(',')
      .map((s) => s.trim().replace(/^['"`]|['"`]$/g, ''))
      .filter(Boolean),
  };
};

/** Every plugin a file defines: one `PluginMeta` per `export const x = attribute|action|handler({...})`. */
export const discoverPluginMeta = (source: string, from: string): PluginMeta[] =>
  [...source.matchAll(/export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:attribute|action|handler)\s*\(/g)]
    .map((m) => customPluginMeta(m[1], source, from))
    .filter((p): p is PluginMeta => !!p);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True if `source` refers to the plugin: `data-<name>` for directives, `@name(` for functions, the name as a string for handlers. */
export const mentions = (source: string, p: PluginMeta, prefixes: string[]): boolean => {
  const n = esc(p.name);
  if (p.type === 'attribute')
    return prefixes.some((pre) => new RegExp(`(^|[\\s"'\`<])${esc(pre)}${n}(?=[\\s=:_>"'\`/]|$)`, 'im').test(source));
  if (p.type === 'action') return new RegExp(`@${n}\\s*\\(`).test(source);
  return new RegExp(`['"\`](?:[\\w-]+-)?${n}['"\`]`).test(source);
};

/** An explicit import can be forced even when its plugin metadata is unavailable. */
export type PluginImport = PluginMeta | { export: string; from: string; type?: never; name?: never };

export type Selection<T extends PluginImport = PluginMeta> = {
  plugins: T[];
  reasons: Record<string, string>;
  unused: string[];
};

/**
 * Decide which plugins to ship. `sources` are file contents; `custom` are extra plugins (from
 * `customPluginMeta`); `always` are export names that ship regardless.
 */
export const selectPlugins = <T extends PluginImport = PluginMeta>(
  sources: string[],
  { prefixes = ['data-'], always = [], custom = [] }: { prefixes?: string[]; always?: string[]; custom?: T[] } = {},
): Selection<PluginMeta | T> => {
  const own = new Set<PluginImport>(custom);
  const known = new Map<string, PluginMeta | T>(builtinPlugins().map((p) => [p.export, p]));
  // Keep the bare key for built-in dependencies when a custom export shares its name.
  for (const p of custom) known.set(known.has(p.export) ? `custom:${p.export}` : p.export, p);
  const reasons: Record<string, string> = Object.create(null);
  const add = (exp: string, why: string) => {
    if (!known.has(exp) || reasons[exp]) return;
    reasons[exp] = why;
    if (Object.hasOwn(implied, exp)) for (const dep of implied[exp]) add(dep, exp);
  };
  for (const exp of always) {
    add(exp, 'always');
    add(`custom:${exp}`, 'always');
  }
  const text = sources.join('\n');
  const plugins: (PluginMeta | T)[] = [];
  for (const [key, p] of known)
    if (p.type && !reasons[key] && (p.type !== 'handler' || own.has(p)) && mentions(text, p, prefixes))
      add(key, 'used');
  const unused: string[] = [];
  for (const [key, p] of known) {
    if (reasons[key]) plugins.push(p);
    else unused.push(key);
  }
  return { plugins, reasons: { ...reasons }, unused };
};

export const generatePluginsModule = (sel: Selection<PluginImport>): string => {
  const groups = new Map<string, string[]>();
  // Keep imported bindings distinct from the generated plugins and report exports.
  const names = ['plugins', 'report', ...sel.plugins.map((p) => p.export)];
  const alias = new Set(names).size !== names.length || sel.plugins.some((p) => !p.type);
  const locals = sel.plugins.map((p, i) => {
    const local = alias ? `p${i}` : p.export;
    const exp = p.type ? p.export : JSON.stringify(p.export);
    groups.set(p.from, [...(groups.get(p.from) ?? []), alias ? `${exp} as ${local}` : local]);
    return local;
  });
  const imports = [...groups]
    .map(([from, names]) => `import { ${names.join(', ')} } from ${JSON.stringify(from)}`)
    .join('\n');
  // An object literal needs a computed key to preserve an own "__proto__" entry.
  const report = JSON.stringify({ reasons: sel.reasons, unused: sel.unused }, null, 2).replace(
    '"__proto__":',
    '["__proto__"]:',
  );
  return `${imports}\nexport const plugins = [${locals.join(', ')}]\nexport const report = ${report}\n`;
};
