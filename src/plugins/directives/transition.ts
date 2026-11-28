import { dir } from '../def.js';
import { flip } from './motion.js';

/**
 * Shows and hides with a fade: `transition="$open"`. Modifier: `__duration.200ms`.
 */
export const transition = dir('transition', 6, (ctx) => {
  const style = ctx.el.style;
  const own = style.display;
  const initial = own === 'none' ? '' : own;
  flip(
    ctx,
    200,
    'ease-out',
    (open) => {
      style.display = initial; // visible while it fades either way
      return [{ opacity: +!open }, { opacity: +open }];
    },
    (open) => {
      style.display = open ? initial : 'none';
    },
  );
  return () => {
    style.display = own; // the element's own inline display comes back when the directive goes
  };
});
