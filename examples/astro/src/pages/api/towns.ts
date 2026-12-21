import { patchElements, patchSignals, readSignals, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';

export const prerender = false;
const towns = ['Bath', 'Bristol', 'Cardiff', 'Exeter', 'Oxford'];

// Two events in one response: morph the new list over <ul id="towns">, then reset the
// `stale` signal the page set when typing began so the results fade back in.
export const GET: APIRoute = async ({ request }) => {
  const { q = '' } = await readSignals(request);
  const matches = towns.filter((t) => t.toLowerCase().includes(String(q).toLowerCase()));
  const items = matches.map((t) => `<li>${t}</li>`).join('') || '<li class="text-muted">No towns match.</li>';
  const list = `<ul id="towns" aria-label="Towns" aria-live="polite" class="list" data-class="{ 'opacity-40': $stale }">${items}</ul>`;
  return sse(patchElements(list), patchSignals({ stale: false }));
};
