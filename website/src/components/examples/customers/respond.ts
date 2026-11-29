// What the Customers endpoints have in common: rendering partials, and the events that bring the
// table, the pager and the counts up to date after any change.
import { patchElements, patchSignals, type ServerEvent } from '@sigmx/astro/server';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { mrr, query, type Session, toView } from '../../../data/customers';
import CustomerTable from './CustomerTable.astro';
import { money } from './format';
import Pager from './Pager.astro';
import Toast from './Toast.astro';

export const render = async (
  component: Parameters<AstroContainer['renderToString']>[0],
  props: Record<string, unknown>,
) => (await AstroContainer.create()).renderToString(component, { props });

/** The ids in `selected` that still exist. */
export const stillThere = (s: Session, ids: unknown): string[] =>
  Array.isArray(ids) ? ids.filter((id) => s.customers.some((c) => c.id === id)) : [];

/**
 * Re-render the table and pager for the view the request's signals describe, and patch the page
 * number (clamped to what exists), the totals and the facet counts.
 */
export const table = async (
  s: Session,
  signals: Record<string, any>,
  o: { fresh?: string } = {},
): Promise<ServerEvent[]> => {
  const view = toView(signals);
  const r = query(s.customers, view);
  const selected = stillThere(s, signals.selected);
  const [tableHtml, pagerHtml] = await Promise.all([
    render(CustomerTable, { rows: r.rows, view: { ...view, page: r.page }, selected, fresh: o.fresh }),
    render(Pager, { page: r.page, pages: r.pages, total: r.total }),
  ]);
  return [
    patchElements(tableHtml),
    patchElements(pagerHtml),
    patchSignals({ page: r.page, ...totals(s), _total: r.total, _facets: r.facets }),
  ];
};

/** Signals for the header: how many accounts, and the monthly revenue across all of them. */
export const totals = (s: Session) => ({
  _all: s.customers.length,
  _mrr: money(s.customers.reduce((sum, c) => sum + mrr(c), 0)),
});

let toastSeq = 0;
/** Append a toast to the stack. */
export const toast = async (props: {
  title: string;
  message?: string;
  tone?: 'info' | 'good' | 'bad';
  undo?: string;
}) =>
  patchElements(await render(Toast, { id: props.undo ? `toast-${props.undo}` : `toast-n${++toastSeq}`, ...props }), {
    selector: '#crm-toasts',
    mode: 'append',
  });

/** Move focus with the registry's focus plugin (a `sigmx-focus` event). */
export const focus = (selector: string): ServerEvent => ({ event: 'sigmx-focus', lines: [`selector ${selector}`] });
