import { act } from '../def.js';

/** Map `v` from [inMin, inMax] onto [outMin, outMax]; an empty input range maps to `outMin`. */
export const fit = act(
  'fit',
  (_, v: number, inMin: number, inMax: number, outMin: number, outMax: number) =>
    outMin + (inMax === inMin ? 0 : (v - inMin) / (inMax - inMin)) * (outMax - outMin),
);
