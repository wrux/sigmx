import { componentPatch } from '@sigmx/emdash/render';
import { patchSignals, readSignals, sse } from '@sigmx/emdash/server';
import type { APIRoute } from 'astro';
import Results from '../../components/Results.astro';
import { loadPosts, matches } from '../../lib/posts';

export const prerender = false;

// GET /api/search?sigmx={"q":"…"}: render the same <Results> component the page uses, morph it
// over <ul id="results">, and clear the `stale` flag the page set while typing, in one response.
export const GET: APIRoute = async ({ request, locals }) => {
  const { q = '' } = await readSignals(request);
  const hits = matches(await loadPosts(), String(q));
  return sse(
    await componentPatch(Results, { props: { posts: hits }, request, locals }),
    patchSignals({ stale: false, hits: hits.length }),
  );
};
