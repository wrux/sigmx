// Plain-Markdown versions of the docs for language models: /llms.txt (index), /llms-full.txt
// (everything), /llms-small.txt (docs and plugins only), a .md twin of every page, and /errors.json.
//
// Each page's MDX is turned back into Markdown from its source: components are replaced by what they
// show (a <Live> demo by its HTML, a <Workbench> by every file in it, <Cost> by its byte count), `{…}`
// expressions are evaluated against the page's own imports and exports, and site-relative links
// become absolute so a quoted passage still points somewhere. Anything unknown is dropped and named
// in the build log, so a new component shows up as a warning rather than as raw JSX.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import pkg from '../../../package.json';
import sizes from '../data/sizes.json';
import registry from '../sigmx/registry.json';
import { type Doc, getNav, hrefOf, mdHrefOf } from './nav';
import { requirements } from './requirements';

export const SITE = 'https://sigmx.dev';
export const VERSION: string = pkg.version;
export const REPO = 'https://github.com/wrux/sigmx';

/** The page's canonical HTML URL, for citing. */
export const urlOf = (id: string) => `${SITE}${hrefOf(id)}`;
export const mdUrlOf = (id: string) => `${SITE}${mdHrefOf(id)}`;

const warned = new Set<string>();
const warn = (msg: string) => {
  if (warned.has(msg)) return;
  warned.add(msg);
  console.warn(`[llms] ${msg}`);
};

const dedent = (s: string) => {
  const lines = s
    .replace(/^\s*\n/, '')
    .replace(/\s+$/, '')
    .split('\n');
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)?.[0].length ?? 0));
  return lines.map((l) => l.slice(Number.isFinite(pad) ? pad : 0)).join('\n');
};
const fence = (code: string, lang = '', label?: string) => {
  const body = dedent(code);
  const ticks = body.includes('```') ? '````' : '```';
  return `${label ? `${label}\n\n` : ''}${ticks}${lang}\n${body}\n${ticks}`;
};
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

// ---------------------------------------------------------------------------------------------
// Scanning MDX source: code fences, balanced braces, string and template literals.

/** Index just past the literal opening at `i` (a quote or backtick). Template `${}` is skipped whole. */
function skipString(src: string, i: number): number {
  const q = src[i];
  let j = i + 1;
  while (j < src.length && src[j] !== q) {
    if (src[j] === '\\') j += 2;
    else if (q === '`' && src[j] === '$' && src[j + 1] === '{') j = skipBraces(src, j + 1);
    else j++;
  }
  return j + 1;
}
/** Index just past the `}` matching the `{` at `i`. */
function skipBraces(src: string, i: number): number {
  let depth = 0;
  let j = i;
  while (j < src.length) {
    const c = src[j];
    if (c === '"' || c === "'" || c === '`') {
      j = skipString(src, j);
      continue;
    }
    if (c === '{' || c === '[' || c === '(') depth++;
    else if (c === '}' || c === ']' || c === ')') {
      depth--;
      if (depth === 0) return j + 1;
    }
    j++;
  }
  return j;
}

interface Element {
  name: string;
  props: Record<string, string | true>;
  children: string;
  end: number;
}

