import { kebab } from '../../kernel/index.js';
import { dir, render } from '../def.js';

/** `style:color="expr"` or `style="{ color: expr }"`. Falsy values (except 0) restore the original. */
export const style = dir('style', 4, (ctx) => {
  const { el, key } = ctx;
  const css = el.style;
  const original = new Map<string, string>();
  const put = (prop: string, v: unknown) => {
    if (!original.has(prop)) original.set(prop, css.getPropertyValue(prop));
    const next = v || v === 0 ? String(v) : (original.get(prop) as string);
    if (css.getPropertyValue(prop) !== next) css.setProperty(prop, next);
  };
  render(ctx, (result) => {
    // The key is used as written (HTML has already lowercased it), so `style:--accent` keeps its dashes.
    if (key) return put(key, result);
    const seen = new Set<string>();
    for (const k of Object.keys(result ?? {})) {
      const prop = k.startsWith('--') ? k : kebab(k);
      seen.add(prop);
      put(prop, result[k]);
    }
    for (const prop of original.keys()) if (!seen.has(prop)) put(prop, '');
  });
  return () => {
    for (const prop of original.keys()) put(prop, ''); // '' puts the original back
  };
});
