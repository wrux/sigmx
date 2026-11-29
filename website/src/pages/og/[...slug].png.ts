// One Open Graph image per content page, rendered at build time: /og/<page path>.png.
// The homepage and the 404 keep the hand-made /og.png.

import { getCollection } from 'astro:content';
import type { APIRoute, GetStaticPaths } from 'astro';
import { hrefOf, locate, slugOf } from '../../lib/nav';
import { renderCard } from '../../lib/og/card';

export const prerender = true;

export const getStaticPaths: GetStaticPaths = async () => {
  const docs = await getCollection('docs');
  return docs.map((entry) => ({ params: { slug: slugOf(entry.id) }, props: { entry } }));
};

export const GET: APIRoute = async ({ props }) => {
  const { entry } = props as { entry: Awaited<ReturnType<typeof getCollection<'docs'>>>[number] };
  const place = await locate(entry.id);
  const parts = [place?.nav.section.label, place?.group?.label, entry.data.category].filter(
    (p, i, all): p is string => !!p && all.indexOf(p) === i,
  );
  const png = await renderCard({
    eyebrow: parts.join('  /  ') || 'sigmx',
    title: entry.data.title,
    description: entry.data.description,
    path: hrefOf(entry.id),
    mono: /^(plugins\/(directives|functions)|docs\/api)\//.test(entry.id),
  });
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
