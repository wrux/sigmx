import { toMs } from '../../kernel/index.js';
import { dir } from '../def.js';

/**
 * Animates the element's height open and closed: `collapse="$open"`.
 * Modifier: `__duration.250ms`.
 */
export const collapse = dir('collapse', 6, ({ el, mods, evaluate, effect }) => {
  const style = el.style;
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? -1 : toMs(mods.get('duration'), 250);
  const own = [style.height, style.overflow, style.transition];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ms = -1; // the first outcome applies at once
  let last: boolean | undefined;
  const settle = (open: boolean) => {
    style.transition = '';
    style.overflow = open ? '' : 'hidden';
    style.height = open ? '' : '0px';
  };
  effect(() => {
    const open = !!evaluate();
    if (open === last) return;
    last = open;
    clearTimeout(timer);
    const d = ms;
    ms = duration;
    if (d < 0) return settle(open);
    const from = `${el.getBoundingClientRect().height}px`;
    style.overflow = 'hidden';
    style.height = open ? '0px' : from;
    void el.getBoundingClientRect(); // commit the start height before transitioning
    style.transition = `height ${d}ms ease`;
    style.height = open ? `${el.scrollHeight}px` : '0px';
    timer = setTimeout(settle, d + 20, open);
  });
  return () => {
    clearTimeout(timer);
    [style.height, style.overflow, style.transition] = own;
  };
});
