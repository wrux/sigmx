import { expand, type Filter, isPlain, safeKey, toPredicate } from '../lib/objects.js';
import { batch, Computed, notify, onSettled, Signal } from './reactive.js';

export type Patch = Record<string, any>;

export interface Store {
  /** Value at a dotted path: a leaf value, a namespace proxy, or undefined. Reads subscribe. */
  get(path: string): any;
  /** Replace the value at a path. Plain objects become namespaces; null/undefined removes. */
  set(path: string, value: any): void;
  /** JSON merge-patch (RFC 7396): objects merge, null removes, everything else replaces. */
  merge(patch: Patch, options?: { at?: string; ifMissing?: boolean }): void;
  /** Remove the path, optionally only if it still holds a particular leaf. */
  remove(path: string, expected?: Signal<any>): void;
  has(path: string): boolean;
  define(path: string, node: Signal<any>): void;
  /** Leaf paths, filtered; `computed: false` leaves out computed signals. */
  paths(filter?: Filter, options?: { computed?: boolean }): string[];
  snapshot(filter?: Filter, options?: { at?: string; computed?: boolean }): Patch;
  /** Called after each settled batch with the nested object of changed paths (null = removed). */
  onPatch(fn: (patch: Patch) => void): () => void;
  readonly $: any;
}

const join = (a: string, b: string): string => (a ? `${a}.${b}` : b);
const str = (k: unknown): k is string => typeof k === 'string' && k !== '';
/** Proxy → the raw array or object behind it, so a proxied value can be stored or compared. */
const rawOf = new WeakMap<object, object>();
const unwrap = (v: any): any => rawOf.get(v) ?? v;

