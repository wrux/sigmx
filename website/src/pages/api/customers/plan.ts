// POST /api/customers/plan?plan=pro[&id=c12]: move one customer, or every selected one, to a plan.
import { readSignals, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { PLAN_LABEL } from '../../../components/examples/customers/format';
import { stillThere, table, toast } from '../../../components/examples/customers/respond';
import { PLANS, type Plan, session } from '../../../data/customers';

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const signals = await readSignals(request);
  const s = session(signals.crmId);
  const plan = url.searchParams.get('plan') as Plan;
  if (!PLANS.includes(plan)) return new Response('Unknown plan', { status: 400 });
  const id = url.searchParams.get('id');
  const ids = id ? [id] : stillThere(s, signals.selected);
  const moved = s.customers.filter((c) => ids.includes(c.id) && c.plan !== plan);
  for (const c of moved) c.plan = plan;
  const who = moved.length === 1 ? moved[0].name : `${moved.length} customers`;
  return sse(
    ...(await table(s, signals)),
    await toast({
      title: moved.length ? `Moved ${who} to ${PLAN_LABEL[plan]}` : `Already on ${PLAN_LABEL[plan]}`,
      tone: 'info',
    }),
  );
};
