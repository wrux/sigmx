// Builds the sidebars, pager, breadcrumbs and section overviews from the docs collection and
// src/lib/sections.ts.
import { type CollectionEntry, getCollection } from 'astro:content';
import { type Group, type Section, sections } from './sections';

export type Doc = CollectionEntry<'docs'>;

export interface NavLink {
  href: string;
  label: string;
  id: string;
  description?: string;
  category?: string;
}

export interface NavCategory {
  /** Empty for pages without a category, listed first. */
  label: string;
  links: NavLink[];
}

export interface NavGroup {
  label: string;
  mono: boolean;
  blurb?: string;
  categories: NavCategory[];
  links: NavLink[];
}

export interface SectionNav {
  section: Section;
  /** The section's own overview page, if it has one. */
  overview?: NavLink;
  groups: NavGroup[];
  /** Every page in sidebar order, for previous and next links. */
  flat: NavLink[];
  /** Where the header tab points: the overview, else the first page. */
  href: string;
}

/** The URL path for an entry: `registry/index` → `registry`. */
export const slugOf = (id: string) => id.replace(/(^|\/)index$/, '');
export const hrefOf = (id: string) => {
  const slug = slugOf(id);
  return slug ? `/${slug}/` : '/';
};
/** The page's Markdown twin, for language models: `/docs/start/installation/` → `/docs/start/installation.md`. */
export const mdHrefOf = (id: string) => `${hrefOf(id).replace(/\/$/, '')}.md`;

// The glob loader drops `/index` from ids, so an index page is known by its file name.
const isIndex = (d: Doc) => /(^|\/)index\.mdx?$/.test(d.filePath ?? '');
/** The directory a page lists under: its own for an index page, else its parent's. */
const dirOf = (d: Doc) =>
  slugOf(d.id)
    .split('/')
    .slice(0, isIndex(d) ? undefined : -1)
    .join('/');

const order = (a: Doc, b: Doc) => {
  if (isIndex(a) !== isIndex(b)) return isIndex(a) ? -1 : 1;
  const ao = a.data.sidebar.order ?? Number.POSITIVE_INFINITY;
  const bo = b.data.sidebar.order ?? Number.POSITIVE_INFINITY;
  return ao - bo || a.id.localeCompare(b.id);
};

const link = (doc: Doc, overview = false): NavLink => ({
  href: hrefOf(doc.id),
  label: overview ? 'Overview' : (doc.data.sidebar.label ?? doc.data.title),
  id: doc.id,
  description: doc.data.description,
  category: doc.data.category,
});

function buildGroup(docs: Doc[], g: Group, section: Section): NavGroup {
  // A directory whose index is the section overview lists only its other pages here.
  const indexTaken = section.groups.some((o) => o !== g && !o.label && o.dir === g.dir);
  const pages = docs.filter((d) => dirOf(d) === g.dir && !(indexTaken && isIndex(d))).sort(order);
  const links = pages.map((d) => link(d, isIndex(d)));
  const known = g.categories ?? [];
  const categories: NavCategory[] = [
    { label: '', links: links.filter((l) => !l.category || !known.includes(l.category)) },
  ];
  for (const c of known) categories.push({ label: c, links: links.filter((l) => l.category === c) });
  const used = categories.filter((c) => c.links.length > 0);
  return {
    label: g.label,
    mono: g.mono ?? false,
    blurb: g.blurb,
    categories: used,
    links: used.flatMap((c) => c.links),
  };
}

let cache: SectionNav[] | undefined;

export async function getNav(): Promise<SectionNav[]> {
  if (cache) return cache;
  const docs = await getCollection('docs');
  cache = sections.map((section) => {
    const overviewDoc = section.groups.find((g) => !g.label)
      ? docs.find((d) => isIndex(d) && dirOf(d) === section.id)
      : undefined;
    const overview = overviewDoc && link(overviewDoc, true);
    const groups = section.groups.filter((g) => g.label).map((g) => buildGroup(docs, g, section));
    const flat = [...(overview ? [overview] : []), ...groups.flatMap((g) => g.links)];
    return { section, overview, groups, flat, href: flat[0]?.href ?? '/' };
  });
  return cache;
}

export async function locate(id: string) {
  const nav = await getNav();
  for (const s of nav) {
    if (s.overview?.id === id) return { nav: s, group: undefined, link: s.overview };
    for (const g of s.groups) {
      const l = g.links.find((x) => x.id === id);
      if (l) return { nav: s, group: g, link: l };
    }
  }
  return undefined;
}
