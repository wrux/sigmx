// data-scroll-lock: stops the page scrolling behind a modal, a sheet or a full-screen menu. A modal
// <dialog> makes the page inert but not still: the wheel, a trackpad or a touch drag on the
// backdrop scrolls the document underneath. With no value, the lock follows the element itself:
//
//   <dialog id="cart" data-dialog data-scroll-lock>…</dialog>       while the dialog is open
//   <div id="nav" data-scroll-lock>…</div>                          while it has data-open (a disclosure panel)
//   <div data-scroll-lock="$_menu.open">…</div>                     while the expression is truthy
//
// Locking hides the root element's overflow and pads <body> by the width of the scrollbar it
// removes, so the page does not jump sideways; the same width is set as `--scroll-lock-gap` on
// <html> for fixed-position elements (a header) to pad themselves by. A root with
// `scrollbar-gutter: stable` keeps its gutter, so no padding is added. Locks are counted across
// every element: with a sheet open over a dialog, the page stays still until both have closed. An
// element removed while it holds the lock (a morph, a navigation) lets go of it.
import { attribute } from 'sigmx';

let holders = 0;
let saved: { overflow: string; padding: string; gap: string; priority: string } | undefined;

const lock = () => {
  if (holders++) return;
  const html = document.documentElement;
  const body = document.body;
  const gap = Math.max(0, innerWidth - html.clientWidth);
  saved = {
    overflow: html.style.overflow,
    padding: body.style.paddingRight,
    gap: html.style.getPropertyValue('--scroll-lock-gap'),
    priority: html.style.getPropertyPriority('--scroll-lock-gap'),
  };
  if (gap && !getComputedStyle(html).scrollbarGutter?.startsWith('stable')) {
    body.style.paddingRight = `calc(${getComputedStyle(body).paddingRight} + ${gap}px)`;
    html.style.setProperty('--scroll-lock-gap', `${gap}px`);
  }
  html.style.overflow = 'hidden';
};

const unlock = () => {
  if (!holders || --holders || !saved) return;
  const html = document.documentElement;
  html.style.overflow = saved.overflow;
  html.style.setProperty('--scroll-lock-gap', saved.gap, saved.priority);
  document.body.style.paddingRight = saved.padding;
  saved = undefined;
};

export const scrollLock = attribute({
  name: 'scroll-lock',
  key: 'forbidden',
  mount(ctx) {
    const el = ctx.el;
    let held = false;
    const set = (on: boolean) => {
      if (on === held) return;
      held = on;
      on ? lock() : unlock();
    };

    if (ctx.value.trim()) ctx.effect(() => set(!!ctx.evaluate()));
    else {
      const attr = el instanceof HTMLDialogElement ? 'open' : 'data-open';
      const sync = () => set(el.hasAttribute(attr));
      sync();
      const watch = new MutationObserver(sync);
      watch.observe(el, { attributes: true, attributeFilter: [attr] });
      ctx.cleanup(() => watch.disconnect());
    }
    return () => set(false);
  },
});
