import { toMs } from '../../kernel/index.js';
import { dir } from '../def.js';

/**
 * Shows and hides with a fade: `transition="$open"`. Modifier: `__duration.200ms`.
 */
export const transition = dir('transition', 6, ({ el, mods, evaluate, effect }) => {
  const style = el.style;
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : toMs(mods.get('duration'), 200);
  const own = style.display;
  const initial = own === 'none' ? '' : own;
  let anim: Animation | undefined;
  let first = true;
  let last: boolean | undefined;
  effect(() => {
    const open = !!evaluate();
    if (open === last) return; // a dependency changed but the outcome did not: leave the element alone
    last = open;
    anim?.cancel();
    const fade = !first && el.animate;
    first = false;
    if (open || !fade) style.display = open ? initial : 'none';
    if (fade) {
      anim = el.animate([{ opacity: +!open }, { opacity: +open }], { duration, easing: 'ease-out', fill: 'forwards' });
      anim.onfinish = () => {
        anim?.cancel();
        if (!open) style.display = 'none';
      };
    }
  });
  return () => {
    anim?.cancel();
    style.display = own; // the element's own inline display comes back when the directive goes
  };
});
