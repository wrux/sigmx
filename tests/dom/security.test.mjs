import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cspCompiler } from '../../dist/kernel/strict-csp.js';
import { app, jsonResponse, mockFetch, until } from './helpers.mjs';

test('CSP compilation requires a nonce and removes blocked scripts', (t) => {
  assert.throws(() => cspCompiler(''), /Error: 7$/);
  let appended;
  t.mock.method(document.head, 'append', (script) => {
    appended = script;
  });
  assert.throws(() => cspCompiler('test')([], 'return 1'), /Error: 8$/);
  assert.equal(appended.nonce, 'test');
  assert.match(appended.text, /return 1/);
  assert.equal(appended.isConnected, false);
});

test('the CSP compiler reuses one Trusted Types policy across instances', (t) => {
  const policies = [];
  window.trustedTypes = {
    createPolicy(name, policy) {
      policies.push(name);
      return policy;
    },
  };
  t.after(() => delete window.trustedTypes);
  t.mock.method(document.head, 'append', (script) => {
    assert.match(script.text, /function\(a\)\{return a\}/);
    script.f = (a) => a;
  });
  for (const nonce of ['one', 'two']) assert.equal(cspCompiler(nonce)(['a'], 'return a')(42), 42);
  assert.deepEqual(policies, ['sigmx']);
});

for (const method of ['get', 'post', 'patch', 'put', 'delete']) {
  test(`${method} omits private signal paths and accepts public response patches`, async (t) => {
    const { $, render, stage } = app(t);
    $._draft = 'private';
    $.profile = { name: 'Ada', _contact: { value: 'private' } };
    const requests = mockFetch(t, () => jsonResponse({ profile: { name: 'changed' } }));
    const button = await render(`<button data-on:click="@${method}('/profile')">Save</button>`);
    button.click();
    await until(() => requests.length === 1);
    const [request] = requests;
    assert.equal(request.headers.get('sigmx-request'), 'true');
    const payload = request.body ? await request.json() : JSON.parse(new URL(request.url).searchParams.get('sigmx'));
    assert.deepEqual(payload, { profile: { name: 'Ada' } });
    await until(() => $.profile.name === 'changed');
    assert.equal($.profile._contact.value, 'private');
    assert.equal(stage.textContent, 'Save');
  });
}
