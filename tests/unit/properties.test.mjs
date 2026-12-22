import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { compile, functionCompiler } from '../../dist/kernel/compile.js';
import { generateTable } from '../../dist/kernel/precompile.js';
import { precompiled } from '../../dist/kernel/precompiled.js';
import { batch, computed, effect, signal } from '../../dist/kernel/reactive.js';
import { createStore } from '../../dist/kernel/state.js';
import { readEvents } from '../../dist/lib/sse.js';
import { applyMask } from '../../dist/plugins/index.js';
import { check, fc } from '../properties.mjs';
import { texts } from '../text-fixtures.mjs';

test('arbitrary SSE byte boundaries agree with independently constructed events', () =>
  check(
    fc.asyncProperty(
      fc.array(fc.array(fc.constantFrom(...Object.values(texts), ''), { minLength: 1, maxLength: 3 }), {
        minLength: 1,
        maxLength: 6,
      }),
      fc.constantFrom('\r', '\n', '\r\n'),
      fc.array(fc.integer({ min: 1, max: 64 }), { minLength: 1, maxLength: 6 }),
      async (events, sep, widths) => {
        await settle();
        const wire = events
          .map((lines, i) => [': heartbeat', `id: ${i}`, ...lines.map((s) => `data: ${s}`), '', ''].join(sep))
          .join('');
        const bytes = new TextEncoder().encode(wire);
        const actual = [];
        let i = 0,
          k = 0;
        await readEvents(
          new ReadableStream({
            pull(c) {
              if (i >= bytes.length) return c.close();
              const end = i + widths[k++ % widths.length];
              c.enqueue(bytes.subarray(i, end));
              i = end;
            },
          }),
          (e) => actual.push([e.id, e.data]),
        );
        assert.deepEqual(
          actual,
          events.map((lines, i) => [String(i), lines.join('\n')]),
        );
      },
    ),
  ));

test('batched merge matches a plain record after each batch and patch replay', () =>
  check(
    fc.property(
      fc.array(
        fc.array(fc.tuple(fc.constantFrom('x', 'y', '名前'), fc.option(fc.integer()), fc.boolean()), { maxLength: 12 }),
        { maxLength: 10 },
      ),
      (groups) => {
        const store = createStore(),
          replica = createStore(),
          expected = {};
        let reports = 0;
        const off = store.onPatch((p) => {
          reports++;
          replica.merge(p);
        });
        for (const group of groups) {
          reports = 0;
          batch(() => {
            for (const [key, v, ifMissing] of group) {
              store.merge({ user: { [key]: v } }, { ifMissing });
              if (ifMissing && key in expected) continue;
              if (v === null) delete expected[key];
              else expected[key] = v;
            }
          });
          assert.ok(reports <= 1);
          assert.deepEqual(store.snapshot().user ?? {}, expected);
          assert.deepEqual(replica.snapshot(), store.snapshot());
        }
        off();
      },
    ),
  ));

test('disposing subscribers stops notifications even during a batch', () =>
  check(
    fc.property(fc.array(fc.integer()), fc.nat(), (values, offset) => {
      const source = signal(0);
      const parity = computed(() => source.value % 2);
      const derived = computed(() => String(parity.value));
      const seen = [];
      const stop = effect(() => seen.push(derived.value));
      const at = offset % (values.length + 1);
      const expected = ['0'];
      for (const n of values.slice(0, at)) {
        source.value = n;
        if (expected.at(-1) !== String(n % 2)) expected.push(String(n % 2));
      }
      batch(() => {
        source.value = 1;
        stop();
      });
      for (const n of values.slice(at)) source.value = n;
      assert.deepEqual(seen, expected);
      stop();
    }),
  ));

test('runtime and emitted expression tables agree with arithmetic on plain values', () =>
  check(
    fc.asyncProperty(
      fc.integer(),
      fc.integer(),
      fc.constantFrom('a', 'ชื่อ', '名前', 'قيمة', 'return', 'in'),
      fc.constantFrom('+', '-', '*', '/', '++ /', '-- /'),
      fc.constantFrom(
        ' ',
        '/**/+',
        '/* $ignored @unused() */',
        '// 📝\r',
        '// ไทย\n',
        '// 中文\u2028',
        '// قيمة\u2029',
      ),
      fc.constantFrom('', ';', 'const marker = "a;b";', '(() => { return /;/.source; })();'),
      fc.constantFrom('', ';', ';; /* done */'),
      async (a, b, key, op, gap, prefix, suffix) => {
        const src = `${prefix}$${key} ${op}${op.endsWith('/') ? ' ' : ''}${gap}$b${suffix}`;
        const store = createStore();
        store.merge({ [key]: a, b });
        const expected = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b;
        const after = op === '++ /' ? a + 1 : op === '-- /' ? a - 1 : a;
        const code = generateTable([{ src, params: ['el', 'evt'] }]);
        const { table } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
        assert.equal(precompiled(table)(src, [])(store, {}), expected);
        assert.equal(store.get(key), after);
        store.set(key, a);
        assert.equal(compile(functionCompiler, src, [])(store.$, {}), expected);
        assert.equal(store.get(key), after);
      },
    ),
  ));

test('computed chains skip equal inner values and reject direct assignment', () => {
  const x = signal(1);
  const odd = computed(() => x.value % 2);
  let calls = 0;
  const label = computed(() => {
    calls++;
    return odd.value ? 'odd' : 'even';
  });
  assert.equal(label.value, 'odd');
  x.value = 3;
  assert.equal(label.value, 'odd');
  assert.equal(calls, 1);
  assert.throws(() => {
    label.value = 'even';
  }, /Error: 1$/);
});

