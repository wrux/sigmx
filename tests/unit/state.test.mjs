import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batch, computed, effect, signal } from '../../dist/kernel/reactive.js';
import { createStore } from '../../dist/kernel/state.js';

test('set/get/merge with nested paths and JSON merge-patch semantics', () => {
  const s = createStore();
  s.set('user', { name: 'a', tags: ['x'] });
  assert.equal(s.get('user.name'), 'a');
  s.merge({ user: { name: 'b', age: 3 } });
  assert.deepEqual(s.snapshot(), { user: { name: 'b', tags: ['x'], age: 3 } });
  s.merge({ user: { age: null } });
  assert.equal(s.has('user.age'), false);
  s.merge({ user: { name: 'z' } }, { ifMissing: true });
  assert.equal(s.get('user.name'), 'b');
});

test('reading an unknown path returns undefined and re-runs once it exists', () => {
  const s = createStore();
  const seen = [];
  effect(() => seen.push(s.get('later')));
  s.set('later', 1);
  assert.deepEqual(seen, [undefined, 1]);
});

test('arrays notify on in-place mutation; computeds live in the store', () => {
  const s = createStore();
  s.set('items', [1]);
  s.define(
    'count',
    computed(() => s.get('items').length),
  );
  const seen = [];
  effect(() => seen.push(s.get('count')));
  s.get('items').push(2);
  assert.deepEqual(seen, [1, 2]);
  assert.throws(() => s.set('count', 9));
});

test('objects nested in an array signal are reactive, and array methods notify once', () => {
  const s = createStore();
  s.set('todos', [{ done: false }, { done: false }]);
  const seen = [];
  effect(() => seen.push(s.get('todos').filter((t) => t.done).length));
  s.get('todos')[0].done = true;
  assert.deepEqual(seen, [0, 1], 'in-place mutation of a nested object notifies');
  let runs = 0;
  effect(() => {
    s.get('todos').length;
    runs++;
  });
  s.get('todos').push({ done: true });
  s.get('todos').splice(0, 1);
  assert.equal(runs, 3, 'push and splice each notify exactly once');
  assert.deepEqual(
    s.snapshot(undefined, { at: 'todos' }),
    {},
    'a snapshot rooted at a leaf is empty, not { "": value }',
  );
});

test('patch events are batched and nested; removals are null', () => {
  const s = createStore();
  const patches = [];
  s.onPatch((p) => patches.push(p));
  s.merge({ a: { b: 1 }, c: 2 });
  s.remove('c');
  assert.deepEqual(patches, [{ a: { b: 1 }, c: 2 }, { c: null }]);
});

test('the root proxy is the expression scope: strict code writes and reads through it', () => {
  const s = createStore();
  s.set('count', 1);
  const fn = new Function(
    '$',
    '"use strict"; $.count++; $.user = { name: "n" }; return [$.count, $.user.name, $["count"]]',
  );
  assert.deepEqual(fn(s.$), [2, 'n', 2]);
  assert.equal(JSON.stringify(s.$), '{"count":2,"user":{"name":"n"}}');
});

test('merge skips computed leaves instead of failing the whole patch', () => {
  const s = createStore();
  s.set('a', 1);
  s.define(
    'double',
    computed(() => s.get('a') * 2),
  );
  s.merge({ double: 99, a: 5 });
  assert.equal(s.get('a'), 5);
  assert.equal(s.get('double'), 10);
});

test('retired arrays and their nested objects cannot publish stale patches or wake readers', () => {
  for (const replace of [
    (s) => s.set('items', ['new']),
    (s) => s.set('items', 'empty'),
    (s) => s.remove('items'),
    (s) => s.set('items', { count: 1 }),
  ]) {
    const s = createStore();
    s.set('items', [{ n: 1 }]);
    const old = s.$.items;
    const row = old[0];
    replace(s);
    const patches = [];
    s.onPatch((p) => patches.push(p));
    let runs = 0;
    const stop = effect(() => {
      s.get('items');
      runs++;
    });
    old.push(2);
    row.n++;
    delete old[0];
    assert.deepEqual(patches, []);
    assert.equal(runs, 1);
    stop();
  }
});

