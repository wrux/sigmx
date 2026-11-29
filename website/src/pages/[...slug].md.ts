// The Markdown twin of every page: /plugins/directives/show/ is also /plugins/directives/show.md.

import { getCollection } from 'astro:content';
import type { APIRoute, GetStaticPaths } from 'astro';
import { pageMarkdown } from '../lib/llms';
import { type Doc, mdHrefOf } from '../lib/nav';

export const prerender = true;

export const getStaticPaths: GetStaticPaths = async () => {
  const docs = await getCollection('docs');
  return docs.map((entry) => ({ params: { slug: mdHrefOf(entry.id).slice(1, -3) }, props: { entry } }));
};

export const GET: APIRoute = async ({ props }) =>
  new Response(await pageMarkdown((props as { entry: Doc }).entry), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
