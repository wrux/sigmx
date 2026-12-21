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
//   arrows           keyboard control for a menu of items: Down or Up on the trigger opens the
//                    panel and focuses the first or last item; inside, Down and Up move between
//                    items (wrapping), Home and End jump to the ends, Enter picks a radio or
//                    checkbox, and Tab out of the panel closes it. Items are the panel's links,
//                    buttons and form controls; for radios, the arrows move focus without
//                    choosing, so a close-on-change menu stays open until you pick.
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
    const controls = 'a[href], button, input, select, textarea';
    const available = (el: HTMLElement) =>
      !el.matches(':disabled, input[type="hidden"]') &&
      // The nearest modal cancels inertness inherited from outside the dialog.
      !el.closest('[hidden], [inert], dialog:modal')?.matches('[hidden], [inert]') &&
      el.checkVisibility?.({ visibilityProperty: true }) !== false;
    const items = (p: HTMLElement) =>
      [...p.querySelectorAll<HTMLElement>(`${controls}, [tabindex]:not([tabindex="-1"])`)].filter(available);

    let frame: number | undefined;
    const cancelMove = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    };
    let disposed = false;
    ctx.cleanup(() => {
      disposed = true;
      cancelMove();
    });

    // A server patch can close or remove just the panel while focus is pending.
    const openPanel = () => {
      if (disposed || !isOpen()) return;
      const current = panel();
      if (current?.hasAttribute('data-open')) return current;
      set(false);
    };

    const set = (open: boolean, returnFocus = false): Element | null | undefined => {
      cancelMove();
      const t = trigger();
      const p = panel();
      if (open && (!t || !p)) return;
      root.toggleAttribute('data-open', open);
      p?.toggleAttribute('data-open', open);
      t?.setAttribute('aria-expanded', String(open));
      if (open) {
        const focused = document.activeElement;
        document.dispatchEvent(new CustomEvent(DISCLOSURE_OPEN, { detail: { root } }));
        const current = openPanel();
        if (!current || document.activeElement !== focused) return;
        if (options.has('focus')) {
          const first = [...current.querySelectorAll<HTMLElement>(`h1, h2, h3, [autofocus], ${controls}`)].find(
            available,
          );
          if (first) {
            if (/^H\d$/.test(first.tagName) && !first.hasAttribute('tabindex')) first.tabIndex = -1;
            first.focus({ preventScroll: true });
            return first;
          }
        }
        return focused;
      } else if (returnFocus) t?.focus();
    };

    // Clicks, Escape and close buttons are heard on the document, so a panel that lives outside
    // the root (teleported, or placed elsewhere by id) behaves the same as one inside it.
    ctx.listen(document, 'click', (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (trigger()?.contains(target)) return set(!openPanel());
      if (!isOpen()) return;
      if (inside(target) && target?.closest?.('[data-disclosure-close]')) set(false, true);
      else if (!inside(target)) set(false);
    });
    ctx.listen(document, 'keydown', (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Escape') {
        if (!openPanel() || !inside(e.target)) return;
        e.preventDefault(); // Leave a containing modal open until the next Escape.
        e.stopPropagation();
        return set(false, true);
      }
      if (options.has('arrows')) arrows(e);
    });

    // Moves focus among the panel's items. Opening from the trigger waits a frame for the panel
    // to become visible, since hidden items cannot take focus.
    const arrows = (e: KeyboardEvent) => {
      const t = trigger();
      const target = e.target as HTMLElement | null;
      const go = (pick: (list: HTMLElement[]) => HTMLElement | undefined) => {
        e.preventDefault();
        const move = (p: HTMLElement) => pick(items(p))?.focus();
        cancelMove();
        const current = openPanel();
        if (current) move(current);
        else {
          const focused = set(true);
          if (!focused || disposed) return;
          frame = requestAnimationFrame(() => {
            frame = undefined;
            const live = openPanel();
            if (live && document.activeElement === focused) move(live);
          });
        }
      };
      if (target && t?.contains(target)) {
        if (e.key === 'ArrowDown') go((l) => l.find((el) => (el as HTMLInputElement).checked) ?? l[0]);
        else if (e.key === 'ArrowUp') go((l) => l.at(-1));
        return;
      }
      const current = openPanel();
      if (!target || !current?.contains(target)) return;
      // Text fields, selects and sliders need their native navigation keys.
      if (
        target.isContentEditable ||
        target.matches(
          'textarea, select, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"])',
        )
      )
        return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(e.key)) return;
      const list = items(current);
      const at = list.indexOf(target);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        list[(at + step + list.length) % list.length]?.focus();
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        (e.key === 'Home' ? list[0] : list.at(-1))?.focus();
      } else if (e.key === 'Enter' && target instanceof HTMLInputElement && /^(radio|checkbox)$/.test(target.type)) {
        e.preventDefault();
        target.click();
      }
    };
    if (options.has('arrows'))
      ctx.listen(document, 'focusout', (e: FocusEvent) => {
        // Tabbing out of the panel (not into the trigger) closes it, as a menu would.
        if (isOpen() && inside(e.target) && e.relatedTarget && !inside(e.relatedTarget)) set(false);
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
