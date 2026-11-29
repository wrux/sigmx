import { withTiming } from '../../kernel/index.js';
import { dir } from '../def.js';

/** Runs when the element enters the viewport. Modifiers: once, exit, threshold.N. */
export const onIntersect = dir('on-intersect', 22, ({ el, mods, evaluate, cleanup }) => {
  const t = +(mods.get('threshold')?.join('.') ?? 0);
  const run = withTiming(() => evaluate(), mods, cleanup);
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting === mods.has('exit')) continue;
        run();
        if (mods.has('once')) io.disconnect();
      }
    },
    { threshold: t / 100 }, // a percentage; outside 0–100 the observer rejects it and the error is reported
  );
  io.observe(el);
  return () => io.disconnect();
});
