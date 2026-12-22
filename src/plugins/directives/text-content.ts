import { dir, render } from '../def.js';

export const text = dir('text', 6, (ctx) =>
  render(ctx, (result) => {
    ctx.el.textContent = String(result ?? '');
  }),
);
