import { dir, render } from '../def.js';

/** Toggles `display: none`, restoring whatever inline display the element had. */
export const show = dir('show', 6, (ctx) => {
  const { el } = ctx;
  const initial = el.style.display === 'none' ? '' : el.style.display;
  render(ctx, (result) => {
    el.style.display = result ? initial : 'none';
  });
  return () => {
    el.style.display = initial;
  };
});
