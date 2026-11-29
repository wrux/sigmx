import type { APIRoute } from 'astro';
import { move } from '../../../data/inbox';
import { load, respond } from './_view';

export const prerender = false;

const plural = (n: number) => (n === 1 ? '1 conversation' : `${n} conversations`);

/**
 * Archive one message (`?id=`) or the selection. In the Archive folder the same action moves them
 * back to the Inbox. The answer carries a notice whose Undo button posts the batch's token back.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const { box, view } = await load(request);
  const one = url.searchParams.get('id');
  const ids = one ? [one] : view.sel;
  const to = view.folder === 'archive' ? 'inbox' : 'archive';
  const { token, count } = move(box, ids, to);
  if (ids.includes(view.open)) view.open = '';
  if (!one) view.sel = [];
  if (!count) return respond(box, view);
  const text = to === 'archive' ? `${plural(count)} archived` : `${plural(count)} moved to Inbox`;
  return respond(box, view, { text, token });
};
