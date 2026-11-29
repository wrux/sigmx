// data-disclosure: a button that shows and hides the panel it controls, the WAI-ARIA disclosure
// pattern. The element carrying the attribute is the root; its first [aria-controls] element is
// the trigger, and the element that trigger names is the panel (anywhere in the document).
//
//   <div data-disclosure="close-on-change">
//     <button type="button" aria-expanded="false" aria-controls="menu">Menu</button>
//     <div id="menu">…</div>
//   </div>
//
// Open, the root and the panel carry `data-open` and the trigger `aria-expanded="true"`; style
// the panel from `[data-open]`. Escape closes it and returns focus to the trigger, as does any
// `[data-disclosure-close]` inside it. A click outside closes it without moving focus, and opening
// one disclosure closes the others. The value is a list of options:
//   close-on-change  close once a control inside changes (a dropdown of one choice)
//   focus            move focus into the panel as it opens (a sheet or a dialog-like panel)
//
// The state lives in the DOM and is read afresh each time, so whatever the server's HTML says
// after a morph is what is true. `data-preserve-attr="data-open"` on the root and the panel, and
// "aria-expanded" on the trigger, keep one open across an update.
import { attribute } from 'sigmx';

/** Fired on `document` as a disclosure opens, so the others can close. */
export const DISCLOSURE_OPEN = 'disclosure-open';

export const disclosure = attribute({
  name: 'disclosure',
  literal: true,
  mount(ctx) {
    const root = ctx.el;
    const options = new Set(ctx.value.split(/\s+/).filter(Boolean));
    const trigger = () => root.querySelector<HTMLElement>('[aria-controls]');
    const panel = () => {
      const id = trigger()?.getAttribute('aria-controls');
      return id ? document.getElementById(id) : null;
    };
    const isOpen = () => root.hasAttribute('data-open');
    const inside = (node: EventTarget | null) =>
      node instanceof Node && (root.contains(node) || !!panel()?.contains(node));

    const set = (open: boolean, returnFocus = false) => {
      const t = trigger();
      const p = panel();
      if (!t || !p) return;
      root.toggleAttribute('data-open', open);
      p.toggleAttribute('data-open', open);
      t.setAttribute('aria-expanded', String(open));
      if (open) {
        document.dispatchEvent(new CustomEvent(DISCLOSURE_OPEN, { detail: { root } }));
        if (options.has('focus')) {
          const first = p.querySelector<HTMLElement>(
            'h1, h2, h3, [autofocus], button, a[href], input, select, textarea',
          );
          if (first) {
            if (/^H\d$/.test(first.tagName) && !first.hasAttribute('tabindex')) first.tabIndex = -1;
            first.focus({ preventScroll: true });
          }
        }
      } else if (returnFocus) t.focus();
    };

    // Clicks, Escape and close buttons are heard on the document, so a panel that lives outside
    // the root (teleported, or placed elsewhere by id) behaves the same as one inside it.
    ctx.listen(document, 'click', (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (trigger()?.contains(target)) return set(!isOpen());
      if (!isOpen()) return;
      if (inside(target) && target?.closest?.('[data-disclosure-close]')) set(false, true);
      else if (!inside(target)) set(false);
    });
    ctx.listen(document, 'keydown', (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isOpen() || !inside(e.target)) return;
      e.stopPropagation();
      set(false, true);
    });
    ctx.listen(document, DISCLOSURE_OPEN, (e: CustomEvent<{ root: Element }>) => {
      const other = e.detail.root;
      if (other !== root && !other.contains(root) && isOpen()) set(false);
    });
    if (options.has('close-on-change'))
      ctx.listen(document, 'change', (e: Event) => {
        if (isOpen() && inside(e.target)) set(false, true);
      });
  },
});
