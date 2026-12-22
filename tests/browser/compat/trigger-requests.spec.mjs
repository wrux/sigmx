import { expect, test } from './bundled.mjs';

// Hold the response until the triggering event has unwound. A retry must use the original payload.
const request =
  (verb) =>
  (html, type, expression, value) =>
  async ({ page, mount }) => {
    await mount(
      `<main data-on:${type}__prevent="@${verb}('/action?keep=1',{payload:{item:${expression}},retry:{interval:0,attempts:1,onStatusError:true}})">${html}</main><output data-text="$result"></output>`,
      { result: 'before' },
    );
    const actual = await page.evaluate(
      async ({ type, verb }) => {
        const calls = [];
        const lifecycle = [];
        const complete = new Promise((resolve) => {
          document.addEventListener('sigmx-fetch', ({ detail }) => {
            lifecycle.push(detail.type);
            if (detail.type === 'finished') resolve();
          });
        });
        let release;
        const pending = new Promise((resolve) => {
          release = resolve;
        });
        window.fetch = async (url, { method, body, signal }) => {
          const params = new URL(url).searchParams;
          calls.push([method, params.get('keep'), JSON.parse(body ?? params.get('sigmx'))]);
          if (calls.length === 1) await pending;
          if (verb === 'put' && calls.length === 1) return new Response(null, { status: 503 });
          if (verb === 'patch') window.cancelled = signal.aborted;
          if (verb === 'post')
            return new Response('<output id="done">after</output>', {
              headers: {
                'Content-Type': 'text/html',
                'Sigmx-Selector': 'output',
                'Sigmx-Mode': 'replace',
              },
            });
          if (verb === 'delete')
            return new Response('event: sigmx-patch-signals\ndata: signals {"result":"after"}\n\n', {
              headers: { 'Content-Type': 'text/event-stream' },
            });
          return new Response('{"result":"after"}', { headers: { 'Content-Type': 'application/json' } });
        };
        const main = document.querySelector('main');
        const target = main.querySelector('span,circle,i') ?? main.firstElementChild;
        const init = { bubbles: true, cancelable: true };
        const event =
          type === 'keydown'
            ? new KeyboardEvent(type, { ...init, key: 'Enter' })
            : ['click', 'dblclick', 'mouseup'].includes(type)
              ? new MouseEvent(type, { ...init, button: 2, detail: 2 })
              : new CustomEvent(type, { ...init, detail: { id: 7, city: 'เชียงใหม่', tags: ['a', 'b'] } });
        const prevented = !target.dispatchEvent(event);
        if (verb === 'patch') main.remove();
        if (verb === 'put') target.remove();
        await Promise.resolve();
        release();
        await complete;
        return {
          calls,
          lifecycle,
          prevented,
          cancelled: !!window.cancelled,
          text: document.querySelector('output').textContent,
        };
      },
      { type, verb },
    );
    const call = [verb.toUpperCase(), '1', { item: value }];
    expect(actual).toEqual({
      calls: verb === 'put' ? [call, call] : [call],
      lifecycle: verb === 'put' ? ['started', 'error', 'finished'] : ['started', 'finished'],
      prevented: true,
      cancelled: verb === 'patch',
      text: verb === 'patch' ? 'before' : 'after',
    });
  };
