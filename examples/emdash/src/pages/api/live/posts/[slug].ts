import { liveContent } from '@sigmx/emdash/live';
import { componentPatch } from '@sigmx/emdash/render';
import type { APIRoute } from 'astro';
import { getEmDashEntry } from 'emdash';
import PostBody from '../../../../components/PostBody.astro';

export const prerender = false;

// Open on a post page. Whenever this post is saved, published, unpublished or deleted in the
// admin, read it again and morph a fresh <PostBody> over <article id="post">. liveContent runs each
// render in a fresh EmDash request context, so getEmDashEntry sees the change.
export const GET: APIRoute = ({ request, locals, params }) => {
  const slug = params.slug ?? '';
  return liveContent({
    request,
    filter: (c) => c.collection === 'posts' && (c.slug === slug || c.id === slug || c.slug == null),
    render: async ({ stream }) => {
      const { entry } = await getEmDashEntry('posts', slug);
      stream.send(await componentPatch(PostBody, { props: { post: entry ?? null }, request, locals }));
      stream.patchSignals({ updated: new Date().toLocaleTimeString('en-GB') });
    },
  });
};
