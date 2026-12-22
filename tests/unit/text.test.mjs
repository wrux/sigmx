import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, functionCompiler, transform } from '../../dist/kernel/compile.js';
import { extractExpressions, generateTable } from '../../dist/kernel/precompile.js';
import { precompiled } from '../../dist/kernel/precompiled.js';
import { parseFields, readEvents } from '../../dist/lib/sse.js';
import { formatEvent, patchSignals, readSignals } from '../../dist/server.js';
import { texts } from '../text-fixtures.mjs';

const encode = (s) => new TextEncoder().encode(s);
const receive = async (bytes) => {
  const events = [];
  const body = new ReadableStream({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
  await readEvents(body, (e) => events.push(e));
  return events;
};

for (const [name, value] of Object.entries(texts)) {
  test(`${name} survives one-byte UTF-8 chunks, the BOM and split CRLFs`, async () => {
    const wire = formatEvent(patchSignals({ value }, { id: '一' })).replaceAll('\n', '\r\n');
    const events = await receive(encode(`\ufeff${wire}${wire}`));
    assert.equal(events.length, 2);
    for (const e of events) {
      assert.equal(e.id, '一');
      assert.deepEqual(JSON.parse(parseFields(e.data).signals), { value });
    }
  });

  test(`${name} survives URL, form and JSON signals`, async () => {
    const data = { ชื่อ: value };
    for (const req of [
      new Request(`http://local/?${new URLSearchParams({ sigmx: JSON.stringify(data) })}`),
      new Request('http://local/', { method: 'POST', body: new URLSearchParams(data) }),
      new Request('http://local/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
      }),
    ])
      assert.deepEqual(await readSignals(req), data);
  });
}

test('invalid UTF-8 replaces malformed bytes without swallowing the next event', async () => {
  for (const [bytes, expected] of [
    [[0x80], '�'],
    [[0xc0, 0xaf], '��'],
    [[0xe2, 0x82], '�'],
    [[0xed, 0xa0, 0x80], '���'],
  ]) {
    const events = await receive([...encode('data: A'), ...bytes, ...encode('B\n\ndata: 次\n\n')]);
    assert.deepEqual(
      events.map((e) => e.data),
      [`A${expected}B`, '次'],
    );
  }
  assert.equal((await receive([...encode('data: end'), 0xf0, 0x9f]))[0].data, 'end�');
});

test('JSON escaping preserves unpaired surrogates and control characters', async () => {
  const value = '\ud800x\udfff\u0000\r\n\t';
  const [e] = await receive(encode(formatEvent(patchSignals({ value }))));
  assert.equal(JSON.parse(parseFields(e.data).signals).value, value);
});

test('a NUL in an event id cannot replace the last valid id', async () => {
  const events = await receive(encode('id: one\n\nid: a\0b\ndata: yes\n\nid:\ndata: reset\n\n'));
  assert.deepEqual(
    events.map((e) => e.id),
    ['one', ''],
  );
});

test('runtime and strict precompiled expressions agree on multilingual keys and values', async () => {
  const items = [];
  for (const name of ['ชื่อ', '名前', '姓名', 'الاسم', 'café', 'e\u0301', '𠮷']) {
    const src = `\`📝 \${({value:$${name}}).value}\``;
    items.push({ src, params: ['el', 'evt'], name });
    assert.equal(transform(`${name}$suffix`), `${name}$suffix`);
  }
  const { table } = await import(`data:text/javascript,${encodeURIComponent(generateTable(items))}`);
  for (const { src, name } of items) {
    const $ = { [name]: name };
    assert.equal(compile(functionCompiler, src, [])($, {}), `📝 ${name}`);
    assert.equal(precompiled(table)(src, [])({ $ }, {}), `📝 ${name}`);
  }
  assert.equal(transform('@翻訳($名前)'), '__a.翻訳($.名前)');
});

test('precompiling numeric HTML references matches replacement characters for invalid scalars', () => {
  const html = `<b data-text="'&#65;&#x1f600;&#X4E2D;&#0;&#xD800;&#1114112;&#99999999999999999999;&amp;'"></b>
    <i data-text='   '></i><i data-text='$次'></i>`;
  assert.deepEqual(
    extractExpressions(html, [{ name: 'text' }]).map((e) => e.src),
    ["'A😀中����&'", '$次'],
  );
});

test('an established reconnect delay survives unknown fields and invalid numeric values', async () => {
  const events = await receive(
    encode('retry: 21\n\nunknown: 8\nretry: 1x\nretry: x1\ndata: next\n\nretry: 0\ndata: now\n\n'),
  );
  assert.deepEqual(
    events.map((e) => e.retry),
    [21, 0],
  );
});

test('event formatting matches the multilingual wire fixtures byte for byte', async () => {
  const { readFileSync } = await import('node:fs');
  const fixtures = JSON.parse(readFileSync(new URL('../wire.json', import.meta.url), 'utf8'));
  for (const { wire, ...event } of fixtures) assert.deepEqual(encode(formatEvent(event)), encode(wire));
});
