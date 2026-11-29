// POST /api/customers/delete: remove the customers in `deleting` (one from a row menu, or the
// selection). They are kept aside under a token, and the toast that confirms it offers Undo.
import { patchSignals, readSignals, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { stillThere, table, toast } from '../../../components/examples/customers/respond';
import { type Deleted, session } from '../../../data/customers';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const signals = await readSignals(request);
  const s = session(signals.crmId);
  const ids = stillThere(s, signals.deleting);
  if (!ids.length) return sse(patchSignals({ deleting: [] }));
  // Remember where each one was, so Undo puts them back in the same order.
  const gone: Deleted[] = [];
  for (const [index, customer] of s.customers.entries()) if (ids.includes(customer.id)) gone.push({ customer, index });
  s.customers = s.customers.filter((c) => !ids.includes(c.id));
  const token = crypto.randomUUID().slice(0, 8);
  s.trash.set(token, gone);
  // Keep only the last few batches.
  for (const old of [...s.trash.keys()].slice(0, -5)) s.trash.delete(old);
  const selected = stillThere(s, signals.selected);
  return sse(
    patchSignals({ deleting: [], selected }),
    ...(await table(s, { ...signals, selected })),
    await toast({
      title: gone.length === 1 ? `Deleted ${gone[0].customer.name}` : `Deleted ${gone.length} customers`,
      tone: 'bad',
      undo: token,
    }),
  );
};
