// data-stickfit: a sticky sidebar that may be taller than the window. Stuck by its top, a tall
// sidebar can never be read to its foot until the page runs out; with this, when it is taller than
// the window it sticks by its foot instead, scrolling with the page until its last line is in
// view. A sidebar that fits keeps its own top offset. It measures again whenever the sidebar or the
// window changes size (a panel opening, fonts arriving). Elements that are not `position: sticky`
// (say, below a breakpoint) are left alone.
//
//   <aside class="sticky top-20" data-stickfit>…</aside>
//   <aside class="sticky top-20" data-stickfit__gap.40>…</aside>   40px under the foot instead of 24
import { attribute } from 'sigmx';

export const stickfit = attribute({
  name: 'stickfit',
  literal: true,
  value: 'forbidden',
  mount(ctx) {
    const el = ctx.el as HTMLElement;
    const gap = Number.parseFloat(ctx.mods.get('gap')?.[0] ?? '') || 24;
    // An inline `top` the author wrote is theirs: put it back before each measure, never erase it.
    const own = el.style.top;
    const fit = () => {
      el.style.top = own;
      const style = getComputedStyle(el);
      if (style.position !== 'sticky') return;
      const top = Number.parseFloat(style.top) || 0;
      if (el.offsetHeight + top + gap > innerHeight) el.style.top = `${innerHeight - el.offsetHeight - gap}px`;
    };
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(el);
    ctx.listen(window, 'resize', fit, { passive: true });
    return () => {
      sizes.disconnect();
      el.style.top = own;
    };
  },
});
