import { withTiming } from '../../kernel/index.js';
import { dir } from '../def.js';

/**
 * `on:click="expr"`. Modifiers: window, document, outside, prevent, stop, once, debounce/throttle, case.
 */
export const on = dir('on', 21, ({ el, mods, cased, evaluate, listen, cleanup }) => {
  const type = cased('kebab');
  const outside = mods.has('outside');
  const prevent = mods.has('prevent') || (type === 'submit' && el instanceof HTMLFormElement);
  const run = withTiming((e: Event) => evaluate(e), mods, cleanup);
  // `__once` counts handled events, not delivered ones: with `__outside`, a click inside does not use it up.
  const once = new AbortController();
  listen(
    mods.has('window') ? window : mods.has('document') || outside || type.startsWith('sigmx-') ? document : el,
    type,
    (e: Event) => {
      if (outside && el.contains(e.target as Node)) return;
      if (mods.has('once')) once.abort();
      if (prevent) e.preventDefault();
      if (mods.has('stop')) e.stopPropagation();
      run(e);
    },
    once, // read as listener options: its `signal` is the one that matters
  );
});
