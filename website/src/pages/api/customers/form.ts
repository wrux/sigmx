// GET /api/customers/form?id=c12: the edit form for one customer, or an empty one without an id.
// The draft signals go first, so the fields bind to the new values as the form is morphed in.
import { patchElements, patchSignals, readSignals, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import EditorForm from '../../../components/examples/customers/EditorForm.astro';
import { render } from '../../../components/examples/customers/respond';
import { type Draft, session } from '../../../data/customers';

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const signals = await readSignals(request);
  const found = session(signals.crmId).customers.find((c) => c.id === url.searchParams.get('id'));
  const draft: Draft = found
    ? {
        id: found.id,
        name: found.name,
        email: found.email,
        company: found.company,
        plan: found.plan,
        status: found.status,
        seats: found.seats,
      }
    : { id: '', name: '', email: '', company: '', plan: 'starter', status: 'trial', seats: 5 };
  return sse(
    patchSignals({ draft }),
    patchElements(await render(EditorForm, { draft }), { selector: '#crm-editor-body', mode: 'inner' }),
  );
};
