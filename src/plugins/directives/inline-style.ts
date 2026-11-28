import { kebab } from '../../kernel/index.js';
import { dir } from '../def.js';

/** `style:color="expr"` or `style="{ color: expr }"`. Falsy values (except 0) restore the original. */
export const style = dir('style', 4, ({ el, key, evaluate, effect }) => {
  const css = el.style;
  const original = new Map<string, string>();
  const put = (prop: string, v: unknown) => {
    if (!original.has(prop)) original.set(prop, css.getPropertyValue(prop));
    css.setProperty(prop, v || v === 0 ? String(v) : (original.get(prop) as string));
  };
  effect(() => {
    // The key is used as written (HTML has already lowercased it), so `style:--accent` keeps its dashes.
    const map: Record<string, unknown> = key ? { [key]: evaluate() } : evaluate();
    for (const prop of original.keys()) if (!(prop in map)) put(prop, '');
    for (const prop in map) put(prop.startsWith('--') ? prop : kebab(prop), map[prop]);
  });
  return () => {
    for (const prop of original.keys()) put(prop, ''); // '' puts the original back
  };
});
