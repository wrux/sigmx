import { dir } from '../def.js';
import { flip } from './motion.js';

/**
 * Animates the element's height open and closed: `collapse="$open"`.
 * Modifier: `__duration.250ms`.
 */
export const collapse = dir('collapse', 6, (ctx) => {
  const el = ctx.el;
  const style = el.style;
  const inert = el.hasAttribute('inert');
  const own = [style.height, style.overflow];
  flip(
    ctx,
    250,
    'ease',
    (open) => {
      const from = `${el.getBoundingClientRect().height}px`; // mid-animation too: a reversal starts where it is
      style.overflow = 'hidden';
      return { height: [from, open ? `${el.scrollHeight}px` : '0px'] };
    },
    (open) => {
      el.toggleAttribute('inert', inert || !open);
      style.overflow = open ? '' : 'hidden';
      style.height = open ? '' : '0px';
    },
  );
  return () => {
    el.toggleAttribute('inert', inert);
    [style.height, style.overflow] = own;
  };
});
