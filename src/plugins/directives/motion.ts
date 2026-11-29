// Shared by the motion directives (animate, collapse, transition); not a plugin itself.
import type { Ctx } from '../../kernel/contracts.js';
import { toMs } from '../../kernel/index.js';

/**
 * Calls `run(value, ms)` whenever the mapped expression value changes. The first call gets 0 ms, so the
 * initial state applies without animating; later calls get `__duration` (default `ms`), or 0 under
 * `prefers-reduced-motion: reduce`.
 */
export const onChange = <T>(
  { mods, evaluate, effect }: Ctx,
  ms: number,
  map: (v: any) => T,
  run: (v: T, ms: number) => void,
) => {
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : toMs(mods.get('duration'), ms);
  let d = 0;
  let last: T | undefined;
  effect(() => {
    const v = map(evaluate());
    if (v === last) return; // a dependency changed but the outcome did not: leave the element alone
    last = v;
    run(v, d);
    d = duration;
  });
};

/**
 * Two-state motion with the Web Animations API. `frames(open)` returns the keyframes; it runs before the previous
 * animation is cancelled, so a reversal starts from where that one was. `end(open)` applies the settled state,
 * after the animation or at once (first render, zero duration, no Web Animations API). A running animation is
 * cancelled on unmount.
 */
export const flip = (
  ctx: Ctx,
  ms: number,
  easing: string,
  frames: (open: boolean) => Keyframe[] | PropertyIndexedKeyframes,
  end: (open: boolean) => void,
) => {
  const el = ctx.el;
  let anim: Animation | undefined;
  ctx.cleanup(() => anim?.cancel());
  onChange(ctx, ms, Boolean, (open, duration) => {
    const k = duration && (el.animate as unknown) && frames(open); // only measured when it will animate
    anim?.cancel();
    if (!k) return end(open);
    anim = el.animate(k as Keyframe[], { duration, easing, fill: 'forwards' });
    // `finished` resolves with the animation itself; a cancelled one rejects, and was replaced or unmounted.
    anim.finished.then(
      (a) => {
        a.cancel();
        end(open);
      },
      () => {},
    );
  });
};
