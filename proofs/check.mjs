import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseBlock, readEvents } from '../dist/lib/sse.js';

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
const output = execFileSync('lean', ['-DwarningAsError=true', '--run', 'Stream.lean'], {
  cwd: new URL('.', import.meta.url),
  input: `${JSON.stringify(decoded)}\n`,
  encoding: 'utf8',
  stdio: ['pipe', 'pipe', 'inherit'],
});
const blocks = JSON.parse(output);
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
