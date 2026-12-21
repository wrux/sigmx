import type { Ctx } from '../../kernel/contracts.js';
import { dir } from '../def.js';

const slots: Record<string, RegExp> = { '9': /\d/, a: /[a-z]/i, '*': /[a-z\d]/i };

/** Format raw input against a mask: `9` digit, `a` letter, `*` either, anything else literal. */
export const applyMask = (mask: string, raw: string): string => {
  let out = '';
  let i = 0;
  for (const m of mask) {
    const slot = slots[m];
    while (slot && raw[i] && !slot.test(raw[i])) i++;
    if (!raw[i]) break;
    if (slot) out += raw[i++];
    else {
      out += m; // a literal is written, and the user's own copy of it skipped
      if (raw.startsWith(m, i)) i += m.length;
    }
  }
  return out;
};

/**
 * Formats the input as the user types: `mask="(999) 999-9999"`. The value is the mask itself;
 * add `__dynamic` to evaluate it as an expression instead (`mask__dynamic="$isUS ? '999-999' : '9999'"`).
 */
export const mask = dir('mask', 38, ({ el: input, evaluate, listen, effect }: Ctx & { el: HTMLInputElement }) => {
  let pattern = '';
  let composing = false;
  const format = () => {
    if (composing) return;
    const v = input.value;
    const next = applyMask(pattern, v);
    if (next !== v) {
      const pos = input.selectionStart;
      input.value = next;
      if (input.value === v) return; // Browsers may strip a literal, e.g. a newline.
      if (pos !== null && pos < v.length) input.setSelectionRange(pos, pos);
      input.dispatchEvent(new Event('input', { bubbles: true })); // let `bind` see the formatted value
    }
  };
  // Rewriting a live IME candidate cancels composition, even on a pattern change.
  listen(input, 'compositionstart', () => {
    composing = true;
  });
  listen(input, 'compositionend', () => {
    composing = false;
    format();
  });
  listen(input, 'input', format);
  // Literal by default; with `__dynamic` the value is an expression and the mask follows its signals.
  effect(() => {
    pattern = String(evaluate() ?? '');
    format();
  });
});