export const createStore = (): Store => {
  const proxies = new WeakMap<Signal<any>, WeakMap<object, any>>();
  // Track array leaves and externally supplied signals, whose values can change directly.
  const arrays = new Map<string, Signal<any>>();
  // A direct signal assignment may restore a previously detached array after
  // its contents changed. Its old membership index is no longer valid.
  const attached = new WeakMap<Signal<any>, { version: number; live: WeakSet<object>; full: boolean }>();
  const members = (s: Signal<any>) => {
    let entry = attached.get(s);
    if (entry?.version !== s._ver) {
      entry = { version: s._ver, live: new WeakSet(), full: false };
      attached.set(s, entry);
    }
    return entry;
  };
  const leaves = new Map<string, Signal<any>>();
  const kids = new Map<string, Set<string>>([['', new Set()]]);
  const shape = new Signal(0); // bumped on any structural change; enumerations subscribe to it
  const pending = new Map<string, any>();
  const listeners = new Set<(p: Patch) => void>();
  const nsCache = new Map<string, any>();
  let off: (() => void) | undefined;
  /** Runs once per settled batch while there is something to report, then unregisters itself. */
  const report = () => {
    (off as () => void)();
    off = undefined;
    const patch: Patch = {};
    for (const [p, v] of pending) expand(patch, p, v);
    pending.clear();
    notify(listeners, patch);
  };
  /**
   * Record a change for the next patch event. The store only listens for the flush while it has
   * something to report, so a store nobody uses any more costs later flushes nothing. A path
   * changed again moves to the end: patches are replayed in order and the latest write must win.
   */
  const note = (p: string, v: any): void => {
    off ??= onSettled(report);
    pending.delete(p);
    pending.set(p, v);
  };

  /**
   * Register `p` under its parent namespace (creating the namespace chain), or with `drop` take it
   * out again, and mark the shape changed. 'a.b.c' is 'c' under 'a.b'; 'a' is 'a' under ''.
   */
  const link = (p: string, drop?: boolean): void => {
    const i = p.lastIndexOf('.');
    const parent = p.slice(0, i < 0 ? 0 : i);
    const name = p.slice(i + 1);
    drop ? kids.get(parent)?.delete(name) : ensureNs(parent).add(name);
    shape.bump();
  };
  /** A leaf signal leaving the store: wake its readers, and unsubscribe it when it is a computed. */
  const retire = (s: Signal<any>): void => {
    s.bump();
    (s as Partial<Computed<any>>).dispose?.();
  };

  const ensureNs = (p: string): Set<string> => {
    let set = kids.get(p);
    if (!set) {
      if (leaves.has(p)) dropLeaf(p);
      set = new Set();
      kids.set(p, set);
      link(p);
    }
    return set;
  };

  const dropLeaf = (p: string): void => {
    const s = leaves.get(p);
    if (!s) return;
    leaves.delete(p);
    arrays.delete(p);
    link(p, true);
    note(p, null);
    retire(s);
  };

  const dropNs = (p: string): void => {
    const set = kids.get(p);
    if (!set) return;
    for (const k of [...set]) remove(join(p, k));
    if (p) {
      kids.delete(p);
      nsCache.delete(p);
      link(p, true);
    }
  };

  const remove = (p: string, expected?: Signal<any>): void =>
    batch(() => {
      if (expected && leaves.get(p) !== expected) return;
      dropLeaf(p);
      dropNs(p);
    });

  const define = (p: string, node: Signal<any>, external = true): void =>
    batch(() => {
      if (!safeKey(p)) return;
      dropNs(p);
      const old = leaves.get(p);
      leaves.set(p, node);
      if (external) arrays.set(p, node);
      link(p);
      if (old) retire(old);
    });

  const set = (p: string, v: any): void =>
    batch(() => {
      if (!safeKey(p)) return;
      if (v == null) return remove(p);
      v = unwrap(v);
      if (isPlain(v)) {
        for (const k of [...ensureNs(p)]) if (!Object.hasOwn(v, k)) remove(join(p, k));
        for (const k of Object.keys(v)) set(join(p, k), v[k]);
        return;
      }
      dropNs(p);
      let s = leaves.get(p);
      if (s instanceof Computed) throw new Error('1'); // a computed is read-only
      if (s) {
        if (Object.is(s.peek(), v)) return;
        s.value = v;
      } else {
        s = new Signal(v);
        define(p, s, false);
      }
      if (Array.isArray(v)) arrays.set(p, s);
      note(p, v);
    });

  const merge = (patch: Patch, { at = '', ifMissing = false } = {}): void =>
    batch(() => {
      if ((at && !safeKey(at)) || !isPlain(patch)) return;
      // A scoped or dotted write must not convert a protected leaf to a namespace.
      const blocked = (path: string) => {
        while (path && !kids.has(path)) {
          const leaf = leaves.get(path);
          if (leaf) return ifMissing || leaf instanceof Computed;
          path = path.substring(0, path.lastIndexOf('.'));
        }
        return false;
      };
      for (const k of Object.keys(patch).filter(safeKey)) {
        const p = join(at, k);
        if (blocked(p)) continue;
        // A dotted key has the same parent as the equivalent nested patch, even for null.
        ensureNs(p.substring(0, p.lastIndexOf('.')));
        const v = patch[k];
        if (v === null) {
          if (!ifMissing) remove(p);
        } else if (isPlain(v)) merge(v, { at: p, ifMissing });
        else if (!(ifMissing && kids.has(p))) set(p, v);
      }
    });

  const has = (p: string): boolean => leaves.has(p) || kids.has(p);

  /**
   * Arrays are returned through a proxy so in-place mutation notifies the leaf: writes anywhere
   * inside (nested objects and arrays included) bump the leaf, and array methods run as one batch.
   * Proxies are cached per leaf, so the same object under two paths notifies both.
   */
  const wrapArray = (raw: any[], s: Signal<any>): any => {
    const cache = (proxies.get(s) ?? proxies.set(s, new WeakMap()).get(s)) as WeakMap<object, any>;
    // A complete index can grow incrementally on append. Walk only data
    // properties, so cycles terminate and unrelated getters never run.
    const index = (start: object, live: WeakSet<object>) => {
      const seen = new Set([start]);
      for (const obj of seen) {
        live.add(obj);
        for (const key of Object.keys(obj)) {
          const v = Object.getOwnPropertyDescriptor(obj, key)?.value;
          if (Array.isArray(v) || isPlain(v)) seen.add(unwrap(v));
        }
      }
    };
    const touch = (target: object, structural: boolean, added?: any) =>
      batch(() => {
        for (const [path, leaf] of arrays) {
          const current = unwrap(leaf.peek());
          if (!Array.isArray(current)) continue;
          const entry = members(leaf);
          if (target !== current && !entry.live.has(target)) {
            if (entry.full) continue;
            index(current, entry.live);
            entry.full = true;
            if (!entry.live.has(target)) continue;
          }
          if (structural) {
            // A splice or reorder can remove children, but not its own container.
            entry.live = new WeakSet([target]);
            entry.full = false;
          } else if (entry.full && (Array.isArray(added) || isPlain(added))) {
            index(unwrap(added), entry.live);
          }
          if (!(leaf instanceof Computed)) note(path, current);
          leaf.bump();
          entry.version = leaf._ver;
        }
      });
    const wrap = (target: object): any => {
      let px = cache.get(target);
      if (!px) {
        px = new Proxy(target, {
          get: (t, k, r) => {
            const v = Reflect.get(t, k, r);
            if (typeof v === 'function' && Array.isArray(t) && k !== 'constructor' && !Object.hasOwn(t, k))
              return (...a: any[]) => batch(() => v.apply(r, a));
            if (!v || typeof v !== 'object' || !(Array.isArray(v) || isPlain(v))) return v;
            const d = Object.getOwnPropertyDescriptor(t, k);
            if (d && !d.configurable && !d.writable) return v; // frozen data
            const child = unwrap(v);
            const { live } = members(s);
            if (t === unwrap(s.peek()) || live.has(t)) live.add(child);
            return wrap(child);
          },
          set: (t, k, v) => {
            const d = Object.getOwnPropertyDescriptor(t, k);
            const old = d?.value;
            v = unwrap(v);
            const ok = Reflect.set(t, k, v);
            // A non-configurable index can stop truncation after deleting part of the tail.
            if (k === 'length' && Array.isArray(t)) {
              if (old !== t.length) touch(t, old > t.length);
            } else if (ok && (!d || !('value' in d) || !Object.is(unwrap(old), v))) {
              touch(t, typeof old === 'object', v);
            }
            return ok;
          },
          deleteProperty: (t, k) => {
            const had = Object.hasOwn(t, k);
            const ok = Reflect.deleteProperty(t, k);
            if (ok && had) touch(t, true);
            return ok;
          },
        });
        cache.set(target, px);
        rawOf.set(px, target);
      }
      return px;
    };
    return wrap(raw);
  };

  const get = (p: string): any => {
    const s = leaves.get(p);
    if (s) {
      const v = s.value;
      return Array.isArray(v) ? wrapArray(unwrap(v), s) : v;
    }
    shape.value; // subscribe: a namespace may become a leaf, and a missing path may appear
    if (kids.has(p)) return ns(p);
  };

  const ns = (p: string): any => {
    let px = nsCache.get(p);
    if (!px) {
      const names = (k: unknown): k is string => {
        shape.value; // read so the effect tracks shape changes
        return str(k) && !!kids.get(p)?.has(k);
      };
      px = new Proxy(
        {},
        {
          // JSON.stringify($) walks ownKeys and get below, so a namespace needs no toJSON of its own.
          get: (_, k) => (str(k) ? get(join(p, k)) : k === Symbol.toPrimitive ? Object.prototype.toString : undefined),
          set: (_, k, v) => {
            if (str(k)) set(join(p, k), v);
            return true;
          },
          deleteProperty: (_, k) => {
            if (str(k)) remove(join(p, k));
            return true;
          },
          has: (_, k) => names(k),
          ownKeys: () => {
            shape.value;
            return [...(kids.get(p) ?? [])];
          },
          getOwnPropertyDescriptor: (_, k) =>
            names(k) ? { enumerable: true, configurable: true, writable: true, value: get(join(p, k)) } : undefined,
        },
      );
      nsCache.set(p, px);
    }
    return px;
  };

  const paths = (filter?: Filter, { computed = true } = {}): string[] => {
    shape.value;
    const ok = toPredicate(filter);
    return [...leaves].filter(([p, s]) => ok(p) && (computed || !(s instanceof Computed))).map(([p]) => p);
  };

  const snapshot = (filter?: Filter, { at = '', computed = true } = {}): Patch => {
    const out: Patch = {};
    for (const p of paths(filter, { computed }))
      if (!at || p.startsWith(`${at}.`))
        try {
          expand(out, at ? p.slice(at.length + 1) : p, leaves.get(p)?.value);
        } catch {} // a computed that is failing right now is left out; whoever reads it directly gets the error
    return out;
  };

  return {
    get,
    set,
    merge,
    remove,
    has,
    define,
    paths,
    snapshot,
    onPatch: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get $() {
      return ns('');
    },
  };
};
