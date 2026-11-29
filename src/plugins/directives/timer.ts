import { toMs } from '../../kernel/index.js';
import { dir } from '../def.js';

/** `on-interval__duration.5s="expr"`. Default one second. */
export const onInterval = dir('on-interval', 22, ({ mods, evaluate }) => {
  const id = setInterval(() => evaluate(), toMs(mods.get('duration'), 1000));
  return () => clearInterval(id);
});
