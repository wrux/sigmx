// Compact constructors for the built-in plugins. They build the same objects as `attribute()`,
// `action()` and `handler()` from the kernel; the numeric flags keep the bundle small.
import type { ActionPlugin, AttributePlugin, Ctx, HandlerPlugin } from '../kernel/contracts.js';
import { dom } from '../lib/dom.js';

type Rule = 'required' | 'forbidden' | undefined;
const rule = (flags: number, required: number, forbidden: number): Rule =>
  flags & required ? 'required' : flags & forbidden ? 'forbidden' : undefined;

/** Flags: 1 key required, 2 key forbidden, 4 value required, 8 value forbidden, 32 the value is a literal (`__dynamic` opts into an expression). */
export const dir = (
  name: string,
  flags: number,
  mount: AttributePlugin['mount'],
  args?: string[],
): AttributePlugin => ({
  type: 'attribute',
  name,
  key: rule(flags, 1, 2),
  value: rule(flags, 4, 8),
  literal: !!(flags & 32),
  args,
  mount,
});
export const act = (name: string, call: ActionPlugin['call']): ActionPlugin => ({ type: 'action', name, call });
export const srv = (name: string, handle: HandlerPlugin['handle']): HandlerPlugin => ({
  type: 'handler',
  name,
  handle,
});

// A morph can overwrite rendered output without changing the directive or its signals.
// Replay only visual bindings, using their last value so expressions run just once.
export const renders = new WeakMap<Element, Set<() => true | undefined>>();
export const render = (
  { el, attr, value, plugin, evaluate, effect, cleanup }: Ctx,
  draw: (result: any, replay?: boolean) => void,
) => {
  const set = renders.get(el) ?? new Set<() => true | undefined>();
  renders.set(el, set);
  let result: unknown = Symbol();
  const replay = () => {
    if (dom(el, 'getAttribute', attr) !== value) return;
    // A live content directive owns its children until the binding changes.
    if (plugin === 'text' || plugin === 'html') return true as const;
    draw(result, true);
  };
  set.add(replay);
  cleanup(() => set.delete(replay));
  effect(() => {
    const next = evaluate();
    // Object-valued bindings can depend on nested signals read by draw().
    if (next === result && typeof next !== 'object') return;
    result = next;
    draw(result);
  });
};
