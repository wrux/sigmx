import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, mockFetch, native, tick, until } from '../helpers.mjs';

const restoreUrl = (t) => {
  const before = location.href;
  t.after(() => history.replaceState(null, '', before));
};

// Records boost's decision as the event leaves its container, then stops happy-dom from navigating itself.
const decisions = (stage, type) => {
  let prevented;
  stage.addEventListener(type, (e) => {
    prevented = e.defaultPrevented;
    e.preventDefault();
  });
  return () => prevented;
};

test('boost turns same-origin link clicks into GET requests with a history entry', async (t) => {
  restoreUrl(t);
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { render, stage } = app(t);
  const el = await render(
    '<div data-boost><a id="in" href="/next?x=1">next</a><a id="ext" href="https://example.com/">ext</a><a id="hash" href="#top">top</a><a id="blank" href="/other" target="_blank">blank</a></div>',
  );
  const prevented = decisions(stage, 'click');
  const click = (id, init = {}) => {
    el.querySelector(`#${id}`).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
    return prevented();
  };
  assert.equal(click('in'), true);
  await until(() => calls.length === 1);
  assert.equal(new URL(calls[0].url).pathname, '/next');
  assert.equal(calls[0].method, 'GET');
  await until(() => location.pathname + location.search === '/next?x=1', 500); // pushed once the page arrived
  assert.equal(click('ext'), false, 'other origins are left to the browser');
  assert.equal(click('hash'), false, 'same-page anchors are left alone');
  assert.equal(click('blank'), false, 'targets are left alone');
  assert.equal(click('in', { metaKey: true }), false, 'modified clicks open normally');
  assert.equal(click('in', { button: 1 }), false, 'middle clicks open normally');
  el.querySelector('#in').setAttribute('download', '');
  assert.equal(click('in'), false, 'downloads stay native');
  await tick();
  assert.equal(calls.length, 1);
});

test('boost submits forms as requests and re-fetches on popstate', async (t) => {
  restoreUrl(t);
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { render, stage } = app(t);
  await render(
    '<div data-boost><form id="f" method="post" action="/save?draft=1"><input name="q" value="v"></form></div>',
  );
  const prevented = decisions(stage, 'submit');
  document.getElementById('f').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(prevented(), true);
  await until(() => calls.length === 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(new URL(calls[0].url).search, '?draft=1');
  assert.equal(await calls[0].text(), 'q=v');
  assert.equal(location.pathname + location.search, '/save?draft=1');
  history.replaceState(null, '', '#details');
  window.dispatchEvent(new PopStateEvent('popstate'));
  await tick();
  assert.equal(calls.length, 1, 'hash-only traversal leaves the page in place');
  history.replaceState(null, '', '/back'); // Back: the address changed, so the page is fetched again
  window.dispatchEvent(new PopStateEvent('popstate'));
  await until(() => calls.length === 2);
  assert.equal(calls[1].method, 'GET');
});

test('boost respects changing document defaults and leaves malformed actions alone', async (t) => {
  restoreUrl(t);
  const calls = mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { render, stage, errors } = app(t);
  const form = await render('<form data-boost method="post" action="save"></form>');
  const prevented = decisions(stage, 'submit');
  const submit = () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return prevented();
  };
  const base = document.createElement('base');
  base.href = 'http://localhost/catalog/';
  base.target = 'report';
  document.head.append(base);
  t.after(() => base.remove());
  assert.equal(submit(), false);
  base.removeAttribute('target');
  form.setAttribute('action', 'https://example.invalid/save');
  assert.equal(submit(), false);
  form.setAttribute('action', 'http://[');
  assert.equal(submit(), false);
  assert.equal(errors.length, 0, errors[0]?.message);
  form.setAttribute('action', 'save');
  form.setAttribute('method', 'dialog');
  assert.equal(submit(), false);
  form.setAttribute('method', 'post');
  assert.equal(submit(), true);
  await until(() => location.pathname === '/catalog/save');
  assert.equal(calls.length, 1);
});

test('boost follows GET form query strings and honors the submitter target', async (t) => {
  restoreUrl(t);
  history.replaceState(null, '', '/search?q=old');
  const calls = mockFetch(t, (req) => {
    const response = new native.Response(null, { status: 204 });
    Object.defineProperty(response, 'url', { value: req.url });
    return response;
  });
  const { render, stage } = app(t);
  const form = await render(
    '<form data-boost><input name="q" value="ไทย"><button formtarget="_blank">Go</button></form>',
  );
  const prevented = decisions(stage, 'submit');
  const submit = () =>
    form.dispatchEvent(
      new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: form.lastElementChild }),
    );
  submit();
  assert.equal(prevented(), false);
  form.lastElementChild.removeAttribute('formtarget');
  submit();
  assert.equal(prevented(), true);
  await until(() => new URL(location.href).searchParams.get('q') === 'ไทย');
  assert.equal(location.pathname, '/search');
  assert.deepEqual([...new URL(location.href).searchParams], [['q', 'ไทย']]);
  assert.equal(calls.length, 1);
});

test('boost resolves Unicode fragments as literal IDs and tolerates malformed escapes', async (t) => {
  restoreUrl(t);
  mockFetch(t, () => new native.Response(null, { status: 204 }));
  const { render, stage } = app(t);
  const root = await render(
    '<main data-boost><a href="/one#章:1">Go</a><a href="/two#%ff">Next</a><div id="章:1"></div></main>',
  );
  decisions(stage, 'click');
  let calls = 0;
  root.lastElementChild.scrollIntoView = () => calls++;
  for (const a of root.querySelectorAll('a')) {
    a.click();
    await until(() => location.pathname === a.pathname);
  }
  assert.equal(calls, 1);
});

test('only the newest boosted navigation can update the page and history', async (t) => {
  restoreUrl(t);
  const pending = [];
  const requests = mockFetch(t, () => new Promise((resolve) => pending.push(resolve)));
  const { render, stage, $, errors } = app(t);
  const root = await render('<div data-boost><a href="/slow">Slow</a><a href="/fast">Fast</a></div>');
  decisions(stage, 'click');
  const push = t.mock.method(history, 'pushState');
  root.firstChild.click();
  root.lastChild.click();
  const page = (id) => new native.Response(JSON.stringify({ id }), { headers: { 'content-type': 'application/json' } });
  pending[1](page(2));
  await tick();
  pending[0](page(1));
  await tick();
  assert.deepEqual([$.id, location.pathname, push.mock.callCount()], [2, '/fast', 1]);
  assert.ok(requests[0].signal.aborted);
  assert.equal(errors.length, 0, errors[0]?.message);
});

test('failed requests and invalid boosted forms do not commit history', async (t) => {
  restoreUrl(t);
  const calls = mockFetch(t, (_, n) => new native.Response('failed', { status: n === 1 ? 400 : 503 }));
  const { render, stage } = app(t);
  const root = await render(
    '<div data-boost><form action="/invalid"><input required></form><a href="/offline">Go</a></div>',
  );
  decisions(stage, 'click');
  decisions(stage, 'submit');
  const push = t.mock.method(history, 'pushState');
  root.firstChild.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
  await tick();
  assert.equal(calls.length, 0);
  for (let n = 1; n <= 2; n++) {
    root.lastChild.click();
    await tick();
    assert.equal(calls.length, n);
  }
  assert.equal(push.mock.callCount(), 0);
});