test('an update through a reused row publishes only the current array', () => {
  const s = createStore();
  const row = { n: 1 };
  s.set('items', [row, { n: 2 }]);
  const selected = s.$.items[0];
  s.set('items', [row]);
  const patches = [];
  s.onPatch((p) => patches.push(JSON.stringify(p)));
  selected.n++;
  s.$.items[0].n++;
  assert.deepEqual(patches, ['{"items":[{"n":2}]}', '{"items":[{"n":3}]}']);
});

test('copying array entries through spread does not double-subscribe nested writes', () => {
  const s = createStore();
  s.set('items', [{ n: 1 }]);
  s.$.items = [...s.$.items, { n: 2 }];
  const patches = [];
  s.onPatch((p) => patches.push(JSON.stringify(p)));
  s.$.items[0].n++;
  assert.deepEqual(patches, ['{"items":[{"n":2},{"n":2}]}']);
});

test('removed rows stay quiet even after reading their nested fields again', () => {
  const s = createStore();
  const live = { n: 1 };
  const cycle = { live };
  cycle.self = cycle;
  Object.defineProperty(cycle, 'lazy', { enumerable: true, get: assert.fail });
  s.set('items', [{ deep: { n: 1 } }, cycle]);
  const old = s.$.items.shift();
  const patches = [];
  s.onPatch((p) => patches.push(p));
  old.deep.n++;
  assert.equal(patches.length, 0);
  const selected = s.$.items[0].live;
  s.$.items.length = 0;
  selected.n++;
  assert.equal(patches.length, 1);
  s.$.items.push(cycle);
  selected.n++;
  assert.equal(patches.length, 3);
  assert.equal(s.$.items[0].live.n, 3);
});

test('direct signal replacement also retires previously read rows', () => {
  const s = createStore();
  const items = signal([{ n: 1 }]);
  s.define('items', items);
  const row = s.$.items[0];
  const patches = [];
  s.onPatch((p) => patches.push(p));
  items.value = [];
  row.n++;
  assert.deepEqual(patches, []);
});

test('editing 1000 saved rows after reordering needs at most one membership scan', () => {
  const s = createStore();
  let scans = 0;
  const rows = new Proxy(
    Array.from({ length: 1000 }, () => ({ n: 0 })),
    {
      ownKeys(target) {
        scans++;
        return Reflect.ownKeys(target);
      },
    },
  );
  s.set('items', rows);
  const edits = [...s.$.items];
  for (const row of edits) row.n++;
  assert.equal(scans, 0);
  s.$.items.reverse();
  let patches = 0;
  s.onPatch(() => patches++);
  for (const row of edits) row.n++;
  assert.equal(patches, 1000);
  assert.ok(scans <= 1);
});

test('pushing into a saved nested array does not repeatedly scan sibling rows', () => {
  const s = createStore();
  let scans = 0;
  const sibling = new Proxy(
    {},
    {
      ownKeys() {
        scans++;
        return [];
      },
    },
  );
  s.set('items', [sibling, []]);
  const saved = s.$.items[1];
  for (let i = 0; i < 100; i++) saved.push(i);
  assert.equal(scans, 0);
});

test('a failing patch listener does not defer other listeners or another store to a later write', () => {
  const a = createStore();
  const b = createStore();
  const seen = [];
  const error = new Error('patch');
  const off = a.onPatch(() => {
    throw error;
  });
  a.onPatch((p) => seen.push(p));
  b.onPatch((p) => seen.push(p));
  assert.throws(
    () =>
      batch(() => {
        a.set('one', 1);
        b.set('two', 2);
      }),
    (e) => e === error,
  );
  off();
  assert.deepEqual(seen, [{ one: 1 }, { two: 2 }]);
  b.set('three', 3);
  assert.deepEqual(seen.at(-1), { three: 3 });
});

