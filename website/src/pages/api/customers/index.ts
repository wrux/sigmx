// GET /api/customers: the table for the view in the signals (search, sort, page, filters).
import { readSignals, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { table } from '../../../components/examples/customers/respond';
import { session } from '../../../data/customers';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const signals = await readSignals(request);
  return sse(...(await table(session(signals.crmId), signals)));
};
