import { patchElements, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import FeedPage from '../../components/examples/feed/FeedPage.astro';
import { PAGE_SIZE, page, TOTAL } from '../../data/feed';

export const prerender = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const GET: APIRoute = async ({ url }) => {
  const p = Number(url.searchParams.get('page') ?? 1);
  await sleep(500); // pretend this took a while
  const container = await AstroContainer.create();
  const items = await container.renderToString(FeedPage, { props: { posts: page(p) } });
  const last = (p + 1) * PAGE_SIZE >= TOTAL;
  const sentinel = last
    ? '<p id="feed-sentinel" class="py-[.6rem] min-h-6 text-center text-[.85rem] text-muted">That is everything. ✨</p>'
    : `<div id="feed-sentinel" class="py-[.6rem] min-h-6 text-center text-[.85rem] text-muted" data-on-intersect__once="@get('/api/feed?page=${p + 1}')" data-indicator:loading><div class="grid gap-2 *:block *:h-[3.2rem] *:animate-shimmer *:rounded-xl *:bg-[linear-gradient(90deg,var(--color-line),var(--color-bg),var(--color-line))] *:bg-size-[200%_100%]" data-show="$loading"><i></i><i></i><i></i></div></div>`;
  return sse(patchElements(items, { selector: '#feed', mode: 'append' }), patchElements(sentinel));
};