/** Reads a JSX element starting at `<Name` at index `i`. Prop values are left as source text. */
function readElement(src: string, i: number): Element | undefined {
  const m = /^<([A-Z][\w.]*)/.exec(src.slice(i));
  if (!m) return undefined;
  const name = m[1];
  const props: Record<string, string | true> = {};
  let j = i + m[0].length;
  for (;;) {
    while (/\s/.test(src[j] ?? '')) j++;
    if (src.startsWith('/>', j)) return { name, props, children: '', end: j + 2 };
    if (src[j] === '>') break;
    const pm = /^[\w:-]+/.exec(src.slice(j));
    if (!pm) return undefined;
    j += pm[0].length;
    if (src[j] !== '=') {
      props[pm[0]] = true;
      continue;
    }
    j++;
    const start = j;
    if (src[j] === '{') j = skipBraces(src, j);
    else if (src[j] === '"' || src[j] === "'") j = skipString(src, j);
    else return undefined;
    props[pm[0]] = src.slice(start, j);
  }
  // Children: up to the matching close tag, counting nested elements of the same name.
  const open = new RegExp(`<${name}[\\s>/]|</${name}>`, 'g');
  open.lastIndex = j + 1;
  let depth = 1;
  for (let t = open.exec(src); t; t = open.exec(src)) {
    if (t[0].startsWith('</')) depth--;
    else if (!src.slice(t.index, src.indexOf('>', t.index) + 1).endsWith('/>')) depth++;
    if (depth === 0) return { name, props, children: src.slice(j + 1, t.index), end: t.index + t[0].length };
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// A page's scope: the values its imports and exports name, for evaluating `{…}` and prop values.

type Scope = Record<string, unknown>;
const PLACEHOLDER = Symbol('component');

function evaluate(expr: string, scope: Scope): unknown {
  const keys = Object.keys(scope).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k));
  return new Function(...keys, `return (${expr});`)(...keys.map((k) => scope[k]));
}

function buildScope(entry: Doc, body: string): { scope: Scope; rest: string } {
  const pageDir = dirname(resolve(entry.filePath ?? ''));
  const scope: Scope = { Math, JSON };
  // Imports sit at the top of an MDX file, before any prose, so a line-anchored match cannot hit code.
  let rest = mapProse(body, (prose) =>
    prose.replace(
      /^import\s+(?:(\w+)|\{([^}]*)\}|\*\s+as\s+(\w+))\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm,
      (_, def: string | undefined, named: string | undefined, ns: string | undefined, from: string) => {
        const file = from.startsWith('.') ? resolve(pageDir, from.replace(/\?raw$/, '')) : '';
        if (def && from.endsWith('?raw') && existsSync(file)) scope[def] = readFileSync(file, 'utf8');
        else if (def && from.endsWith('.json') && existsSync(file)) scope[def] = JSON.parse(readFileSync(file, 'utf8'));
        else if (def) scope[def] = PLACEHOLDER;
        if (ns) scope[ns] = PLACEHOLDER;
        for (const n of named?.split(',') ?? []) {
          const local = n
            .trim()
            .split(/\s+as\s+/)
            .pop();
          if (local) scope[local] = PLACEHOLDER;
        }
        return '';
      },
    ),
  );
  // `export const x = …` outside code fences: evaluated in order so later ones can use earlier ones.
  rest = mapProse(rest, (text) => {
    let out = '';
    let i = 0;
    for (const m of text.matchAll(/^export\s+const\s+(\w+)\s*=\s*/gm)) {
      if ((m.index ?? 0) < i) continue;
      out += text.slice(i, m.index);
      let j = (m.index ?? 0) + m[0].length;
      const start = j;
      // The value runs to the end of the line once every bracket it opened is closed.
      while (j < text.length && text[j] !== '\n') {
        const c = text[j];
        if (c === '"' || c === "'" || c === '`') j = skipString(text, j);
        else if (c === '{' || c === '[' || c === '(') j = skipBraces(text, j);
        else j++;
      }
      try {
        scope[m[1]] = evaluate(text.slice(start, j), scope);
      } catch (e) {
        warn(`${entry.id}: could not evaluate export ${m[1]}: ${(e as Error).message}`);
      }
      i = j;
    }
    return out + text.slice(i);
  });
  return { scope, rest };
}

const FENCE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;

/** Splits `src` into prose and fenced-code stretches, in order. */
function splitFences(src: string): { code: boolean; text: string }[] {
  const out: { code: boolean; text: string }[] = [];
  let last = 0;
  for (const m of src.matchAll(FENCE)) {
    out.push({ code: false, text: src.slice(last, m.index) }, { code: true, text: m[0] });
    last = (m.index ?? 0) + m[0].length;
  }
  out.push({ code: false, text: src.slice(last) });
  return out;
}

/** Applies `fn` to every stretch of `src` outside fenced code blocks. */
const mapProse = (src: string, fn: (text: string) => string) =>
  splitFences(src)
    .map((p) => (p.code ? p.text : fn(p.text)))
    .join('');

