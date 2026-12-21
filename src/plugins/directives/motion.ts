// Shared by the motion directives (animate, collapse, transition); not a plugin itself.
import type { Ctx } from '../../kernel/contracts.js';
import { toMs } from '../../kernel/index.js';
import { render } from '../def.js';

/**
 * Calls `run(value, ms)` whenever the mapped expression value changes. The first call gets 0 ms, so the
 * initial state applies without animating; later calls get `__duration` (default `ms`), or 0 under
 * `prefers-reduced-motion: reduce`.
 */
export const onChange = <T>(ctx: Ctx, ms: number, map: (v: any) => T, run: (v: T, ms: number) => void) => {
  const duration = toMs(ctx.mods.get('duration'), ms);
  let last: T | undefined;
  render(ctx, (result, replay) => {
    const v = map(result);
    if (!replay && v === last) return;
    // Reapply settled state after a server patch. Check the current OS preference on each change.
    const animate = !replay && last !== undefined && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    last = v;
    run(v, animate ? duration : 0);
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
