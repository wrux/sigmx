// The docs and the plugin reference as one Markdown file: enough to write sigmx, without the example
// apps, UI component templates and registry sources that make up most of llms-full.txt.
import type { APIRoute } from 'astro';
import { bundle } from '../lib/llms';

export const prerender = true;
export const GET: APIRoute = async () =>
  new Response(await bundle('small'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
