import type { APIRoute } from 'astro';
import { find, setRead } from '../../../data/inbox';
import { load, respond } from './_view';

export const prerender = false;

/** Open a message in the reading pane and mark it read. */
export const POST: APIRoute = async ({ request, url }) => {
  const { box, view } = await load(request);
  const m = find(box, url.searchParams.get('id'));
  if (m) {
    setRead(box, [m.id], true);
    view.open = m.id;
  }
  return respond(box, view);
};
