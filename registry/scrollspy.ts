// data-scrollspy: an in-page nav whose links show which section the reader is in. The element
// carrying the attribute is the nav; each link in it that names a fragment follows that section.
//
//   <nav data-scrollspy>
//     <ul class="toc"><li><a href="#overview">Overview</a></li><li><a href="#pricing">Pricing</a></li></ul>
//   </nav>
//
// The current link carries `aria-current="location"`; style it from that. A section counts as
// reached once its top passes the line a link would scroll it to: the document's
// `scroll-padding-top` plus the section's own `scroll-margin-top`. At the foot of the page the last
// section wins even if it can never reach its line. When the links scroll sideways (a narrow
// screen), the current one is brought into the middle of its scroller, smoothly unless the reader
// prefers reduced motion. The value is unused.
import { attribute } from 'sigmx';

type Pair = { a: HTMLAnchorElement; el: HTMLElement };

const sectionFor = (a: HTMLAnchorElement): HTMLElement | null => {
  try {
    return document.getElementById(decodeURIComponent(a.hash.slice(1)));
  } catch {
    return null; // a malformed escape in the href
  }
};

export const scrollspy = attribute({
  name: 'scrollspy',
  literal: true,
  mount(ctx) {
    const nav = ctx.el;
    const pairs: Pair[] = [...nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
      .map((a) => ({ a, el: sectionFor(a) }))
      .filter((p): p is Pair => !!p.el);
    if (!pairs.length) return;

    // The links' horizontal scroller, found when needed: at mount the fonts may not have arrived
    // and the list may not overflow yet.
    const scroller = () =>
      [...nav.querySelectorAll<HTMLElement>('*')].find(
        (e) => e.scrollWidth > e.clientWidth && /auto|scroll/.test(getComputedStyle(e).overflowX),
      );
    const quiet = matchMedia('(prefers-reduced-motion: reduce)');
    let current: Pair | undefined;
    const centre = () => {
      const box = current && scroller();
      if (!box || !current) return;
      const left = current.a.offsetLeft - (box.clientWidth - current.a.offsetWidth) / 2;
      box.scrollTo({ left: Math.max(0, left), behavior: quiet.matches ? 'auto' : 'smooth' });
    };
    const show = (p: Pair) => {
      if (p === current) return;
      current = p;
      for (const q of pairs) {
        if (q === p) q.a.setAttribute('aria-current', 'location');
        else q.a.removeAttribute('aria-current');
      }
      centre();
    };
    document.fonts?.ready.then(centre);

    const padding = () => Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const line = (el: HTMLElement) => padding() + (Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
    let pending: ReturnType<typeof setTimeout> | undefined;
    const pick = () => {
      pending = undefined;
      const last = pairs[pairs.length - 1];
      const atFoot = scrollY > 0 && Math.ceil(innerHeight + scrollY) >= document.documentElement.scrollHeight - 4;
      if (atFoot && last.el.getBoundingClientRect().top < innerHeight) return show(last);
      let found = pairs[0];
      for (const p of pairs) if (p.el.getBoundingClientRect().top - line(p.el) <= 1) found = p;
      show(found);
    };
    // A short timer rather than an animation frame: a frame can wait while the page is not
    // painting, and the look itself is a handful of rectangles.
    const look = () => {
      pending ??= setTimeout(pick, 40);
    };

    const intersections = new IntersectionObserver(look, { threshold: [0, 0.5, 1] });
    for (const p of pairs) intersections.observe(p.el);
    // Images arriving move every section down without a scroll.
    const sizes = new ResizeObserver(look);
    sizes.observe(document.body);
    ctx.listen(window, 'load', look);
    ctx.listen(window, 'scroll', look, { passive: true });
    ctx.listen(window, 'resize', () => {
      look();
      centre();
    });
    pick();
    return () => {
      intersections.disconnect();
      sizes.disconnect();
      clearTimeout(pending);
    };
  },
});
