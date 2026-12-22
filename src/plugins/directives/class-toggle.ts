import { dir, render } from '../def.js';

/** `class:active="expr"` or `class="{ active: expr, 'a b': expr }"`. */
export const className = dir('class', 4, (ctx) => {
  const { el, key, cased } = ctx;
  const list = el.classList;
  const applied = new Set<string>(); // classes this directive turned on (and that were not already there)
  render(ctx, (result) => {
    const map: Record<string, unknown> = key ? { [cased('kebab')]: result } : result;
    const seen = new Set<string>();
    for (const k in map) {
      for (const name of k.match(/\S+/g) ?? []) {
        seen.add(name);
        if (map[k]) {
          if (!list.contains(name)) {
            applied.add(name);
            list.add(name);
          }
        } else if (applied.delete(name)) list.remove(name);
      }
    }
    for (const name of applied) if (!seen.has(name) && applied.delete(name)) list.remove(name); // key gone from the object
  });
  return () => list.remove(...applied);
});