test('a running effect can stop itself before reading another source', () => {
  const run = signal(false),
    value = signal(0);
  let count = 0;
  const stop = effect(() => {
    if (run.value) stop();
    count += value.value + 1;
  });
  run.value = true;
  value.value++;
  assert.equal(count, 2);
});

test('redefining a leaf releases the old source and refreshes readers', () => {
  const store = createStore(),
    previous = signal(1);
  store.define('a', previous);
  const seen = [];
  const stop = effect(() => seen.push(store.get('a')));
  store.define('a', signal(2));
  previous.value = 3;
  stop();
  assert.deepEqual(seen, [1, 2]);
});

test('saved row edits publish exactly the lists that still contain the row', () =>
  check(
    fc.property(
      fc.array(
        fc.tuple(fc.constantFrom('replace', 'edit', 'remove', 'append', 'reverse', 'copy', 'restore'), fc.nat()),
        {
          minLength: 1,
          maxLength: 30,
        },
      ),
      (steps) => {
        const store = createStore();
        const $ = store.$;
        const source = signal([{ value: 0 }]);
        store.define('rows', source);
        const saved = [$.rows[0]];
        const values = [0];
        let order = [0];
        let copy = [];
        let emitted = [];
        store.onPatch((patch) => emitted.push(JSON.parse(JSON.stringify(patch))));
        for (const [op, n] of steps) {
          emitted = [];
          const id = n % saved.length;
          if (op === 'restore') {
            const previous = source.value;
            const detached = $.rows;
            source.value = [];
            detached.splice(0, 1, saved[id]);
            order.splice(0, 1, id);
            source.value = previous;
          } else if (op === 'copy') {
            copy = order.slice();
            $.copy = [...$.rows];
          } else if (op === 'edit') {
            saved[id].value++;
            values[id]++;
          } else if (op === 'append') {
            order.push(saved.length);
            values.push(n);
            $.rows.push({ value: n });
            saved.push($.rows.at(-1));
          } else if (op === 'replace') {
            order = [id, ...order];
            $.rows = [saved[id], ...$.rows];
          } else if (op === 'remove') {
            if (!order.length) continue;
            const index = n % order.length;
            order.splice(index, 1);
            $.rows.splice(index, 1);
          } else {
            order.reverse();
            $.rows.reverse();
          }
          const rows = order.map((i) => ({ value: values[i] }));
          const copied = copy.map((i) => ({ value: values[i] }));
          const patch = {};
          const unchanged = op === 'reverse' && order.every((v, i) => v === order.at(-1 - i));
          if (!unchanged && op !== 'restore' && op !== 'copy' && (op !== 'edit' || order.includes(id)))
            patch.rows = rows;
          if (op === 'copy' || (op === 'edit' && copy.includes(id))) patch.copy = copied;
          assert.deepEqual(emitted, Object.keys(patch).length ? [patch] : []);
          assert.deepEqual([...$.rows], rows);
          assert.deepEqual([...($.copy ?? [])], copied);
        }
      },
    ),
  ));

test('array mutations agree with native arrays on sparse, sealed and partially writable data', () =>
  check(
    fc.property(
      fc.array(fc.constantFrom(undefined, NaN, -0, 0, 1, 2), { maxLength: 12 }),
      fc.nat(12),
      fc.constantFrom('ordinary', 'sealed', 'frozen', 'fixed index', 'fixed length'),
      fc.constantFrom('reverse', 'sort', 'shift', 'pop', 'push', 'splice', 'fill', 'copyWithin', 'truncate'),
      (values, index, mode, op) => {
        const make = () => {
          const list = values.slice();
          delete list[index];
          if (mode === 'sealed') Object.seal(list);
          if (mode === 'frozen') Object.freeze(list);
          if (mode === 'fixed length') Object.defineProperty(list, 'length', { writable: false });
          if (mode === 'fixed index' && list.length)
            Object.defineProperty(list, index % list.length, { configurable: false, writable: false });
          return list;
        };
        const run = (list) => {
          try {
            if (op === 'truncate') return Reflect.set(list, 'length', index);
            const args = { push: [1], splice: [index, 2, 1], fill: [0, index], copyWithin: [index, 0] };
            const result = list[op](...(args[op] ?? []));
            return result === list ? 'self' : result;
          } catch (error) {
            return error.name;
          }
        };
        const expected = make();
        const before = expected.slice();
        const store = createStore();
        store.$.list = make();
        const patches = [];
        store.onPatch(({ list }) => patches.push(list.slice()));
        assert.deepEqual(run(store.$.list), run(expected));
        // Slice preserves holes and values while dropping descriptor flags.
        const after = expected.slice();
        assert.deepEqual(store.$.list.slice(), after);
        assert.deepEqual(patches, isDeepStrictEqual(before, after) ? [] : [after]);
      },
    ),
  ));

const maskText = fc
  .array(fc.constantFrom('9', 'a', '*', '📞', '𐀀', '東', 'س', '-', ' ', '1', 'B', '\ud800', '\udc00', '\n'), {
    maxLength: 24,
  })
  .map((parts) => parts.join(''));

test('a formatted mask prefix stays unchanged, including supplementary literals', () =>
  check(
    fc.property(maskText, fc.nat(), (pattern, n) => {
      const chars = [...pattern];
      const prefix = chars
        .slice(0, n % (chars.length + 1))
        .map((m) => (m === '9' ? '7' : m === 'a' ? 'Z' : m === '*' ? 'b' : m))
        .join('');
      assert.equal(applyMask(pattern, prefix), prefix);
    }),
  ));

test('formatting arbitrary input twice leaves the first mask result intact', () =>
  check(
    fc.property(maskText, maskText, (pattern, raw) => {
      const formatted = applyMask(pattern, raw);
      assert.equal(applyMask(pattern, formatted), formatted);
    }),
  ));