// ---------------------------------------------------------------------------------------------
// Components, each replaced by the Markdown that says what it shows.

interface Ctx {
  entry: Doc;
  scope: Scope;
  /** llms-small: leave out long sources (full example apps, registry files, UI templates). */
  small: boolean;
  links: (dir: string) => Promise<string>;
}

const prop = (el: Element, name: string, ctx: Ctx): unknown => {
  const raw = el.props[name];
  if (raw === undefined || raw === true) return raw;
  if (raw.startsWith('{')) {
    try {
      return evaluate(raw.slice(1, -1), ctx.scope);
    } catch (e) {
      warn(`${ctx.entry.id}: <${el.name} ${name}> did not evaluate: ${(e as Error).message}`);
      return undefined;
    }
  }
  return raw.slice(1, -1);
};

const sizeLine = (exp: string) => {
  const row = sizes.perPlugin.find((p) => p.export === exp);
  return row
    ? `Bundle cost: registering \`${row.export}\` adds ${row.brotli} B brotli (${row.gzip} B gzip, ${row.raw} B minified) to the core.`
    : '';
};

const sizesTable = (plugins: boolean) => {
  const rows = plugins ? [...sizes.perPlugin].sort((a, b) => b.brotli - a.brotli) : sizes.bundles;
  const f = (n: number) => (plugins ? `${n} B` : kb(n));
  return [
    `| ${plugins ? 'plugin (export, added to the core)' : 'build'} | brotli | gzip | minified |`,
    '|---|---:|---:|---:|',
    ...rows.map(
      (r) =>
        `| ${'name' in r ? r.name : (r as { export: string }).export} | ${f(r.brotli)} | ${f(r.gzip)} | ${f(r.raw)} |`,
    ),
    '',
    `Measured ${sizes.measuredAt} with esbuild (minify), brotli quality 11, gzip level 9.`,
  ].join('\n');
};

async function renderComponent(el: Element, ctx: Ctx): Promise<string> {
  const p = (n: string) => prop(el, n, ctx);
  switch (el.name) {
    case 'Live': {
      const title = p('title');
      const html = String(p('html') ?? '');
      return fence(title && title !== 'Live' ? `<!-- ${title} -->\n${dedent(html)}` : html, 'html');
    }
    case 'Cost':
      return sizeLine(String(p('name')));
    case 'Demo': {
      const source = p('source');
      if (typeof source !== 'string') return '';
      const title = p('title');
      return fence(source, String(p('lang') ?? 'astro'), title ? `Demo: ${title}` : 'Demo source:');
    }
    case 'Code':
      return fence(String(p('code') ?? ''), String(p('lang') ?? ''), p('title') ? `\`${p('title')}\`:` : undefined);
    case 'Workbench': {
      const files = (p('files') as { path?: string; label?: string; code: string; lang: string }[]) ?? [];
      if (ctx.small) return `Source: ${files.map((f) => `\`website/${f.path}\``).join(', ')} in ${REPO}.`;
      return files
        .map((f) => fence(f.code, f.lang, `File \`${f.path ? `website/${f.path}` : f.label}\`:`))
        .join('\n\n');
    }
    case 'UiExample': {
      const astro = String(p('astro') ?? '');
      const twig = String(p('twig') ?? '');
      let needs = '';
      try {
        const r = requirements(twig);
        needs = [...r.builtin.map((b) => `\`${b.written}\``), ...r.registry.map((x) => `registry \`${x.name}\``)].join(
          ', ',
        );
      } catch {}
      const out = [needs ? `Plugins it uses: ${needs}.` : ''];
      if (ctx.small) out.push(`Source: \`website/${p('astroPath')}\` and \`website/${p('twigPath')}\` in ${REPO}.`);
      else
        out.push(
          fence(astro, 'astro', `File \`website/${p('astroPath')}\`:`),
          fence(twig, 'twig', `File \`website/${p('twigPath')}\`:`),
        );
      return out.filter(Boolean).join('\n\n');
    }
    case 'Source': {
      const name = String(p('name'));
      const file = resolve('src/sigmx', `${name}.ts`);
      if (ctx.small) return `Source: \`registry/${name}.ts\` in ${REPO}.`;
      return existsSync(file)
        ? fence(readFileSync(file, 'utf8'), 'ts', `File \`src/sigmx/${name}.ts\` (what \`sigmx add\` copies):`)
        : '';
    }
    case 'Add': {
      const item = registry.items.find((i) => i.name === p('name'));
      if (!item) return '';
      const rows = Object.entries(item.exports).map(
        ([exp, written]) => `| \`src/sigmx/${item.file}\` | \`${exp}\` | \`${written}\` |`,
      );
      return `${fence(`npx sigmx add ${item.name}`, 'bash')}\n\n| adds | export | written as |\n|---|---|---|\n${rows.join('\n')}`;
    }
    case 'Table':
      // The registry catalogue (src/components/registry/Table.astro).
      return [
        '| plugin | category | what it does |',
        '|---|---|---|',
        ...registry.items.map(
          (i) => `| [\`${i.name}\`](${mdUrlOf(`registry/${i.name}`)}) | ${i.category} | ${i.description} |`,
        ),
      ].join('\n');
    case 'Sizes':
      return sizesTable(p('plugins') === true);
    case 'Catalog':
      return ctx.links(String(p('dir')));
    case 'SectionOverview':
      return ctx.links(String(p('section')));
    case 'ExampleGallery':
      return ctx.links('examples');
    case 'Steps':
      return renderBody(dedent(el.children), ctx);
    default:
      if (el.children.trim() && !/^\s*<[A-Z][\w.]*[^>]*\/>\s*$/.test(el.children)) return renderBody(el.children, ctx);
      // A live demo with no source attached shows nothing in text.
      if (ctx.scope[el.name] !== PLACEHOLDER) warn(`${ctx.entry.id}: unknown component <${el.name}> dropped`);
      return '';
  }
}

