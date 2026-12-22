// data-dialog: a native <dialog> that links and buttons open as a modal, usually with content the
// server sends into it. Openers name the dialog by id; their own data-on:click does any fetching.
//
//   <a href="/tours/castle" data-dialog-open="tour" data-on:click="@get('/tours/castle/sheet')">Castle tour</a>
//
//   <dialog id="tour" data-dialog aria-labelledby="tour-title">
//     <button type="button" data-dialog-close aria-label="Close">×</button>
//     <div id="tour-body" data-dialog-body><p>Loading…</p></div>
//   </dialog>
//
// A plain click on an opener shows the dialog with showModal() (focus moves in and is trapped,
// Escape closes, and the browser returns focus to the opener). On a link, a click with a modifier
// key or the middle button is left alone, so "open in a new tab" still works, and a plain click
// stops the link from navigating. A click on the backdrop, or on any [data-dialog-close], closes
// it. If the dialog has a [data-dialog-body], what it held at mount (the loading state) is put back
// as it closes, so the next opening never flashes the previous content.
import { attribute } from 'sigmx';

const modified = (e: MouseEvent) => e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

export const dialog = attribute({
  name: 'dialog',
  literal: true,
  value: 'forbidden',
  mount(ctx) {
    const el = ctx.el;
    if (!(el instanceof HTMLDialogElement)) throw ctx.error('data-dialog belongs on a <dialog> element');
    const body = () =>
      [...el.querySelectorAll<HTMLElement>('[data-dialog-body]')].find((b) => b.closest('dialog') === el);
    const initial = body()?.innerHTML;
    let off: (() => void) | undefined;
    let returnTo: HTMLElement | undefined;
    const forget = () => {
      off?.();
      off = undefined;
      returnTo = undefined;
    };
    // WebKit can still report focus inside the closed dialog until its next layout.
    const restore = (opener?: HTMLElement) => {
      if (document.activeElement === document.body || el.contains(document.activeElement))
        opener?.focus({ preventScroll: true });
    };
    const reset = () => {
      const b = body();
      if (b && initial !== undefined) b.innerHTML = initial;
      el.scrollTop = 0;
    };

    ctx.listen(document, 'click', (e: MouseEvent) => {
      const opener = (e.target as Element | null)?.closest?.<HTMLElement>('[data-dialog-open]');
      if (!opener || !el.id || opener.getAttribute('data-dialog-open') !== el.id) return;
      if (opener instanceof HTMLAnchorElement && modified(e)) return;
      e.preventDefault();
      if (el.open) return;
      forget(); // Also cover environments without beforetoggle.
      el.showModal();
      if (!el.open) return;
      returnTo = opener;
      // Register after showModal settles. If a synchronous event destroyed the app,
      // cleanup runs immediately, once the browser has actually opened the dialog.
      off = ctx.cleanup(() => {
        el.close();
        if (el.open) return; // Returning focus may have opened a new modal.
        reset();
        restore(opener);
      });
    });
    ctx.listen(el, 'beforetoggle', (e: ToggleEvent) => {
      // An external showModal() can reopen this element before its queued close event.
      if (e.newState === 'open') forget();
    });
    ctx.listen(el, 'click', (e: MouseEvent) => {
      const target = e.target as Element;
      if (target.closest('dialog') !== el) return;
      if (target.closest('[data-dialog-close]')) return el.close();
      // A press on the backdrop lands on the dialog itself, but so does one on its own padding:
      // only a point outside the dialog's box is the backdrop.
      if (e.target !== el) return;
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) el.close();
    });
    ctx.listen(el, 'close', () => {
      if (el.open) return;
      const opener = returnTo;
      forget();
      reset();
      restore(opener);
    });
  },
});
