import { dir } from '../def.js';

const parse = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};
const enc = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
const params = () => new URLSearchParams(location.search);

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
export const queryString = dir('query-string', 1, ({ key, value, mods, evaluate, cased, store, listen, effect }) => {
  const history = mods.has('history');
  const name = key as string;
  const path = cased();
  const fallback = value ? evaluate() : '';
  let restoring = false;
  /** Pull the signal from the query; wired to back/forward under `__history`. */
  const read = () => {
    const raw = params().get(name);
    // The parameter takes the default's type: a string default keeps '007' a string, a number default parses.
    store.set(path, raw === null ? fallback : typeof fallback === 'string' ? raw : parse(raw));
  };
  if (!store.has(path) || params().has(name)) read();
  effect(() => {
    const q = params();
    const v = store.get(path);
    v === undefined || enc(v) === enc(fallback) ? q.delete(name) : q.set(name, enc(v));
    if (restoring) return;
    const qs = String(q);
    const url = `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`;
    if (url !== location.pathname + location.search + location.hash)
      window.history[history ? 'pushState' : 'replaceState'](null, '', url);
  });
  if (history)
    listen(window, 'popstate', () => {
      restoring = true;
      try {
        read();
      } finally {
        restoring = false;
      }
    });
});
