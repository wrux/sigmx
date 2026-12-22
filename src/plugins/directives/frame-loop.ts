import { withTiming } from '../../kernel/index.js';
import { dir } from '../def.js';

export const onRaf = dir('on-raf', 22, ({ mods, evaluate, cleanup }) => {
  const run = withTiming(() => evaluate(), mods, cleanup);
  let id: number | undefined = requestAnimationFrame(function tick() {
    run();
    if (id !== undefined) id = requestAnimationFrame(tick);
  });
  return () => {
    cancelAnimationFrame(id as number);
    id = undefined;
  };
});
