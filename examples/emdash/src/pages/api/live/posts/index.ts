import { liveContent } from '@sigmx/emdash/live';
import type { APIRoute } from 'astro';

export const prerender = false;

// Open on the index page for as long as it is open. When any post changes in the admin, bump the
// `version` signal; the search box watches it with data-effect and runs the current search again,
// so the list stays right whatever the visitor has typed.
export const GET: APIRoute = ({ request }) =>
  liveContent({
    request,
    filter: { collection: 'posts' },
    render: ({ changes, stream }) => {
      const last = changes.at(-1);
      stream.patchSignals({
        version: last?.at ?? Date.now(),
        edited: last ? `${last.kind}: ${last.slug ?? last.id}` : '',
      });
    },
  });
