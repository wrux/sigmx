import type { APIRoute } from 'astro';
import { find, setRead } from '../../../data/inbox';
import { load, respond } from './_view';

export const prerender = false;

/**
 * With `?id=`, toggle one message between read and unread (marking the open one unread closes
 * it). Without, mark every selected message read and clear the selection, as archiving does.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const { box, view } = await load(request);
  const m = find(box, url.searchParams.get('id'));
  if (m) {
    setRead(box, [m.id], m.unread);
    if (m.unread && view.open === m.id) view.open = '';
  } else {
    setRead(box, view.sel, true);
    view.sel = [];
  }
  return respond(box, view);
};
