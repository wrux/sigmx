import { getEmDashCollection } from 'emdash';

export interface PostSummary {
  slug: string;
  title: string;
  excerpt: string;
  text: string;
}

export interface PostData {
  title: string;
  excerpt?: string;
  content?: any[];
}

/** Published posts with their Portable Text flattened to plain text for searching and counting. */
export async function loadPosts(): Promise<PostSummary[]> {
  const { entries } = await getEmDashCollection<'posts', PostData>('posts', { orderBy: { title: 'asc' } });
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

export const words = (p: PostSummary): number => `${p.title} ${p.text}`.split(/\s+/).filter(Boolean).length;
