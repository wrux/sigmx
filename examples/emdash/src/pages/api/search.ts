import { patchElements, patchSignals, readSignals, sse } from '@sigmx/emdash/server';
import type { APIRoute } from 'astro';
import { loadPosts, matches, renderResults } from '../../lib/posts';

export const prerender = false;

// GET /api/search?sigmx={"q":"…"}: morph the results list over <ul id="results"> and clear the
// `stale` flag the page set while typing, in one response.
export const GET: APIRoute = async ({ request }) => {
  const { q = '' } = await readSignals(request);
  const hits = matches(await loadPosts(), String(q));
  return sse(patchElements(renderResults(hits)), patchSignals({ stale: false, hits: hits.length }));
};