test('scoped snapshots strip only the requested path and isolate failing computed leaves', () => {
  const store = createStore();
  store.merge({ user: { profile: { name: 'สมชาย', address: { city: '東京' } }, profileExtra: { other: true } } });
  store.define(
    'user.profile.label',
    computed(() => `ชื่อ ${store.$.user.profile.name}`),
  );
  store.define(
    'user.profile.unavailable',
    computed(() => {
      throw new Error('unavailable');
    }),
  );
  const profile = { name: 'สมชาย', address: { city: '東京' } };
  assert.deepEqual(store.snapshot(undefined, { at: 'user.profile' }), { ...profile, label: 'ชื่อ สมชาย' });
  assert.deepEqual(store.snapshot(undefined, { at: 'user.profile', computed: false }), profile);
  assert.deepEqual(store.snapshot(), {
    user: { profile: { ...profile, label: 'ชื่อ สมชาย' }, profileExtra: { other: true } },
  });
});

test('a shared array and spread copies publish all live aliases as one patch and render once', () => {
  const store = createStore();
  const $ = store.$;
  $.a = [{ n: 0 }];
  $.b = $.a;
  $.copy = [...$.a];
  const row = $.a[0];
  const seen = [];
  const stop = effect(() => seen.push([$.a[0].n, $.b[0].n, $.copy[0].n]));
  const readers = { a: [], b: [], copy: [] };
  const stops = Object.keys(readers).map((k) => effect(() => readers[k].push($[k][0].n)));
  const patches = [];
  store.onPatch((patch) => patches.push(Object.keys(patch).sort()));
  row.n++;
  assert.deepEqual(seen, [
    [0, 0, 0],
    [1, 1, 1],
  ]);
  assert.deepEqual(patches, [['a', 'b', 'copy']]);
  $.b[0] = { n: 2 };
  assert.deepEqual(patches.at(-1), ['a', 'b']);
  row.n++;
  assert.deepEqual(patches.at(-1), ['copy']);
  assert.deepEqual(seen.at(-1), [2, 2, 2]);
  assert.deepEqual(readers, { a: [0, 1, 2], b: [0, 1, 2], copy: [0, 1, 2] });
  for (const dispose of stops) dispose();
  stop();
});

test('moving a row to a new leaf keeps saved references live only in their new owner', () => {
  const store = createStore();
  const $ = store.$;
  $.source = [{ nested: [0] }];
  const row = $.source[0];
  const nested = row.nested;
  $.dest = [row];
  delete $.source;
  const seen = [];
  const stop = effect(() => seen.push($.dest[0].nested?.length));
  const patches = [];
  store.onPatch((p) => patches.push(Object.keys(p)));
  nested.push(1);
  assert.deepEqual(seen, [1, 2]);
  assert.deepEqual(patches, [['dest']]);
  delete $.dest[0].nested;
  nested.push(2);
  assert.equal(patches.length, 2);
  stop();
});

test('unrelated lists are indexed at most once across repeated edits and discover newly shared rows', () => {
  const store = createStore();
  const $ = store.$;
  let scans = 0;
  $.other = new Proxy([{}], {
    ownKeys(target) {
      scans++;
      return Reflect.ownKeys(target);
    },
  });
  $.rows = [{ n: 0 }];
  const row = $.rows[0];
  const patches = [];
  store.onPatch((p) => patches.push(Object.keys(p).sort()));
  for (let i = 0; i < 100; i++) row.n++;
  assert.ok(scans <= 1);
  assert.deepEqual(patches.at(-1), ['rows']);
  $.other.push(row);
  row.n++;
  assert.deepEqual(patches.at(-1), ['other', 'rows']);
});

test('computed array views refresh for shared edits without becoming writable patch paths', () => {
  const store = createStore();
  const $ = store.$;
  $.items = [{ n: 1 }];
  store.define(
    'view',
    computed(() => $.items),
  );
  const seen = [];
  const stop = effect(() => seen.push([$.view.length, $.view[0].n]));
  const patches = [];
  store.onPatch((patch) => patches.push(Object.keys(patch)));
  $.items[0].n++;
  $.items.push({ n: 3 });
  assert.deepEqual(seen, [
    [1, 1],
    [1, 2],
    [2, 2],
  ]);
  assert.deepEqual(patches, [['items'], ['items']]);
  stop();
});

