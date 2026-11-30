// A sandboxed plugin written with @sigmx/emdash/plugin. EmDash's plugin CLI bundles it, and the
// tests run it in a Worker Loader isolate behind EmDash's production route dispatcher.
import {
  patchElements,
  patchSignals,
  pluginHtml,
  pluginSignals,
  type StandardSchema,
  sigmxRoute,
} from '@sigmx/emdash/plugin';
import type { SandboxedPlugin } from 'emdash/plugin';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const named: StandardSchema<{ name: string }> = {
  '~standard': {
    validate: (v) => {
      const name = (v as { name?: unknown })?.name;
      return typeof name === 'string' && name.trim()
        ? { value: { name: name.trim() } }
        : { issues: [{ message: 'name is required', path: ['name'] }] };
    },
  },
};

const plugin: SandboxedPlugin = {
  routes: {
    // GET with signals in the `sigmx` query parameter: HTML and signals in one batch.
    search: sigmxRoute({
      public: true,
      methods: ['GET'],
      handler: ({ signals, isRequest }) => [
        patchElements(`<ul id="hits"><li>${esc(String(signals.q ?? ''))}</li></ul>`),
        patchSignals({ searched: true, isRequest }),
      ],
    }),
    // POST with a JSON body, through plugin storage and back.
    sign: sigmxRoute({
      public: true,
      methods: ['POST'],
      schema: named,
      handler: async ({ signals, ctx }) => {
        await ctx.storage.entries.put('e1', { name: signals.name, createdAt: '2026-01-01T00:00:00Z' });
        const saved = (await ctx.storage.entries.get('e1')) as { name: string } | null;
        return patchSignals({ saved: saved?.name ?? null });
      },
    }),
    // The lower-level helpers, returned as they are.
    targeted: sigmxRoute({
      public: true,
      handler: () => pluginHtml('<li>row</li>', { selector: '#rows', mode: 'append' }),
    }),
    merged: sigmxRoute({ public: true, handler: () => pluginSignals({ count: 3 }) }),
    // Private: EmDash requires a signed-in caller and the CSRF header.
    secret: sigmxRoute({
      methods: ['POST'],
      handler: () => patchSignals({ secret: 'ok' }),
    }),
  },
};

export default plugin;
