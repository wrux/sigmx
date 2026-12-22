import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { batch, computed, effect, signal } from '../dist/kernel/reactive.js';
import { createStore } from '../dist/kernel/state.js';
import { parseBlock, readEvents } from '../dist/lib/sse.js';

function model(name, input) {
  const output = execFileSync('lean', ['-DwarningAsError=true', '--run', `${name}.lean`], {
    cwd: new URL('.', import.meta.url),
    input: `${JSON.stringify(input)}\n`,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'inherit'],
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(output);
}

const encoder = new TextEncoder();
const cases = [];
function add(bytes, cuts) {
  const chunks = [];
  let from = 0;
  for (const to of [...cuts, bytes.length]) {
    chunks.push(bytes.slice(from, to));
    from = to;
  }
  cases.push(chunks);
}

// All runs of up to five CR/LF characters, including overlapping separators.
// Test every way of splitting the run, leaving data visible on both sides.
function endings(run) {
  const first = encoder.encode('data: a');
  const bytes = encoder.encode(`data: a${run}data: b`);
  for (let mask = 0; mask < 2 ** (run.length + 1); mask++) {
    const cuts = [];
    for (let i = 0; i <= run.length; i++) if (mask & (1 << i)) cuts.push(first.length + i);
    add(bytes, cuts);
  }
  if (run.length < 5) {
    endings(`${run}\r`);
    endings(`${run}\n`);
  }
}
endings('');

// Include splits inside UTF-8 characters, empty reads, retained metadata and EOF.
for (const wire of [
  '',
  'data:\r\rdata: tail',
  'id: 9\r\n\r\nretry: 100\n\ndata: one\r\ndata: two\r',
  '\uFEFF: comment\r\nevent: update\ndata: 東京🚀\r\n\r\ndata: مرحبا',
  'data: ไทย\n\r\nid:\rdata: fin\n\n',
]) {
  const bytes = encoder.encode(wire);
  for (let i = 0; i <= bytes.length; i++) add(bytes, [i, i]);
  add(bytes, Array.from(bytes.keys()));
}

const decoded = cases.map((chunks) => {
  const decoder = new TextDecoder();
  return [...chunks.map((chunk) => decoder.decode(chunk, { stream: true })), decoder.decode()];
});
const blocks = model('Stream', decoded);
assert.equal(blocks.length, cases.length);

for (const [i, chunks] of cases.entries()) {
  // Share the production field parser to isolate framing. Field semantics are
  // covered independently in the normal unit and generated suites.
  const state = {};
  const expected = [];
  for (const block of blocks[i]) parseBlock(block, state, (event) => expected.push(event));
  const events = [];
  const actual = {};
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  await readEvents(stream, (event) => events.push(event), actual);
  assert.deepEqual({ events, state: actual }, { events: expected, state }, JSON.stringify(decoded[i]));
}
console.log('Lean stream proofs checked. Production reader matched', cases.length, 'byte chunkings.');

// Enumerate short traces over a fixed alphabet so every failure is replayable.
function sequences(alphabet, length) {
  if (!length) return [[]];
  return sequences(alphabet, length - 1).flatMap((xs) => alphabet.map((x) => [...xs, x]));
}

const paths = ['a', 'a.b', 'a.b.c', 'a.d', 'ab'].map((p) => p.split('.'));
const writes = paths.flatMap((path) =>
  [false, true].flatMap((missing) => [null, 0, 1].map((value) => ({ path, value, missing }))),
);
const merges = sequences(writes, 2);
for (const key of ['', 'constructor', '__proto__', 'prototype']) {
  for (const path of [
    [key, 'b'],
    ['a', key],
    ['a', key, 'c'],
  ]) {
    merges.push([
      { path: ['a'], value: 1, missing: false },
      { path, value: 2, missing: false },
    ]);
  }
}
for (const write of writes) {
  merges.push([
    { path: ['a', 'b'], value: 1, missing: false },
    { path: ['a', 'd'], value: 0, missing: false },
    { path: ['a', 'b'], value: null, missing: false },
    write,
  ]);
}
const snapshots = model('Merge', [paths, merges]);
assert.equal(snapshots.length, merges.length);
for (const [i, trace] of merges.entries()) {
  for (const mode of ['nested', 'dotted', 'scoped']) {
    const store = createStore();
    const actual = trace.map(({ path, value, missing }) => {
      const options = { ifMissing: missing };
      // The empty string denotes root in "at", so keep empty segments in the key.
      if (mode === 'nested' && !path.includes('')) {
        store.merge(
          path.reduceRight((v, k) => ({ [k]: v }), value),
          options,
        );
      } else if (mode === 'scoped' && !path.includes('')) {
        store.merge({ [path.at(-1)]: value }, { ...options, at: path.slice(0, -1).join('.') });
      } else {
        store.merge({ [path.join('.')]: value }, options);
      }
      if (path.some((k) => ['', '__proto__', 'prototype', 'constructor'].includes(k))) {
        assert.equal(store.has(path.join('.')), false, JSON.stringify({ mode, trace }));
      }
      return paths.map((parts) => {
        const p = parts.join('.');
        return !store.has(p) ? -2 : typeof store.get(p) === 'number' ? store.get(p) : -1;
      });
    });
    assert.deepEqual(actual, snapshots[i], JSON.stringify({ mode, trace }));
  }
}
console.log('Lean merge proofs checked.', merges.length, 'traces matched in three path forms.');

const batches = sequences([0, 1, 2, null], 5).flatMap((xs) => [
  [xs, [1], [2]],
  [xs.slice(0, 2), xs.slice(2), [0]],
]);
const effects = model('Reactive', batches);
assert.equal(effects.length, batches.length);
for (const [i, trace] of batches.entries()) {
  const store = createStore();
  const reports = [];
  const off = store.onPatch((p) => reports.push(p));
  const source = signal(0);
  const parity = computed(() => source.value % 2);
  const half = computed(() => Math.floor(source.value / 2));
  const joined = computed(() => parity.value + half.value);
  const observed = [source, parity, joined];
  const logs = observed.map(() => []);
  const stops = observed.map((node, j) => effect(() => logs[j].push(node.value)));
  assert.deepEqual(logs, [[0], [0], [0]]);
  const actual = trace.map((xs) => {
    for (const log of logs) log.length = 0;
    batch(() => {
      for (const x of xs) {
        batch(() => {
          store.merge({ count: x });
          if (x === null) {
            for (const stop of stops) stop();
          } else source.value = x;
        });
        assert.ok(!reports.length && logs.every((log) => !log.length), JSON.stringify(trace));
      }
    });
    return [logs.map((log) => [...log]), reports.splice(0)];
  });
  for (const stop of stops) stop();
  for (const node of [joined, half, parity]) node.dispose();
  off();
  const [runs, changes] = effects[i];
  const expected = runs.map(([direct, [derived, joined]], j) => [
    [direct, derived, joined],
    changes[j].map((n) => ({ count: n ? n - 1 : null })),
  ]);
  assert.deepEqual(actual, expected, JSON.stringify(trace));
}
console.log('Lean observer proofs checked.', batches.length, 'nested batch traces matched.');
