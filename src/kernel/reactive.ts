// Members prefixed with `_` are internal and get mangled by the build.

/** @internal */
interface Tracker {
  _dead?: boolean;
  _deps: Map<Signal<any>, number>;
  _invalidate(): void;
}

let active: Tracker | undefined;
let owner: Effect | undefined;
let depth = 0;
let flushing = false;
let pending = false;
const queue = new Set<Effect>();
const settled = new Set<() => void>();

export class Signal<T> {
  /** @internal */
  declare _v: T;
  /** @internal */
  _ver = 0;
  /** @internal */
  _subs = new Set<Tracker>();
  // Optional so a computed can call `super()`: its value is unset until the first read.
  constructor(v?: T) {
    this._v = v as T;
  }
  get value(): T {
    // A nested run can restore a tracker that was disposed while suspended.
    if (active && !active._dead) {
      active._deps.set(this, this._ver);
      this._subs.add(active);
    }
    return this._v;
  }
  set value(x: T) {
    if (!Object.is(x, this._v)) {
      this._v = x;
      this.bump();
    }
  }
  peek(): T {
    return this._v;
  }
  /** Notify subscribers without replacing the value (after mutating an array or object in place). */
  bump(): void {
    this._ver++;
    for (const s of this._subs) s._invalidate();
    flush();
  }
}

/** Drop `t`'s subscriptions. */
const release = (t: Tracker): void => {
  for (const d of t._deps.keys()) d._subs.delete(t);
  t._deps.clear();
};

/** Run `fn` with `t` as the active tracker (none: reads subscribe nothing). */
const tracking = <R>(t: Tracker | undefined, fn: () => R): R => {
  const prev = active;
  active = t;
  try {
    return fn();
  } finally {
    active = prev;
  }
};

/** Drop `t`'s subscriptions, then run `fn` with `t` as the active tracker so its reads re-subscribe. */
const capture = <R>(t: Tracker, fn: () => R): R => {
  release(t);
  return tracking(t, fn);
};

/** True when `t` has never run or any dependency's version moved since. Refreshes computeds on the way. */
const stale = (t: Tracker): boolean => {
  if (!t._deps.size) return true;
  for (const [d, seen] of t._deps) {
    if (d instanceof Computed) d._refresh();
    if (d._ver !== seen) return true;
  }
  return false;
};

export class Computed<T> extends Signal<T> {
  /** @internal */
  declare _fn: () => T;
  /** @internal */
  _deps = new Map<Signal<any>, number>();
  /** @internal */
  _dirty = true;
  /** @internal */
  declare _dead?: boolean;
  /** @internal The last run threw. Every read rethrows `_v` until a dependency changes. */
  declare _bad?: boolean;
  constructor(fn: () => T) {
    super();
    this._fn = fn;
  }
  /** @internal */
  _refresh(): void {
    if (!this._dirty) return;
    this._dirty = false;
    if (!stale(this)) return;
    let x: any;
    let bad = false;
    try {
      x = capture(this, this._fn);
    } catch (e) {
      x = e;
      bad = true;
    }
    if (bad || this._bad || !Object.is(x, this._v)) {
      this._v = x;
      this._bad = bad;
      this._ver++;
    }
  }
  override get value(): T {
    this._refresh();
    // Subscribe before rethrowing: a reader that saw the failure runs again once the computed recovers.
    const v = super.value;
    if (this._bad) throw v;
    return v;
  }
  override set value(_: never) {
    throw new Error('1'); // a computed is read-only
  }
  /** @internal */
  _invalidate(): void {
    if (!this._dirty) {
      this._dirty = true;
      for (const s of this._subs) s._invalidate();
    }
  }
  /** Unsubscribe from every dependency; the computed is no longer recalculated. Public: the store calls it. */
  dispose(): void {
    this._dead = true;
    release(this);
    this._dirty = false;
  }
}

