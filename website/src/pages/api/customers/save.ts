// POST /api/customers/save: validate the draft. If anything is wrong, the form comes back with the
// errors beside their fields and focus on the first. If not, the customer is saved: an edit morphs
// just its row, an addition re-renders the table with the newcomer on top. Either way the dialog
// is closed by patching `_editor`, and a toast confirms it.
import { patchElements, patchSignals, readSignals, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import CustomerRow from '../../../components/examples/customers/CustomerRow.astro';
import EditorForm from '../../../components/examples/customers/EditorForm.astro';
import { focus, render, table, toast, totals } from '../../../components/examples/customers/respond';
import {
  type Customer,
  DEFAULT_VIEW,
  type Draft,
  type Plan,
  query,
  type Status,
  session,
  toView,
  validate,
} from '../../../data/customers';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const signals = await readSignals(request);
  const s = session(signals.crmId);
  const d = (signals.draft ?? {}) as Draft;
  const errors = validate(d, s.customers);
  const first = Object.keys(errors)[0];
  if (first)
    return sse(
      patchElements(await render(EditorForm, { draft: d, errors }), { selector: '#crm-editor-body', mode: 'inner' }),
      focus(first === 'status' ? '#crm-editor-form input[type=radio]:checked' : `#crm-f-${first}`),
    );

  const fields = {
    name: String(d.name).trim(),
    email: String(d.email).trim().toLowerCase(),
    company: String(d.company).trim(),
    plan: d.plan as Plan,
    status: d.status as Status,
    seats: Number(d.seats),
  };
  const existing = s.customers.find((c) => c.id === d.id);
  if (existing) {
    Object.assign(existing, fields);
    // Render the row as it sits on the current page, so its menu still opens the right way.
    const { rows } = query(s.customers, toView(signals));
    const at = rows.findIndex((c) => c.id === existing.id);
    const selected = Array.isArray(signals.selected) && signals.selected.includes(existing.id);
    return sse(
      patchElements(await render(CustomerRow, { c: existing, selected, up: at >= 5 })),
      patchSignals({ _editor: false, ...totals(s) }),
      await toast({ title: 'Changes saved', message: existing.name }),
    );
  }

  const added: Customer = { id: `c${s.next++}`, ...fields, signup: new Date().toISOString().slice(0, 10) };
  s.customers.push(added);
  // Show the newcomer: back to the default view, where the newest signup is the first row.
  return sse(
    patchSignals({ ...DEFAULT_VIEW, _editor: false }),
    ...(await table(s, { ...signals, ...DEFAULT_VIEW }, { fresh: added.id })),
    await toast({ title: 'Customer added', message: `${added.name} · ${added.company}` }),
  );
};
