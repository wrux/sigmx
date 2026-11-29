// Shared by the Inbox endpoints (the leading underscore keeps Astro from routing it): read who is
// asking and what they are looking at, then answer with everything that may have changed.
import { patchElements, patchSignals, readSignals, sse } from '@sigmx/astro/server';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import Toast from '../../../components/examples/inbox/Toast.astro';
import ViewParts from '../../../components/examples/inbox/View.astro';
import { FOLDERS, type Folder, list, type Mailbox, mailbox, type View } from '../../../data/inbox';

/** The selection each view arrived with, to tell whether the answer needs to send it back. */
const arrived = new WeakMap<View, string>();

/** The visitor's mailbox and view, from the signals. `inboxId` picks the mailbox. */
export const load = async (request: Request): Promise<{ box: Mailbox; view: View }> => {
  const s = await readSignals(request);
  const view: View = {
    folder: FOLDERS.some((f) => f.id === s.folder) ? (s.folder as Folder) : 'inbox',
    q: String(s.q ?? '').slice(0, 80),
    sel: Array.isArray(s.sel) ? s.sel.map(String) : [],
    open: String(s.open ?? ''),
  };
  arrived.set(view, view.sel.join());
  return { box: mailbox(String(s.inboxId ?? '')), view };
};

/**
 * One event stream with the folders, the list and the reading pane (morphed by id), the signals
 * the browser shows (`_total`, `_unread`), the selection trimmed to what is still listed, and an
 * optional notice for #inbox-toasts.
 */
export const respond = async (box: Mailbox, view: View, toast?: { text: string; token?: string }) => {
  const rows = list(box, view.folder, view.q);
  const listed = new Set(rows.map((m) => m.id));
  const sel = view.sel.filter((id) => listed.has(id));
  const container = await AstroContainer.create();
  const events = [
    patchElements(await container.renderToString(ViewParts, { props: { box, view: { ...view, sel } } })),
    patchSignals({
      open: view.open,
      // Only send the selection back when it changed, so a box ticked while this was in flight stays ticked.
      ...(sel.join() !== arrived.get(view) && { sel }),
      _total: rows.length,
      _unread: rows.filter((m) => m.unread).length,
    }),
  ];
  if (toast)
    events.push(
      patchElements(await container.renderToString(Toast, { props: toast }), {
        selector: '#inbox-toasts',
        mode: 'inner',
      }),
    );
  return sse(...events);
};
