import { dir } from '../def.js';
import { onChange } from './motion.js';

/** '12.5px' → [12.5, 'px']; undefined when not numeric. */
const num = (s: string) => /^\s*(-?\d*\.?\d+)([a-z%]*)\s*$/i.exec(s);

/**
 * `animate:opacity="$open ? 1 : 0"` tweens a numeric CSS property from its
 * current value to the expression's value whenever the expression changes.
 * `__duration.300ms` sets the length; the tween eases out. Non-numeric values apply immediately.
 */
export const animate = dir('animate', 5, (ctx) => {
  const prop = ctx.cased('kebab');
  const el = ctx.el;
  const style = el.style;
  const write = (v: string) => style.setProperty(prop, v);
  let frame = 0;
  onChange(ctx, 300, String, (to, d) => {
    cancelAnimationFrame(frame);
    // Prefer the inline value (which this directive wrote last time); computed styles report px only.
    const from = num(style.getPropertyValue(prop) || getComputedStyle(el).getPropertyValue(prop));
    const target = num(to);
    if (!d || !from || !target || from[2] !== target[2]) return write(to);
    const a = +from[1];
    const b = +target[1];
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / d);
      write(`${a + (b - a) * (1 - (1 - p) ** 2)}${from[2]}`);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(frame);
});