class Effect implements Tracker {
  _deps = new Map<Signal<any>, number>();
  declare _dead?: boolean;
  _kids = new Set<Effect>();
  declare _fn: () => void;
  declare _onError?: (e: unknown) => void;
  constructor(fn: () => void, onError?: (e: unknown) => void) {
    this._fn = fn;
    this._onError = onError;
  }
  _invalidate(): void {
    this._dead || queue.add(this);
  }
  _exec(): void {
    // Only a new effect or one taken directly from the queue runs. Disposal removes it.
    const prevOwner = owner;
    owner = this;
    depth++;
    try {
      // A computed that fails rethrows when `_fn` reads it: that belongs to this effect's error handling.
      if (stale(this)) {
        this._drop();
        capture(this, this._fn);
      }
    } catch (e) {
      if (!this._onError) throw e;
      this._onError(e);
    } finally {
      depth--;
      owner = prevOwner;
    }
  }
  _drop(): void {
    for (const c of this._kids) c._dispose();
    this._kids.clear();
  }
  _dispose(): void {
    this._dead = true;
    release(this);
    this._drop();
    queue.delete(this);
  }
}

export const signal = <T>(value: T): Signal<T> => new Signal(value);
export const computed = <T>(fn: () => T): Computed<T> => new Computed(fn);

// Failed effects and batches can still have queued writes. Deliver them without
// letting a secondary reader failure replace the original exception.
const fail = (err: unknown): never => {
  if (pending) {
    try {
      flush();
    } catch {}
  }
  throw err;
};

/** Create, run and return the disposer of an effect, owned by `parent` when there is one. */
const make = (fn: () => void, onError?: (e: unknown) => void, parent?: Effect): (() => void) => {
  if (parent?._dead) return () => {};
  const e = new Effect(fn, onError);
  parent?._kids.add(e);
  try {
    e._exec();
    if (pending) flush();
  } catch (err) {
    e._dispose(); // a first run that throws (or loops) without a handler leaves nothing subscribed
    return fail(err);
  }
  return () => e._dispose();
};

/**
 * Run `fn` now and again whenever a signal it read changes. Effects created inside another
 * effect are disposed when the parent re-runs. Returns a disposer.
 */
export const effect = (fn: () => void, onError?: (e: unknown) => void): (() => void) => make(fn, onError, owner);

/**
 * Like `effect`, but never owned by the effect that happens to be running: for long-lived effects
 * such as mounted attributes, which must not die when an unrelated parent effect re-runs.
 */
export const rootEffect = (fn: () => void, onError?: (e: unknown) => void): (() => void) => make(fn, onError);

export const batch = <R>(fn: () => R): R => {
  depth++;
  let result: R;
  try {
    result = fn();
  } catch (err) {
    depth--;
    return fail(err);
  }
  depth--;
  if (pending) flush();
  return result;
};

export const untracked = <R>(fn: () => R): R => tracking(undefined, fn);

export const onSettled = (fn: () => void): (() => void) => {
  settled.add(fn);
  return () => settled.delete(fn);
};

/** Deliver the whole notification before propagating the first failure, even a thrown undefined. */
export const notify = <T>(listeners: Set<(value: T) => void>, value: T, thrown?: [unknown]): void => {
  for (const fn of listeners) {
    try {
      fn(value);
    } catch (err) {
      thrown ??= [err];
    }
  }
  if (thrown) throw thrown[0];
};

export const flush = (): void => {
  if (flushing) return;
  // A read-only observer batch must not retrigger DOM writes from onSettled.
  if (depth) {
    pending = true;
    return;
  }
  pending = false;
  flushing = true;
  let thrown: [unknown] | undefined; // boxed: an effect may throw undefined
  try {
    let guard = 0;
    // A Set iterates in insertion order and visits what is added on the way, so this drains the queue.
    for (const e of queue) {
      queue.delete(e);
      if (++guard > 1e5) {
        // Leave nothing behind, or every later flush would trip the same guard; the effects stay
        // subscribed and run again on their next change.
        queue.clear();
        throw new Error('2'); // effect loop
      }
      try {
        e._exec();
      } catch (err) {
        // One throwing effect (no onError) must not starve the others; rethrow after the flush.
        thrown ??= [err];
      }
    }
  } finally {
    flushing = false;
  }
  notify(settled, undefined, thrown);
};
