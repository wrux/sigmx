import assert from 'node:assert/strict';
import { test } from 'node:test';
import { all } from '../../dist/presets/all.js';
import { compact } from '../../dist/presets/compact.js';

test('compact standalone keeps request and state-patch plugins while all retains every plugin', () => {
  assert.equal(compact.length, 40);
  assert.equal(all.length, 50);
  const names = compact.map((plugin) => plugin.name);
  for (const name of ['get', 'post', 'put', 'patch', 'delete', 'patch-elements', 'patch-signals', 'query-string'])
    assert.ok(names.includes(name), `${name} is in the compact preset`);
  for (const name of [
    'animate',
    'clipboard',
    'fit',
    'intl',
    'peek',
    'setAll',
    'toggleAll',
    'confirm',
    'dispatch',
    'ws',
  ])
    assert.ok(!names.includes(name), `${name} is omitted from the compact preset`);
});
