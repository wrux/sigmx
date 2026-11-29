import type { APIRoute } from 'astro';
import { undo } from '../../../data/inbox';
import { load, respond } from './_view';

export const prerender = false;

/** Put an archived batch back where each message came from. */
export const POST: APIRoute = async ({ request, url }) => {
  const { box, view } = await load(request);
  const n = undo(box, String(url.searchParams.get('batch')));
  return respond(box, view, { text: n ? 'Action undone' : 'Nothing to undo' });
};
