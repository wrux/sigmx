import { json, patchElements, patchSignals, readSignals, removeElements, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import FeedPage from '../../components/examples/feed/FeedPage.astro';
import Sentinel from '../../components/examples/feed/Sentinel.astro';
import { arrivals, compose, find, isLast, page, visitor } from '../../data/feed';

export const prerender = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX = 280;

// Every request carries the visitor's feedId, a signal the page creates once and keeps in
// localStorage, so likes and posts are theirs alone and survive a reload.
const who = async (request: Request) => visitor(String((await readSignals(request)).feedId ?? ''));
const render = async (c: AstroContainer, Component: any, props: Record<string, unknown> = {}) =>
  c.renderToString(Component, { props });

export const GET: APIRoute = async ({ request, url }) => {
  const v = await who(request);
  const c = await AstroContainer.create();
  const action = url.searchParams.get('action');

  // Polled every few seconds: how many posts are waiting behind the pill.
  if (action === 'poll') return json({ fresh: arrivals(v) });

  // The pill was clicked: the waiting posts go on top of the list.
  if (action === 'new') {
    const posts = v.pending.splice(0);
    v.top.unshift(...posts);
    return sse(
      patchElements(await render(c, FeedPage, { posts, liked: v.liked }), { selector: '#feed', mode: 'prepend' }),
      patchSignals({ fresh: 0 }),
    );
  }

  // A page of the timeline, appended, and the sentinel morphed to point at the next one.
  const p = Math.max(0, Number(url.searchParams.get('page') ?? 0));
  await sleep(p ? 600 : 250); // pretend this took a while
  const items = await render(c, FeedPage, { posts: page(v, p), liked: v.liked });
  const sentinel = await render(c, Sentinel, { next: isLast(p) ? undefined : p + 1 });
  return sse(
    patchElements(items, { selector: '#feed', mode: 'append' }),
    patchElements(sentinel),
    patchSignals({ likedCount: v.liked.size }),
  );
};

export const POST: APIRoute = async ({ request, url }) => {
  const signals = await readSignals(request);
  const v = visitor(String(signals.feedId ?? ''));
  const c = await AstroContainer.create();

  // Like or unlike: the post is re-rendered and morphed by id.
  if (url.searchParams.get('action') === 'like') {
    const post = find(v, Number(url.searchParams.get('id')));
    if (!post) return new Response(null, { status: 204 });
    v.liked.has(post.id) ? v.liked.delete(post.id) : v.liked.add(post.id);
    return sse(
      patchElements(await render(c, FeedPage, { posts: [post], liked: v.liked })),
      patchSignals({ likedCount: v.liked.size }),
    );
  }

  // A new post from the composer: validated, stored, prepended, and the composer cleared.
  const text = String(signals.compose ?? '').trim();
  if (!text) return json({ postError: 'Write something first.' });
  if (text.length > MAX) return json({ postError: `That is ${text.length - MAX} characters too long.` });
  await sleep(300);
  const post = compose(v, text);
  return sse(
    patchElements(await render(c, FeedPage, { posts: [post], liked: v.liked }), { selector: '#feed', mode: 'prepend' }),
    patchSignals({ compose: '', postError: '' }),
  );
};

// Delete one of your own posts.
export const DELETE: APIRoute = async ({ request, url }) => {
  const v = await who(request);
  const id = Number(url.searchParams.get('id'));
  const i = v.top.findIndex((p) => p.id === id && p.mine);
  if (i < 0) return new Response(null, { status: 204 });
  v.top.splice(i, 1);
  return sse(removeElements(`#post-${id}`));
};
