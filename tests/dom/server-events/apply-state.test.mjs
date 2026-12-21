import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

const handle = (sigmx, name, data) => sigmx.runtime.handle(`sigmx-${name}`, data);

test('patch-signals merges JSON, honouring onlyIfMissing; anything else is never run as code', (t) => {
  const { sigmx, $ } = app(t);
  $.a = 1;
  handle(sigmx, 'patch-signals', { signals: '{"a": 2, "b": {"c": 3}}' });
  assert.equal($.a, 2);
  assert.equal($.b.c, 3);
  globalThis.__ranFromPatch = 0;
  t.after(() => delete globalThis.__ranFromPatch);
  assert.throws(
    () => handle(sigmx, 'patch-signals', { signals: '{ a: (globalThis.__ranFromPatch = 5) }' }),
    SyntaxError,
  );
  assert.equal(globalThis.__ranFromPatch, 0);
  assert.equal($.a, 2);
  handle(sigmx, 'patch-signals', { signals: '{"a": 9, "e": 1}', onlyIfMissing: 'true' });
  assert.equal($.a, 2);
  assert.equal($.e, 1);
  handle(sigmx, 'patch-signals', { signals: '{"b": null}' });
  assert.equal($.b, undefined);
});

test('a legacy event prefix is accepted when configured', (t) => {
  const { sigmx, $ } = app(t, { eventPrefix: ['sigmx-', 'datastar-'] });
  assert.equal(sigmx.runtime.handle('datastar-patch-signals', { signals: '{"x": 1}' }), true);
  assert.equal($.x, 1);
  const strict = app(t);
  assert.equal(strict.sigmx.runtime.handle('datastar-patch-signals', { signals: '{"x": 1}' }), false);
});

test('dotted server updates preserve computed bindings and respect onlyIfMissing on parent paths', async (t) => {
  const { sigmx, $, render, errors } = app(t);
  $.name = 'Ada';
  const view = await render('<output data-computed:label="$name.toUpperCase()" data-text="$label"></output>');
  handle(sigmx, 'patch-signals', { signals: '{"label.nested":"ignored","name":"Grace"}' });
  assert.equal(view.textContent, 'GRACE');
  handle(sigmx, 'patch-signals', { signals: '{"name.text":"ignored","age":36}', onlyIfMissing: 'true' });
  assert.equal($.name, 'Grace');
  assert.equal($.age, 36);
  assert.deepEqual(errors, []);
});
