// Move focus somewhere deliberate, from the server or from an expression, so a morph that removes
// the focused element never drops the reader back to <body>.
//
//   event: sigmx-focus                    @focus('#email')
//   data: selector #email
//
// Collapsed <details> around the target are opened first so focus lands on something visible, and
// an element that cannot normally take focus (a heading, an error summary) gets tabindex="-1".
import { action, handler } from 'sigmx';

const focusable =
  'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable]:not([contenteditable="false" i]), [tabindex]';

/** Focus `target` (an element or a selector). Returns the element, or null if there was none. */
export const moveFocus = (target: string | Element | null | undefined): HTMLElement | null => {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!(el instanceof HTMLElement)) return null;
  for (let p = el.parentElement; p; p = p.parentElement) if (p instanceof HTMLDetailsElement && !p.open) p.open = true;
  if (!el.matches(focusable)) el.tabIndex = -1;
  el.focus();
  return el;
};

export const focus = handler({
  name: 'focus',
  handle: (_, { selector }) => {
    if (selector) moveFocus(selector);
  },
});

export const focusFunction = action({
  name: 'focus',
  call: ({ error }, target: string | Element) => {
    if (!target) throw error('needs a selector or an element');
    return moveFocus(target);
  },
});
