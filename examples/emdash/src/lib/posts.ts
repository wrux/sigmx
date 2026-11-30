import { getEmDashCollection } from 'emdash';

export interface PostSummary {
  slug: string;
  title: string;
  excerpt: string;
  text: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Published posts with their Portable Text flattened to plain text for searching and counting. */
export async function loadPosts(): Promise<PostSummary[]> {
  const { entries } = await getEmDashCollection('posts', { orderBy: { title: 'asc' } });
  return entries.map((p) => ({
    slug: p.id,
    title: p.data.title,
    excerpt: p.data.excerpt ?? '',
    text: (p.data.content ?? [])
      .flatMap((b: any) => (Array.isArray(b.children) ? b.children.map((c: any) => c.text ?? '') : []))
      .join(' '),
  }));
}

export const matches = (posts: PostSummary[], q: string): PostSummary[] => {
  const needle = q.trim().toLowerCase();
  if (!needle) return posts;
  return posts.filter((p) => `${p.title} ${p.excerpt} ${p.text}`.toLowerCase().includes(needle));
};

/** The results list. The page renders it first; the search endpoint morphs it by id. */
export const renderResults = (posts: PostSummary[]): string =>
  `<ul id="results" class="list" data-class="{ 'opacity-40': $stale }">${
    posts
      .map(
        (p) =>
          `<li class="grid gap-0.5"><a class="font-medium text-bright hover:text-accent" href="/posts/${encodeURIComponent(p.slug)}">${esc(p.title)}</a><span class="text-sm text-muted">${esc(p.excerpt)}</span></li>`,
      )
      .join('') || '<li class="text-faint">No posts match.</li>'
  }</ul>`;

export const words = (p: PostSummary): number => `${p.title} ${p.text}`.split(/\s+/).filter(Boolean).length;

export const renderDigestRow = (p: PostSummary): string =>
  `<li class="flex justify-between gap-4"><span class="text-soft">${esc(p.title)}</span><span class="font-mono text-sm text-muted tabular-nums">${words(p)} words</span></li>`;
