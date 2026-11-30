import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createComponent, render, renderSlot } from 'astro/runtime/server/index.js';
import { componentPatch, componentResponse, createComponentRenderer, renderComponent } from '../dist/render.js';

// What the Astro compiler emits for:  <p id="card">{Astro.props.title} · {Astro.url.pathname}</p>
const Card = createComponent((result, props) => {
  const Astro = result.createAstro(props, {});
  return render`<p id="card">${props.title} · ${Astro.url.pathname}</p>`;
});

test('renderComponent renders a component to an HTML fragment with props and the request', async () => {
  const html = await renderComponent(Card, { props: { title: 'Hi' }, request: new Request('http://site/posts/a') });
  assert.equal(html, '<p id="card">Hi · /posts/a</p>');
  assert.doesNotMatch(html, /<!DOCTYPE|<html/i, 'a partial, not a page');
});

test('componentPatch makes a patch-elements event and keeps patch options out of the render', async () => {
  const byId = await componentPatch(Card, { props: { title: 'A' } });
  assert.deepEqual(byId.lines, ['elements <p id="card">A · /</p>']);
  const into = await componentPatch(Card, { props: { title: 'B' }, selector: '#list', mode: 'append', id: '7' });
  assert.deepEqual(into.lines, ['selector #list', 'mode append', 'elements <p id="card">B · /</p>']);
  assert.equal(into.id, '7');
});

test('componentResponse is an HTML response with the sigmx headers', async () => {
  const res = await componentResponse(Card, { props: { title: 'C' }, selector: '#x', mode: 'inner', status: 201 });
  assert.equal(res.status, 201);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('sigmx-selector'), '#x');
  assert.equal(res.headers.get('sigmx-mode'), 'inner');
  assert.equal(await res.text(), '<p id="card">C · /</p>');
});

test('slots, locals and params reach the component', async () => {
  const Slotted = createComponent((result, props, slots) => {
    const Astro = result.createAstro(props, slots);
    return render`<section id="s" data-user="${Astro.locals.user}" data-slug="${Astro.params.slug}">${renderSlot(result, slots.default)}</section>`;
  });
  const html = await renderComponent(Slotted, {
    slots: { default: '<em>inside</em>' },
    locals: { user: 'ada' },
    params: { slug: 'night-trains' },
  });
  assert.equal(html, '<section id="s" data-user="ada" data-slug="night-trains"><em>inside</em></section>');
});

test('props are escaped like any Astro expression', async () => {
  assert.equal(await renderComponent(Card, { props: { title: '<script>' } }), '<p id="card">&lt;script&gt; · /</p>');
});

test('a renderer made with createComponentRenderer has its own container', async () => {
  const r = createComponentRenderer();
  assert.equal(await r.render(Card, { props: { title: 'D' } }), '<p id="card">D · /</p>');
});
