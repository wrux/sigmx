import { dir, render } from '../def.js';

/** Sets `innerHTML` from an expression: `html="$markup"`. Scripts inside are not executed. */
export const html = dir('html', 6, (ctx) =>
  render(ctx, (result) => {
    ctx.el.innerHTML = String(result ?? '');
  }),
);
