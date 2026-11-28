import { toMs } from '../../kernel/index.js';
import { dir } from '../def.js';

/** Removes the element after a delay: `remove-me="3s"` (default immediately). Handy for toasts. */
export const removeMe = dir('remove-me', 34, ({ el, evaluate, value, error }) => {
  const delay = value ? String(evaluate()) : ''; // a literal delay, or an expression with `__dynamic`
  const ms = delay ? toMs([delay], -1) : 0;
  if (ms < 0) throw error(`15 ${delay}`); // unparsable delay
  const t = setTimeout(() => el.remove(), ms);
  return () => clearTimeout(t);
});
