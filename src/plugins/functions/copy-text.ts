import { act } from '../def.js';

/** `@clipboard(text)` copies text to the clipboard; resolves when it is written. */
export const clipboard = act('clipboard', (_, text: string) => navigator.clipboard.writeText(text));
