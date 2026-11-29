import type { Ctx } from '../../kernel/contracts.js';
import { dir } from '../def.js';

/** The expression's string becomes the field's validity message; '' means valid. */
export const customValidity = dir(
  'custom-validity',
  6,
  ({ el, evaluate, effect, error }: Ctx & { el: HTMLInputElement }) => {
    if (!('setCustomValidity' in el)) throw error('16'); // only works on form fields
    effect(() => el.setCustomValidity(String(evaluate() ?? '')));
    return () => el.setCustomValidity('');
  },
);