test('alternating appends index only new rows and still discover shared descendants', () => {
  const store = createStore();
  const $ = store.$;
  let scans = 0;
  for (const k of ['a', 'b']) {
    $[k] = new Proxy([], {
      ownKeys(target) {
        scans++;
        return Reflect.ownKeys(target);
      },
    });
  }
  for (let i = 0; i < 100; i++) {
    $.a.push({ n: i });
    $.b.push({ n: i });
  }
  const shared = $.a[0];
  $.b.push({ nested: [shared] });
  const patches = [];
  store.onPatch((p) => patches.push(Object.keys(p).sort()));
  shared.n++;
  assert.deepEqual(patches, [['a', 'b']]);
  assert.ok(scans <= 2, `expected a single scan per array, got ${scans}`);
});

test('restoring an external array after detached edits discards old membership hits and misses', () => {
  const store = createStore();
  const original = [{ n: 1 }];
  const source = signal(original);
  store.define('items', source);
  const items = store.$.items;
  const retired = items[0];
  store.$.other = [{ n: 2 }];
  const added = store.$.other[0];
  added.n++; // establish a miss while items still contains only the original row
  source.value = [];
  items.splice(0, 1, added);
  source.value = original;
  const changed = [];
  store.onPatch((patch) => changed.push(Object.keys(patch).sort()));
  retired.n++;
  assert.deepEqual(changed, []);
  added.n++;
  assert.deepEqual(changed, [['items', 'other']]);
});

test('a nested reorder keeps its container live without rescanning the list for every move', () => {
  const store = createStore();
  let scans = 0;
  store.$.groups = new Proxy([Array.from({ length: 500 }, (_, n) => ({ n }))], {
    ownKeys(target) {
      scans++;
      return Reflect.ownKeys(target);
    },
  });
  const rows = store.$.groups[0];
  const first = rows[0];
  const patches = [];
  store.onPatch((patch) => patches.push(patch.groups[0][0].n));
  rows.reverse();
  assert.deepEqual(patches, [499]);
  assert.ok(scans <= 1, `reverse needed ${scans} full membership scans`);
  rows.pop();
  first.n++;
  assert.deepEqual(patches, [499, 499]);
});

test('a rejected length reduction still publishes the removed tail and retires its rows', () => {
  const store = createStore();
  const raw = [{ n: 0 }, { n: 1 }, { n: 2 }, { n: 3 }];
  Object.defineProperty(raw, 1, { configurable: false });
  store.$.items = raw;
  const tail = store.$.items[3];
  const lengths = [];
  const stop = effect(() => lengths.push(store.$.items.length));
  const patches = [];
  store.onPatch((patch) => patches.push(patch.items.length));
  assert.throws(() => {
    store.$.items.length = 0;
  }, TypeError);
  assert.equal(raw.length, 2);
  tail.n++;
  assert.deepEqual(lengths, [4, 2]);
  assert.deepEqual(patches, [2]);
  assert.equal(Reflect.set(store.$.items, 'length', 0), false);
  assert.deepEqual(patches, [2]);
  stop();
});

test('frozen array values preserve function identity and rejected writes stay silent', () => {
  const store = createStore();
  const fn = () => 1;
  store.$.items = Object.freeze([fn]);
  const items = store.$.items;
  const patches = [];
  store.onPatch((patch) => patches.push(patch));
  assert.equal(items[0], fn);
  assert.equal(items.constructor, Array);
  assert.equal(Reflect.set(items, 0, 2), false);
  assert.equal(Reflect.deleteProperty(items, 0), false);
  assert.throws(() => items.push(2), TypeError);
  assert.deepEqual(patches, []);
});

test('unchanged arrays skip notification while holes, signed zero and setter calls remain observable', () => {
  const store = createStore();
  const raw = [NaN, 0, undefined, { n: 3 }];
  delete raw[2];
  store.$.items = raw;
  const items = store.$.items;
  const patches = [];
  store.onPatch((p) => patches.push(p.items.length));
  items[0] = NaN;
  const saved = items[3];
  items[3] = saved;
  items[3].n = 3;
  items.splice(0, 0);
  items.push();
  delete items[2];
  assert.deepEqual(patches, []);
  items[2] = undefined;
  assert.ok(2 in items);
  delete items[2];
  assert.equal(2 in items, false);
  items[1] = -0;
  assert.ok(Object.is(items[1], -0));
  assert.deepEqual(patches, [4, 4, 4]);
  let writes = 0;
  Object.defineProperty(raw[3], 'value', {
    set() {
      writes++;
    },
  });
  items[3].value = undefined;
  assert.equal(writes, 1);
  items.length = 0;
  items.pop();
  assert.deepEqual(patches, [4, 4, 4, 4, 0]);
});

