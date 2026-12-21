import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { createSigmx } from '../../dist/kernel/index.js';
import { morph } from '../../dist/plugins/server-events/morph.js';
import { all } from '../../dist/presets/all.js';
import { check, fc } from '../properties.mjs';
import { texts } from '../text-fixtures.mjs';
import { jsonResponse, mockFetch, native } from './helpers.mjs';

test('keyed edits match a fresh tree, retain survivors and replay without writes', () =>
  check(
    // Give the simulated DOM an event-loop turn to release each detached tree.
    fc.asyncProperty(
      fc.array(fc.uniqueArray(fc.integer({ min: 0, max: 12 }), { maxLength: 13 }), { minLength: 2, maxLength: 8 }),
      async (states) => {
        const list = document.createElement('ul');
        const observer = new MutationObserver(() => {});
        observer.observe(list, { subtree: true, attributes: true, characterData: true, childList: true });
        try {
          for (const [step, ids] of states.entries()) {
            const before = new Map([...list.children].map((el) => [el.id, el]));
            const next = document.createElement('ul');
            for (const id of ids) {
              const li = document.createElement('li');
              li.id = `row${id}`;
              li.textContent = Object.values(texts)[(step + id) % Object.keys(texts).length];
              next.append(li);
            }
            const expected = next.cloneNode(true);
            morph(list, next);
            assert.equal(list.outerHTML, expected.outerHTML);
            for (const el of list.children) if (before.has(el.id)) assert.equal(el, before.get(el.id));
            observer.takeRecords();
            morph(list, expected);
            assert.equal(observer.takeRecords().length, 0);
          }
        } finally {
          observer.disconnect();
          await settle();
        }
      },
    ),
  ));

test('lifecycle model keeps one handler and rejects late responses after teardown', async (t) => {
  const pending = [];
  const active = new Set();
  const failures = [];
  let rid;
  const track = ({ detail }) => {
    if (detail.type === 'started') {
      rid = detail.rid;
      active.add(rid);
    } else if (detail.type === 'error') failures.push(detail.rid);
    else if (!active.delete(detail.rid)) failures.push('unmatched finish');
  };
  document.addEventListener('sigmx-fetch', track);
  t.after(() => document.removeEventListener('sigmx-fetch', track));
  mockFetch(t, (req) => new Promise((resolve) => pending.push({ req, resolve, rid })));
  await check(
    fc.asyncProperty(
      fc.array(fc.constantFrom('click', 'start', 'resolve', 'latest', 'fail', 'detach', 'attach', 'replace', 'write'), {
        minLength: 5,
        maxLength: 22,
      }),
      async (steps) => {
        // Keep each shrink attempt independent after a failed assertion.
        active.clear();
        failures.length = 0;
        const errors = [];
        const instance = createSigmx({ plugins: all, autoStart: false, onError: (e) => errors.push(e.message) });
        const root = document.createElement('main');
        document.body.append(root);
        const make = () => {
          const el = document.createElement('section');
          el.innerHTML = `<button data-on:click="$count++"></button><button data-on:click="@get('/model')"></button><output data-text="$count"></output>`;
          return el;
        };
        let node = make(),
          attached = true,
          count = 0,
          result = 0,
          current;
        root.append(node);
        instance.store.merge({ count, result });
        instance.apply(root);
        try {
          for (const step of steps) {
            const expectedErrors = [];
            if (step === 'write') instance.$.count = ++count;
            if (step === 'click') {
              node.firstChild.click();
              if (attached) count++;
            }
            if (step === 'start') {
              const size = pending.length;
              node.children[1].click();
              assert.equal(pending.length, size + Number(attached));
              if (attached) current = pending.at(-1);
            }
            if (['resolve', 'latest', 'fail'].includes(step) && pending.length) {
              const next = step === 'latest' ? pending.pop() : pending.shift();
              const incoming = result + 1;
              if (next === current) {
                current = undefined;
                if (step === 'fail') expectedErrors.push(next.rid);
                else result = incoming;
              }
              next.resolve(
                step === 'fail' ? new native.Response(null, { status: 503 }) : jsonResponse({ result: incoming }),
              );
            }
            if (step === 'detach' || step === 'replace') {
              node.remove();
              current = undefined;
              attached = false;
              if (step === 'replace') node = make();
            }
            if (step === 'attach' || step === 'replace') {
              root.append(node);
              attached = true;
            }
            await settle();
            assert.deepEqual(failures.splice(0), expectedErrors);
            assert.deepEqual(
              [...active],
              pending.map((item) => item.rid),
            );
            assert.deepEqual(errors, []);
            for (const item of pending) assert.equal(item.req.signal.aborted, item !== current);
            assert.equal(instance.$.count, count);
            assert.equal(instance.$.result, result);
            if (attached) assert.equal(node.lastChild.textContent, String(count));
          }
        } finally {
          instance.destroy();
          root.remove();
          const late = pending.splice(0);
          for (const item of late) item.resolve(jsonResponse({ result: -1 }));
          await settle();
          assert.equal(active.size, 0);
          assert.deepEqual(failures, []);
          assert.ok(late.every((item) => item.req.signal.aborted));
          assert.equal(instance.$.result, result);
          assert.deepEqual(errors, []);
        }
      },
    ),
    process.env.SIGMX_SEQUENCES ?? 12,
  );
});

test('repeated mount and destroy leave no active document handlers or signal readers', async (t) => {
  const button = document.createElement('button');
  button.setAttribute('data-on:click__document', '$count++');
  button.setAttribute('data-text', '$count');

  const shared = createSigmx({ autoStart: false });
  t.after(() => shared.destroy());
  shared.$.count = 0;
  const cycles = Number(process.env.SIGMX_CYCLES ?? 100);
  for (let i = 1; i <= cycles; i++) {
    const instance = createSigmx({ autoStart: false, store: shared.store, plugins: all });
    const mounted = button.cloneNode(false);
    document.body.append(mounted);
    instance.apply(mounted);
    document.dispatchEvent(new MouseEvent('click'));
    assert.equal(shared.$.count, i);
    assert.equal(mounted.textContent, String(i));
    instance.destroy();
    mounted.remove();
    shared.$.count = -1;
    document.dispatchEvent(new MouseEvent('click'));
    assert.equal(shared.$.count, -1);
    assert.equal(mounted.textContent, String(i));
    shared.$.count = i;
    if (i % 100 === 0) await settle();
  }
});
