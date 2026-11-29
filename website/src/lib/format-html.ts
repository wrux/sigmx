// Lays out rendered HTML for reading: block elements on their own lines and indented, short inline
// content kept together, and attribute values unescaped where HTML allows (Astro writes `&&` as
// `&amp;&amp;`, which is valid but unreadable in an expression).

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);
const INLINE = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'code',
  'em',
  'i',
  'kbd',
  'mark',
  'q',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var',
  'svg',
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'g',
  'use',
]);
const RAW = new Set(['script', 'style', 'textarea', 'pre']);
const WIDTH = 100;

type Node = { tag: string; attrs: string; children: Node[] } | { text: string } | { comment: string };

const unescapeAttrs = (attrs: string) =>
  attrs.replace(
    /="([^"]*)"/g,
    (_, v: string) =>
      `="${v
        .replace(/&amp;(?![a-z]+;|#\d+;|#x[\da-f]+;)/gi, '&')
        .replace(/&#39;/g, "'")
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')}"`,
  );

function parse(html: string): Node[] {
  const root: Node = { tag: '#root', attrs: '', children: [] };
  const stack = [root] as { tag: string; attrs: string; children: Node[] }[];
  const re =
    /<!--([\s\S]*?)-->|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=/>]+(?:="[^"]*"|='[^']*'|=[^\s>]+)?)*)\s*(\/?)>|([^<]+)/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.children.push({ comment: m[1].trim() });
    else if (m[6] !== undefined) top.children.push({ text: m[6] });
    else if (m[2]) {
      const tag = m[3].toLowerCase();
      while (stack.length > 1 && stack[stack.length - 1].tag !== tag) stack.pop();
      if (stack.length > 1) stack.pop();
    } else {
      const tag = m[3].toLowerCase();
      const el = { tag, attrs: unescapeAttrs(m[4] ?? ''), children: [] as Node[] };
      top.children.push(el);
      if (RAW.has(tag)) {
        const end = html.indexOf(`</${tag}>`, re.lastIndex);
        const body = html.slice(re.lastIndex, end === -1 ? undefined : end);
        if (body) el.children.push({ text: body });
        re.lastIndex = end === -1 ? html.length : end + tag.length + 3;
      } else if (!m[5] && !VOID.has(tag)) stack.push(el);
    }
  }
  return root.children;
}

const isInline = (n: Node): boolean => 'text' in n || ('tag' in n && INLINE.has(n.tag) && n.children.every(isInline));

const inlineText = (n: Node): string => {
  if ('text' in n) return n.text.replace(/\s+/g, ' ');
  if ('comment' in n) return `<!-- ${n.comment} -->`;
  const open = `<${n.tag}${n.attrs}>`;
  if (VOID.has(n.tag)) return open;
  return `${open}${n.children.map(inlineText).join('')}</${n.tag}>`;
};

function print(nodes: Node[], depth: number, out: string[]) {
  const pad = '  '.repeat(depth);
  let run: Node[] = [];
  const flush = () => {
    const text = run.map(inlineText).join('').trim();
    if (text) out.push(pad + text);
    run = [];
  };
  for (const n of nodes) {
    if (isInline(n)) {
      run.push(n);
      continue;
    }
    flush();
    if ('comment' in n) {
      out.push(`${pad}<!-- ${n.comment} -->`);
      continue;
    }
    if (!('tag' in n)) continue;
    const open = `<${n.tag}${n.attrs}>`;
    if (VOID.has(n.tag)) {
      out.push(pad + open);
      continue;
    }
    if (RAW.has(n.tag)) {
      out.push(`${pad}${open}${n.children.map((c) => ('text' in c ? c.text : '')).join('')}</${n.tag}>`);
      continue;
    }
    const oneLine = `${pad}${open}${n.children.map(inlineText).join('').trim()}</${n.tag}>`;
    if (n.children.every(isInline) && oneLine.length <= WIDTH + open.length) {
      out.push(oneLine);
      continue;
    }
    out.push(pad + open);
    print(n.children, depth + 1, out);
    out.push(`${pad}</${n.tag}>`);
  }
  flush();
}

export function formatHtml(html: string): string {
  const cleaned = html.replace(/\s(data-astro-[\w-]+)(="[^"]*")?/g, '');
  const out: string[] = [];
  print(parse(cleaned), 0, out);
  return out.join('\n');
}