const query = request('get');
const fragment = request('post');
const retry = request('put');
const cancel = request('patch');
const stream = request('delete');
const scenarios = {
  nested: ['<button><span id="item">go</span></button>', 'click', 'evt.target.id', 'item'],
  field: ['<input value="one + two">', 'input', 'evt.target.value', 'one + two'],
  toggle: ['<input type=checkbox checked>', 'change', 'evt.target.checked', true],
  radio: ['<input type=radio checked value="two">', 'change', 'evt.target.value', 'two'],
  choice: ['<select><option>x</option><option selected>y</option></select>', 'change', 'evt.target.selectedIndex', 1],
  multi: [
    '<select multiple><option selected>x</option><option selected>y</option></select>',
    'change',
    'Array.from(evt.target.selectedOptions,o=>o.value)',
    ['x', 'y'],
  ],
  empty: ['<input type=search>', 'search', 'evt.target.value', ''],
  value: ['<input type=range value=0>', 'input', 'evt.target.valueAsNumber', 0],
  text: ['<textarea>a\nb</textarea>', 'change', 'evt.target.value', 'a\nb'],
  editor: ['<div contenteditable>東京</div>', 'input', 'evt.target.textContent', '東京'],
  blur: ['<input value="draft">', 'focusout', 'evt.target.value', 'draft'],
  focus: ['<input name=price>', 'focusin', 'evt.target.name', 'price'],
  form: ['<form id="profile"></form>', 'reset', 'evt.target.id', 'profile'],
  open: ['<details></details>', 'toggle', 'evt.target.open', false],
  modal: ['<dialog></dialog>', 'close', 'evt.target.returnValue', ''],
  key: ['<button></button>', 'keydown', 'evt.key', 'Enter'],
  pointer: ['<button></button>', 'mouseup', 'evt.button', 2],
  double: ['<button></button>', 'dblclick', 'evt.detail', 2],
  dataset: ['<article data-code="a+b"></article>', 'row-edit', 'evt.target.dataset.code', 'a+b'],
  svg: ['<svg><circle r="4"/></svg>', 'click', "evt.target.getAttribute('r')", '4'],
  ready: ['<section></section>', 'ready', 'evt.detail.id', 7],
  composed: ['<city-picker></city-picker>', 'city-selected', 'evt.detail.city', 'เชียงใหม่'],
  period: ['<section></section>', 'record.save', 'evt.detail.tags', ['a', 'b']],
  owner: ['<div><i></i></div>', 'activate', 'evt.currentTarget.localName', 'main'],
  link: ['<a href="/path?q=1">go</a>', 'click', 'evt.target.search', '?q=1'],
};

test('GET query from nested button content', query(...scenarios.nested));
test('GET query from search field edit', query(...scenarios.field));
test('GET query from checked checkbox', query(...scenarios.toggle));
test('GET query from selected option', query(...scenarios.choice));
test('GET query from multiple selection', query(...scenarios.multi));
test('GET query from cleared search', query(...scenarios.empty));
test('GET query from numeric range', query(...scenarios.value));
test('GET query from multiline edit', query(...scenarios.text));
test('GET query from row data attribute', query(...scenarios.dataset));
test('GET query from component selection', query(...scenarios.composed));
test('GET query from link with query parameters', query(...scenarios.link));

test('POST HTML replacement from radio choice', fragment(...scenarios.radio));
test('POST HTML replacement from editable region', fragment(...scenarios.editor));
test('POST HTML replacement from focus entering a field', fragment(...scenarios.focus));
test('POST HTML replacement from keyboard activation', fragment(...scenarios.key));
test('POST HTML replacement from SVG descendant', fragment(...scenarios.svg));
test('POST HTML replacement from dotted event name', fragment(...scenarios.period));
test('POST HTML replacement from delegated current target', fragment(...scenarios.owner));

test('PUT retry after removing the source of nested button content', retry(...scenarios.nested));
test('PUT retry after removing the source of search field edit', retry(...scenarios.field));
test('PUT retry after removing the source of multiple selection', retry(...scenarios.multi));
test('PUT retry after removing the source of focus leaving a field', retry(...scenarios.blur));
test('PUT retry after removing the source of keyboard activation', retry(...scenarios.key));
test('PUT retry after removing the source of custom ready event', retry(...scenarios.ready));
test('PUT retry after removing the source of delegated current target', retry(...scenarios.owner));

test('cancel late PATCH after unmount during search field edit', cancel(...scenarios.field));
test('cancel late PATCH after unmount during checked checkbox', cancel(...scenarios.toggle));
test('cancel late PATCH after unmount during form reset notification', cancel(...scenarios.form));
test('cancel late PATCH after unmount during pointer release', cancel(...scenarios.pointer));
test('cancel late PATCH after unmount during component selection', cancel(...scenarios.composed));
test('cancel late PATCH after unmount during dotted event name', cancel(...scenarios.period));
test('cancel late PATCH after unmount during link with query parameters', cancel(...scenarios.link));

test('DELETE stream from nested button content', stream(...scenarios.nested));
test('DELETE stream from disclosure toggle', stream(...scenarios.open));
test('DELETE stream from dialog close', stream(...scenarios.modal));
test('DELETE stream from double click', stream(...scenarios.double));
test('DELETE stream from custom ready event', stream(...scenarios.ready));
test('DELETE stream from component selection', stream(...scenarios.composed));
