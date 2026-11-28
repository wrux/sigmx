import type { Ctx } from '../../kernel/contracts.js';
import { dir } from '../def.js';

const enc = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
const url = () => new URL(location.href);

/**
 * Keeps signals and the URL query string in step.
 *
 * Keyed form declares one signal with a default: `query-string:page="1"` creates `page`, reads
 * `?page=` on load when present (otherwise uses the default), writes it whenever it changes, and
 * drops the parameter again when the value is back at the default. The parameter name is the key
 * as written; the signal name is recased as usual.
 *
 * `__history` pushes an entry per change and restores on back/forward.
 */
export const queryString = dir(
  'query-string',
  1,
  ({ key: name, value, mods, evaluate, cased, store, listen, effect }: Ctx & { key: string }) => {
    const push = mods.has('history');
    const path = cased();
    const fallback = value ? evaluate() : '';
    let restoring = false;
    /** Pull the signal from the query; wired to back/forward under `__history`. */
    const read = () => {
      const raw = url().searchParams.get(name);
      let v = raw ?? fallback;
      // The parameter takes the default's type: a string default keeps '007' a string, a number default parses.
      if (raw !== null && typeof fallback !== 'string')
        try {
          v = JSON.parse(raw);
        } catch {}
      store.set(path, v);
    };
    if (!store.has(path) || url().searchParams.has(name)) read();
    effect(() => {
      const u = url();
      const q = u.searchParams;
      const v = store.get(path);
      v === undefined || enc(v) === enc(fallback) ? q.delete(name) : q.set(name, enc(v));
      // Only the query changes; a URL that differs by a bare trailing '?' is left alone.
      if (!restoring && u.search !== location.search) history[push ? 'pushState' : 'replaceState'](null, '', u);
    });
    if (push)
      listen(window, 'popstate', () => {
        restoring = true;
        try {
          read();
        } finally {
          restoring = false;
        }
      });
  },
);
