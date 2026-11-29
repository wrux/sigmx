import { toMs } from '../../kernel/index.js';
import { dir } from '../def.js';

/** Removes the element after a delay: `remove-me="3s"` (default immediately). Handy for toasts. */
export const removeMe = dir('remove-me', 34, ({ el, evaluate }) => {
  // A literal delay, or an expression with `__dynamic`; no value, or one that is not a delay, removes at once.
  const t = setTimeout(() => el.remove(), toMs([String(evaluate())]));
  return () => clearTimeout(t);
});
