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
  const found = document.querySelector<HTMLElement>(`[data-announce="${politeness}"]`);
  if (found) return found;
  const el = document.createElement('div');
  el.setAttribute('data-announce', politeness);
  el.setAttribute('role', politeness === 'assertive' ? 'alert' : 'status');
  el.setAttribute('aria-live', politeness);
  el.setAttribute('aria-atomic', 'true');
  el.style.cssText =
    'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0';
  document.body.append(el);
  return el;
};

const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Announce `message`. Returns the live region it was written to. */
export const say = (message: string, politeness: Politeness = 'polite'): HTMLElement => {
  const el = region(politeness === 'assertive' ? 'assertive' : 'polite');
  clearTimeout(timers.get(el));
  el.textContent = '';
  // Some screen readers ignore a change made in the same frame as the clear; 50 ms is enough.
  timers.set(
    el,
    setTimeout(() => {
      el.textContent = message;
    }, 50),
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