/** Replaces components and `{…}` expressions in MDX prose; fenced and inline code are left alone. */
async function renderBody(src: string, ctx: Ctx): Promise<string> {
  const chunks: (string | Promise<string>)[] = [];
  const fences = [...src.matchAll(FENCE)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
  let i = 0;
  let last = 0;
  while (i < src.length) {
    const fence = fences.find(([start]) => start === i);
    if (fence) {
      i = fence[1];
      continue;
    }
    const c = src[i];
    if (c === '`') {
      // Inline code: skip to the matching run of backticks.
      const run = /^`+/.exec(src.slice(i))?.[0] ?? '`';
      const close = src.indexOf(run, i + run.length);
      i = close < 0 ? i + run.length : close + run.length;
      continue;
    }
    if (c === '<' && /[A-Z]/.test(src[i + 1] ?? '')) {
      const el = readElement(src, i);
      if (el) {
        chunks.push(src.slice(last, i), renderComponent(el, ctx));
        i = last = el.end;
        continue;
      }
    }
    if (c === '{') {
      const end = skipBraces(src, i);
      const expr = src.slice(i + 1, end - 1);
      let value = '';
      if (!/^\s*\/\*[\s\S]*\*\/\s*$/.test(expr)) {
        try {
          value = String(evaluate(expr, ctx.scope));
        } catch (e) {
          warn(`${ctx.entry.id}: {${expr.slice(0, 40)}} did not evaluate: ${(e as Error).message}`);
        }
      }
      chunks.push(src.slice(last, i), value);
      i = last = end;
      continue;
    }
    i++;
  }
  chunks.push(src.slice(last));
  return (await Promise.all(chunks)).join('');
}

// ---------------------------------------------------------------------------------------------
// Pages and bundles.

export async function linksFor(dir: string): Promise<string> {
  const nav = await getNav();
  const { getCollection } = await import('astro:content');
  const titles = new Map((await getCollection('docs')).map((d) => [d.id, d.data.title]));
  const section = nav.find((s) => s.section.id === dir);
  const groups = section
    ? section.groups
    : nav.flatMap((s) => s.groups).filter((g) => g.links[0]?.id.startsWith(`${dir}/`));
  return groups
    .map((g) =>
      [
        g.label && section ? `### ${g.label}` : '',
        ...g.categories.map((c) =>
          [
            c.label ? `${section ? '####' : '###'} ${c.label}` : '',
            c.links
              .map((l) => `- [${titles.get(l.id) ?? l.label}](${mdUrlOf(l.id)}): ${l.description ?? ''}`)
              .join('\n'),
          ]
            .filter(Boolean)
            .join('\n\n'),
        ),
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    .join('\n\n');
}

const absolutize = (md: string) =>
  mapProse(md, (text) => text.replace(/\]\(\/(?!\/)/g, `](${SITE}/`).replace(/href="\/(?!\/)/g, `href="${SITE}/`));

export async function pageMarkdown(entry: Doc, { small = false } = {}): Promise<string> {
  // Plain .md pages are Markdown already: `{` and `<Name>` in them are text, not MDX.
  const mdx = (entry.filePath ?? '').endsWith('.mdx');
  const { scope, rest } = mdx ? buildScope(entry, entry.body ?? '') : { scope: {}, rest: entry.body ?? '' };
  const ctx: Ctx = { entry, scope, small, links: linksFor };
  const body = absolutize(mdx ? await renderBody(rest, ctx) : rest)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const head = [`# ${entry.data.title}`, '', `URL: ${urlOf(entry.id)}`];
  if (entry.data.description) head.push('', `> ${entry.data.description}`);
  return `${head.join('\n')}\n\n${body}\n`;
}

/** Every page in reading order: section by section, sidebar order within each. */
export async function pagesInOrder(): Promise<Doc[]> {
  const { getCollection } = await import('astro:content');
  const docs = await getCollection('docs');
  const nav = await getNav();
  const ids = nav.flatMap((s) => s.flat.map((l) => l.id));
  const byId = new Map(docs.map((d) => [d.id, d]));
  const listed = [...new Set(ids)].flatMap((id) => (byId.has(id) ? [byId.get(id) as Doc] : []));
  const unlisted = docs.filter((d) => !ids.includes(d.id));
  return [...listed, ...unlisted];
}

/** The section ids llms-small keeps: how sigmx works and every plugin, not the example apps. */
const SMALL = new Set(['docs', 'plugins']);
/** Pages llms-small leaves out: section overviews (llms.txt already lists every page) and pages about
 * working on the sigmx repository rather than with it. */
const NOT_SMALL = new Set(['docs', 'plugins', 'docs/guides/testing', 'docs/project/architecture']);

const cache = new Map<string, Promise<string>>();
/** The concatenated docs: every page (`full`) or the docs and plugin reference only (`small`). */
export function bundle(kind: 'full' | 'small'): Promise<string> {
  const hit = cache.get(kind);
  if (hit) return hit;
  const made = (async () => {
    const pages = (await pagesInOrder()).filter(
      (d) => kind === 'full' || (SMALL.has(d.id.split('/')[0]) && !NOT_SMALL.has(d.id)),
    );
    const bodies = await Promise.all(pages.map((d) => pageMarkdown(d, { small: kind === 'small' })));
    const intro = [
      `<!-- sigmx ${VERSION} documentation, ${kind === 'full' ? 'complete' : 'docs and plugin reference only'}. Generated from ${REPO}/tree/main/website/src/content/docs. Index: ${SITE}/llms.txt -->`,
    ];
    return `${intro.join('\n')}\n\n${bodies.join('\n---\n\n')}`;
  })();
  cache.set(kind, made);
  return made;
}

/** The error-code table from the error-handling page: code → meaning and fix. */
export async function errorCodes(): Promise<{ code: number; meaning: string }[]> {
  const { getEntry } = await import('astro:content');
  const page = await getEntry('docs', 'docs/guides/errors');
  if (!page?.body) throw new Error('[llms] docs/guides/errors has no body');
  const rows = [...page.body.matchAll(/^\|\s*`(\d+)`\s*\|\s*(.+?)\s*\|\s*$/gm)].map((m) => ({
    code: Number(m[1]),
    meaning: m[2],
  }));
  if (rows.length === 0) throw new Error('[llms] no error codes found in docs/guides/errors');
  return rows;
}

export const tokens = (s: string) => Math.round(s.length / 4);
