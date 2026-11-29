import type { APIRoute } from 'astro';
import { load, respond } from './_view';

export const prerender = false;

/** The current folder, filtered by the search box. Called when you type or change folder. */
export const GET: APIRoute = async ({ request }) => {
  const { box, view } = await load(request);
  return respond(box, view);
};
