import { computed as makeComputed } from '../../kernel/index.js';
import { dir } from '../def.js';

/** `computed:name="expr"` or `computed="{ name: () => expr }"`. */
export const computed = dir('computed', 5, ({ cased, evaluate, store }) => {
  const path = cased();
  const node = makeComputed(() => evaluate());
  store.define(path, node);
  // A replacement can claim the same path before the old element unmounts.
  return () => store.remove(path, node);
});
