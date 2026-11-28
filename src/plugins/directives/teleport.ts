import { dir } from '../def.js';

/**
 * Moves the element to another place in the document: `teleport="body"` (a selector).
 * The element and its signals keep working where it lands.
 */
export const teleport = dir('teleport', 38, ({ el, evaluate, error }) => {
  const selector = String(evaluate()); // a literal selector, or an expression with `__dynamic`
  const target = document.querySelector(selector) as (Node & { moveBefore?: (n: Node, b: null) => void }) | null;
  if (!target) throw error(`14 ${selector}`); // no element matches the selector
  // `moveBefore` keeps state and avoids an unmount/remount; fall back to a plain move.
  if (el.parentElement !== target) (target.moveBefore ?? target.insertBefore).call(target, el, null);
});
