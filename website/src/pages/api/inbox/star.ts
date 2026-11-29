import type { APIRoute } from 'astro';
import { toggleStar } from '../../../data/inbox';
import { load, respond } from './_view';

export const prerender = false;

/** Star or unstar one message. The button has already flipped; this makes it true. */
export const POST: APIRoute = async ({ request, url }) => {
  const { box, view } = await load(request);
  toggleStar(box, String(url.searchParams.get('id')));
  return respond(box, view);
};