test('an effect that sorts its own array settles when the order stops changing', () => {
  const store = createStore();
  store.$.items = [2, 1, 3];
  let runs = 0;
  const stop = effect(() => {
    if (++runs > 3) throw new Error('sorting an ordered array kept waking its readers');
    store.$.items.sort();
  });
  assert.deepEqual([...store.$.items], [1, 2, 3]);
  assert.equal(runs, 2);
  stop();
});

test('scoped and dotted merges respect computed and ifMissing ancestors without blocking other keys', () => {
  const store = createStore();
  store.set('user.name', 'Ada');
  store.define(
    'user.label',
    computed(() => store.$.user.name.toUpperCase()),
  );
  assert.equal(store.$.user.label, 'ADA');
  const patches = [];
  store.onPatch((p) => patches.push(p));
  store.merge({ text: 'replacement' }, { at: 'user.label' });
  store.merge({ text: 'replacement' }, { at: 'user.name.deep', ifMissing: true });
  store.merge({ 'user.label.nested': 0, 'user.name.nested': 1, 'user.age': 42 }, { ifMissing: true });
  assert.deepEqual(store.snapshot(), { user: { name: 'Ada', label: 'ADA', age: 42 } });
  assert.deepEqual(patches, [{ user: { age: 42 } }]);
  store.merge({ 'user.label.deeper.text': 'ignored', 'user.name': 'Grace' });
  assert.equal(store.$.user.label, 'GRACE');
  assert.deepEqual(patches.at(-1), { user: { name: 'Grace' } });
});

