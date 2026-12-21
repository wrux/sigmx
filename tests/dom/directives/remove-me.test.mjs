import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../helpers.mjs';

test('remove-me removes after its delay', (t) => {
  const { sigmx } = app(t);
  const root = document.createElement('div');
  root.innerHTML = '<p data-remove-me></p><p id="later" data-remove-me="20ms"></p>';
  t.mock.timers.enable({ apis: ['setTimeout'] });
  sigmx.apply(root, false);
  t.mock.timers.tick(1);
  assert.equal(root.children.length, 1);
  assert.equal(root.firstChild.id, 'later');
  t.mock.timers.tick(18);
  assert.equal(root.children.length, 1);
  t.mock.timers.tick(1);
  assert.equal(root.children.length, 0);
});
