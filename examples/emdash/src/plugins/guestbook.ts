// A native EmDash plugin with two sigmx routes. EmDash mounts them at
// /_emdash/api/plugins/guestbook/entries (GET) and /_emdash/api/plugins/guestbook/sign (POST).
//
// Plugin routes cannot send text/html or stream, so `sigmxRoute()` sends what the handler returns
// as one buffered batch of sigmx events: the new list as a patch-elements event and the reset form
// as a patch-signals event.
import { patchElements, patchSignals, sigmxRoute } from '@sigmx/emdash/plugin';
import { definePlugin } from 'emdash';

export interface Entry {
  name: string;
  message: string;
  createdAt: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** The list, with the id the page and the patch share. Also rendered by the page itself. */
export const renderEntries = (entries: Entry[]): string =>
  `<ul id="guestbook" class="list">${
    entries
      .map(
        (e) =>
          `<li class="grid gap-0.5"><b class="text-bright">${esc(e.name)}</b><span class="text-soft">${esc(e.message)}</span></li>`,
      )
      .join('') || '<li class="text-faint">No one has signed yet.</li>'
  }</ul>`;

const latest = async (ctx: any): Promise<Entry[]> => {
  const page = await ctx.storage.entries.query({ orderBy: { createdAt: 'desc' }, limit: 10 });
  return page.items.map((i: { data: Entry }) => i.data);
};

export function createPlugin() {
  return definePlugin({
    id: 'guestbook',
    version: '0.1.0',
    storage: { entries: { indexes: ['createdAt'] } },
    routes: {
      // GET: the page loads the list on init.
      entries: sigmxRoute({
        public: true,
        methods: ['GET'],
        handler: async ({ ctx }) => patchElements(renderEntries(await latest(ctx))),
      }),
      // POST: the form's signals arrive as the JSON body.
      sign: sigmxRoute({
        public: true,
        methods: ['POST'],
        handler: async ({ signals, ctx }) => {
          const name = String(signals.name ?? '')
            .trim()
            .slice(0, 60);
          const message = String(signals.message ?? '')
            .trim()
            .slice(0, 280);
          // A validation problem goes back as a signal the form shows, not as an HTTP error.
          if (!name || !message) return patchSignals({ error: 'Add a name and a message.' });
          await ctx.storage.entries.put(crypto.randomUUID(), { name, message, createdAt: new Date().toISOString() });
          return [patchElements(renderEntries(await latest(ctx))), patchSignals({ name: '', message: '', error: '' })];
        },
      }),
    },
  });
}
