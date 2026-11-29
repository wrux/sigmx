// Every page of the docs as one Markdown file, example apps and component sources included.
import type { APIRoute } from 'astro';
import { bundle } from '../lib/llms';

export const prerender = true;
export const GET: APIRoute = async () =>
  new Response(await bundle('full'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
