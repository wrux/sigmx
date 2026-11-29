// POST /api/customers/undo?batch=…: put a deleted batch back where it was, and swap its toast for
// one that says so.
import { readSignals, removeElements, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { table, toast } from '../../../components/examples/customers/respond';
import { session } from '../../../data/customers';

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const signals = await readSignals(request);
  const s = session(signals.crmId);
  const token = url.searchParams.get('batch') ?? '';
  const batch = s.trash.get(token);
  if (!batch)
    return sse(
      removeElements(`#toast-${token.replace(/\W/g, '')}`),
      await toast({ title: 'Nothing to undo', tone: 'info' }),
    );
  s.trash.delete(token);
  for (const { customer, index } of batch) s.customers.splice(Math.min(index, s.customers.length), 0, customer);
  return sse(
    removeElements(`#toast-${token}`),
    ...(await table(s, signals)),
    await toast({
      title: batch.length === 1 ? `Restored ${batch[0].customer.name}` : `Restored ${batch.length} customers`,
    }),
  );
};