test('namespace replacement retires missing keys and keeps unchanged signals and proxy identities', () => {
  const store = createStore();
  const $ = store.$;
  $.user = { name: 'Ada', address: { town: '東京' }, old: true };
  const user = $.user;
  const address = user.address;
  assert.equal(user, $.user);
  assert.equal(user.address, address);
  assert.ok(store.has('user'));
  assert.ok(store.has('user.name'));
  const seen = [];
  const stop = effect(() => seen.push(user.name));
  const patches = [];
  const off = store.onPatch((patch) => patches.push(patch));
  $.user = { name: 'Ada', age: 42 };
  assert.deepEqual(Object.keys(user).sort(), ['age', 'name']);
  assert.deepEqual(patches, [{ user: { address: { town: null }, old: null, age: 42 } }]);
  assert.deepEqual(seen, ['Ada']);
  assert.equal('town' in address, false);
  assert.deepEqual(Object.getOwnPropertyDescriptor(user, 'age'), {
    value: 42,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  off();
  $.user.name = 'Grace';
  assert.deepEqual(seen, ['Ada', 'Grace']);
  assert.equal(patches.length, 1);
  stop();
  $.user = 3;
  assert.deepEqual(store.paths(), ['user']);
  assert.deepEqual(Reflect.ownKeys(user), []);
  store.remove('');
  assert.equal(store.$, $);
  assert.deepEqual(Object.keys($), []);
  $.after = 1;
  assert.deepEqual(Object.keys($), ['after']);
});

test('conditional cleanup wakes readers only when the installed owner is removed', () => {
  const store = createStore();
  const first = signal(1);
  const next = signal(2);
  store.define('count', first);
  const values = [];
  const stop = effect(() => values.push(store.$.count));
  store.define('count', next);
  store.remove('count', first);
  assert.equal(store.has('count'), true);
  store.remove('count', next);
  stop();
  assert.deepEqual(values, [1, 2, undefined]);
  assert.equal(store.has('count'), false);
});

test('merge distinguishes namespaces, missing fields and null from an absent patch', () => {
  const store = createStore();
  store.merge({ data: { n: 1 }, extra: { x: 1 }, old: 2 });
  store.merge({ data: 3, extra: null, fresh: 4 }, { ifMissing: true });
  assert.deepEqual(store.snapshot(), { data: { n: 1 }, extra: { x: 1 }, old: 2, fresh: 4 });
  store.merge({ data: null });
  assert.equal(store.has('data'), false);
  store.merge({ child: null }, { at: 'old' });
  assert.deepEqual(store.$.old && Object.keys(store.$.old), []);
  store.merge(null);
  store.merge(['unexpected']);
  assert.deepEqual(store.paths().sort(), ['extra.x', 'fresh']);
  store.define(
    'total',
    computed(() => 5),
  );
  assert.equal(store.get('total'), 5);
  assert.ok(store.paths().includes('total'));
  assert.throws(() => store.set('total', 5), { message: '1' });
  store.set('fresh', null);
  assert.equal(store.has('fresh'), false);
});

test('cached row proxies preserve data methods, dates and writable nested values', () => {
  const store = createStore();
  const date = new Date(0);
  const fn = () => 'value';
  const row = { date, fn };
  Object.defineProperty(row, 'child', { value: { n: 0 }, writable: true, enumerable: true });
  Object.defineProperty(row, 'readonly', { value: { n: 0 }, configurable: true, enumerable: true });
  store.$.items = [row];
  const items = store.$.items;
  assert.equal(items, store.$.items);
  assert.equal(items[0], items[0]);
  assert.equal(items[0].date, date);
  assert.equal(items[0].fn, fn);
  const patches = [];
  store.onPatch((p) => patches.push(p.items[0].child.n + p.items[0].readonly.n));
  items[0].child.n++;
  items[0].readonly.n++;
  assert.deepEqual(patches, [1, 2]);
});

test('nested, scoped and dotted patches agree on values, namespaces and emitted changes', () => {
  const apply = (style, path, base, value, ifMissing) => {
    const store = createStore();
    if (base === 'computed')
      store.define(
        'root',
        computed(() => 9),
      );
    else if (base !== undefined) store.set('root', base);
    const patches = [];
    store.onPatch((patch) => patches.push(patch));
    const at = path.join('.');
    if (style === 'nested')
      store.merge(
        path.reduceRight((child, key) => ({ [key]: child }), { value }),
        { ifMissing },
      );
    if (style === 'scoped') store.merge({ value }, { at, ifMissing });
    if (style === 'dotted') store.merge({ [`${at}.value`]: value }, { ifMissing });
    return [store.has(at), store.snapshot(), patches];
  };
  for (const path of [['root'], ['root', 'ชื่อ', 'اسم']]) {
    for (const base of [undefined, 5, { x: true }, 'computed']) {
      for (const value of [null, false, [1], { n: 2 }]) {
        for (const ifMissing of [true, false]) {
          const expected = apply('nested', path, base, value, ifMissing);
          for (const style of ['scoped', 'dotted']) {
            assert.deepEqual(
              apply(style, path, base, value, ifMissing),
              expected,
              JSON.stringify({ style, path, base, value, ifMissing }),
            );
          }
        }
      }
    }
  }
});

test('array reads leave inherited data alone and handle numeric fields on plain rows', () => {
  const store = createStore();
  store.$.items = [{ length: 1 }];
  const items = store.$.items;
  assert.equal(items[Symbol.unscopables].keys, true);
  assert.equal(items[0].toString, Object.prototype.toString);
  const patches = [];
  store.onPatch((p) => patches.push(p.items[0].length));
  items[0].length = 2;
  assert.deepEqual(patches, [2]);
});

test('growing a sparse list preserves membership for previously saved rows', () => {
  const store = createStore();
  let scans = 0;
  store.$.items = new Proxy([{ n: 0 }], {
    ownKeys(target) {
      scans++;
      return Reflect.ownKeys(target);
    },
  });
  const row = store.$.items[0];
  store.$.items.length = 100;
  row.n++;
  assert.equal(scans, 0);
});

test('string conversion of a namespace does not reserve or invoke signal keys', () => {
  const store = createStore();
  store.$.record = { title: '東京' };
  const record = store.$.record;
  assert.equal(String(record), '[object Object]');
  assert.equal(record.toString, undefined);
  record.toString = 'data';
  record.valueOf = 'more';
  assert.equal(`value=${record}`, 'value=[object Object]');
  assert.equal(record.toString, 'data');
  assert.equal(record.valueOf, 'more');
  assert.deepEqual(JSON.parse(JSON.stringify(record)), { title: '東京', toString: 'data', valueOf: 'more' });
});
