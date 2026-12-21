// Screen-reader announcements, from the server or from an expression.
//
//   event: sigmx-announce                 @announce('Saved')
//   data: message Saved                   @announce('Payment failed', 'assertive')
//   data: politeness assertive
//
// A message goes into a live region: `[data-announce="polite"]` or `[data-announce="assertive"]`
// if the page has one (put them in the layout so they exist before anything is said), otherwise a
// visually hidden region created on first use. The region is emptied first and filled a moment
// later, so the same message twice in a row is read twice.
import { action, handler } from 'sigmx';

export type Politeness = 'polite' | 'assertive';

const region = (politeness: Politeness): HTMLElement => {
  // A native modal makes the rest of the document inert, including layout live regions.
  // Each open shadow root exposes the next focus target. Keep the deepest
  // enclosing modal, even if focus continues into a component inside it.
  let modal: Element | null = null;
  for (let el = document.activeElement; el; el = el.shadowRoot?.activeElement ?? null)
    modal = el.closest('dialog:modal') ?? modal;
  const root = modal ?? document.querySelector('dialog:modal') ?? document.body;
  const found = [...root.querySelectorAll<HTMLElement>(`[data-announce="${politeness}"]`)].find(
    // A modal escapes inherited inertness, but its own inactive descendants stay excluded.
    (el) =>
      !root.contains(el.closest('dialog:not([open]), [hidden], [inert], [aria-hidden="true" i]')) &&
      el.checkVisibility?.({ visibilityProperty: true }) !== false,
  );
  if (found) return found;
  const el = document.createElement('div');
  el.setAttribute('data-announce', politeness);
  el.setAttribute('role', politeness === 'assertive' ? 'alert' : 'status');
  el.setAttribute('aria-live', politeness);
  el.setAttribute('aria-atomic', 'true');
  el.style.cssText =
    'display:block;position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0';
  root.append(el);
  return el;
};

const timers = new Map<Politeness, ReturnType<typeof setTimeout>>();

/** Queue an announcement and return the initial live region. */
export const say = (message: string, politeness: Politeness = 'polite'): HTMLElement => {
  const mode = politeness === 'assertive' ? 'assertive' : 'polite';
  const el = region(mode);
  clearTimeout(timers.get(mode));
  el.textContent = '';
  const deliver = (first: boolean) => {
    const current = region(mode);
    // Allow one more clear frame after a dialog transition or morph. Continuous
    // replacements must not keep a timer alive indefinitely.
    if (first && current !== el) {
      current.textContent = '';
      timers.set(
        mode,
        setTimeout(() => deliver(false), 50),
      );
    } else {
      timers.delete(mode);
      current.textContent = message;
    }
  };
  timers.set(
    mode,
    setTimeout(() => deliver(true), 50),
  );
  return el;
};

export const announce = handler({
  name: 'announce',
  handle: (_, { message, politeness }) => {
    if (message) say(message, politeness as Politeness);
  },
});

export const announceFunction = action({
  name: 'announce',
  call: ({ error }, message: string, politeness?: Politeness) => {
    if (typeof message !== 'string' || !message) throw error('needs a message');
    say(message, politeness);
  },
});
