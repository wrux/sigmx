import { dir, render } from '../def.js';

const put = (el: Element, name: string, v: unknown) => {
  if (name.startsWith('aria-') && typeof v === 'boolean') v = String(v);
  if (v === false || v == null) el.removeAttribute(name);
  else {
    const value = v === true ? '' : String(v);
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
};

/** `attr:title="expr"` or `attr="{ title: expr }"`. true → present, false/null → removed. */
export const attr = dir('attr', 4, (ctx) => {
  const { el, key, cased } = ctx;
  render(ctx, (result) => {
    const map: Record<string, unknown> = key ? { [cased('kebab')]: result } : result;
    for (const k in map) put(el, k, map[k]);
  });
});
