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
test('GET query from radio choice', query(...scenarios.radio));
test('GET query from selected option', query(...scenarios.choice));
test('GET query from multiple selection', query(...scenarios.multi));
test('GET query from cleared search', query(...scenarios.empty));
test('GET query from numeric range', query(...scenarios.value));
test('GET query from multiline edit', query(...scenarios.text));
test('GET query from editable region', query(...scenarios.editor));
test('GET query from focus leaving a field', query(...scenarios.blur));
test('GET query from focus entering a field', query(...scenarios.focus));
test('GET query from form reset notification', query(...scenarios.form));
test('GET query from disclosure toggle', query(...scenarios.open));
test('GET query from dialog close', query(...scenarios.modal));
test('GET query from keyboard activation', query(...scenarios.key));
test('GET query from pointer release', query(...scenarios.pointer));
test('GET query from double click', query(...scenarios.double));
test('GET query from row data attribute', query(...scenarios.dataset));
test('GET query from SVG descendant', query(...scenarios.svg));
test('GET query from custom ready event', query(...scenarios.ready));
test('GET query from component selection', query(...scenarios.composed));
test('GET query from dotted event name', query(...scenarios.period));
test('GET query from delegated current target', query(...scenarios.owner));
test('GET query from link with query parameters', query(...scenarios.link));

test('POST HTML replacement from nested button content', fragment(...scenarios.nested));
test('POST HTML replacement from search field edit', fragment(...scenarios.field));
test('POST HTML replacement from checked checkbox', fragment(...scenarios.toggle));
test('POST HTML replacement from radio choice', fragment(...scenarios.radio));
test('POST HTML replacement from selected option', fragment(...scenarios.choice));
test('POST HTML replacement from multiple selection', fragment(...scenarios.multi));
test('POST HTML replacement from cleared search', fragment(...scenarios.empty));
test('POST HTML replacement from numeric range', fragment(...scenarios.value));
test('POST HTML replacement from multiline edit', fragment(...scenarios.text));
test('POST HTML replacement from editable region', fragment(...scenarios.editor));
test('POST HTML replacement from focus leaving a field', fragment(...scenarios.blur));
test('POST HTML replacement from focus entering a field', fragment(...scenarios.focus));
test('POST HTML replacement from form reset notification', fragment(...scenarios.form));
test('POST HTML replacement from disclosure toggle', fragment(...scenarios.open));
test('POST HTML replacement from dialog close', fragment(...scenarios.modal));
test('POST HTML replacement from keyboard activation', fragment(...scenarios.key));
test('POST HTML replacement from pointer release', fragment(...scenarios.pointer));
test('POST HTML replacement from double click', fragment(...scenarios.double));
test('POST HTML replacement from row data attribute', fragment(...scenarios.dataset));
test('POST HTML replacement from SVG descendant', fragment(...scenarios.svg));
test('POST HTML replacement from custom ready event', fragment(...scenarios.ready));
test('POST HTML replacement from component selection', fragment(...scenarios.composed));
test('POST HTML replacement from dotted event name', fragment(...scenarios.period));
test('POST HTML replacement from delegated current target', fragment(...scenarios.owner));
test('POST HTML replacement from link with query parameters', fragment(...scenarios.link));

test('PUT retry after removing the source of nested button content', retry(...scenarios.nested));
test('PUT retry after removing the source of search field edit', retry(...scenarios.field));
test('PUT retry after removing the source of checked checkbox', retry(...scenarios.toggle));
test('PUT retry after removing the source of radio choice', retry(...scenarios.radio));
test('PUT retry after removing the source of selected option', retry(...scenarios.choice));
test('PUT retry after removing the source of multiple selection', retry(...scenarios.multi));
test('PUT retry after removing the source of cleared search', retry(...scenarios.empty));
test('PUT retry after removing the source of numeric range', retry(...scenarios.value));
test('PUT retry after removing the source of multiline edit', retry(...scenarios.text));
test('PUT retry after removing the source of editable region', retry(...scenarios.editor));
test('PUT retry after removing the source of focus leaving a field', retry(...scenarios.blur));
test('PUT retry after removing the source of focus entering a field', retry(...scenarios.focus));
test('PUT retry after removing the source of form reset notification', retry(...scenarios.form));
test('PUT retry after removing the source of disclosure toggle', retry(...scenarios.open));
test('PUT retry after removing the source of dialog close', retry(...scenarios.modal));
test('PUT retry after removing the source of keyboard activation', retry(...scenarios.key));
test('PUT retry after removing the source of pointer release', retry(...scenarios.pointer));
test('PUT retry after removing the source of double click', retry(...scenarios.double));
test('PUT retry after removing the source of row data attribute', retry(...scenarios.dataset));
test('PUT retry after removing the source of SVG descendant', retry(...scenarios.svg));
test('PUT retry after removing the source of custom ready event', retry(...scenarios.ready));
test('PUT retry after removing the source of component selection', retry(...scenarios.composed));
test('PUT retry after removing the source of dotted event name', retry(...scenarios.period));
test('PUT retry after removing the source of delegated current target', retry(...scenarios.owner));
test('PUT retry after removing the source of link with query parameters', retry(...scenarios.link));

test('cancel late PATCH after unmount during nested button content', cancel(...scenarios.nested));
test('cancel late PATCH after unmount during search field edit', cancel(...scenarios.field));
test('cancel late PATCH after unmount during checked checkbox', cancel(...scenarios.toggle));
test('cancel late PATCH after unmount during radio choice', cancel(...scenarios.radio));
test('cancel late PATCH after unmount during selected option', cancel(...scenarios.choice));
test('cancel late PATCH after unmount during multiple selection', cancel(...scenarios.multi));
test('cancel late PATCH after unmount during cleared search', cancel(...scenarios.empty));
test('cancel late PATCH after unmount during numeric range', cancel(...scenarios.value));
test('cancel late PATCH after unmount during multiline edit', cancel(...scenarios.text));
test('cancel late PATCH after unmount during editable region', cancel(...scenarios.editor));
test('cancel late PATCH after unmount during focus leaving a field', cancel(...scenarios.blur));
test('cancel late PATCH after unmount during focus entering a field', cancel(...scenarios.focus));
test('cancel late PATCH after unmount during form reset notification', cancel(...scenarios.form));
test('cancel late PATCH after unmount during disclosure toggle', cancel(...scenarios.open));
test('cancel late PATCH after unmount during dialog close', cancel(...scenarios.modal));
test('cancel late PATCH after unmount during keyboard activation', cancel(...scenarios.key));
test('cancel late PATCH after unmount during pointer release', cancel(...scenarios.pointer));
test('cancel late PATCH after unmount during double click', cancel(...scenarios.double));
test('cancel late PATCH after unmount during row data attribute', cancel(...scenarios.dataset));
test('cancel late PATCH after unmount during SVG descendant', cancel(...scenarios.svg));
test('cancel late PATCH after unmount during custom ready event', cancel(...scenarios.ready));
test('cancel late PATCH after unmount during component selection', cancel(...scenarios.composed));
test('cancel late PATCH after unmount during dotted event name', cancel(...scenarios.period));
test('cancel late PATCH after unmount during delegated current target', cancel(...scenarios.owner));
test('cancel late PATCH after unmount during link with query parameters', cancel(...scenarios.link));

test('DELETE stream from nested button content', stream(...scenarios.nested));
test('DELETE stream from search field edit', stream(...scenarios.field));
test('DELETE stream from checked checkbox', stream(...scenarios.toggle));
test('DELETE stream from radio choice', stream(...scenarios.radio));
test('DELETE stream from selected option', stream(...scenarios.choice));
test('DELETE stream from multiple selection', stream(...scenarios.multi));
test('DELETE stream from cleared search', stream(...scenarios.empty));
test('DELETE stream from numeric range', stream(...scenarios.value));
test('DELETE stream from multiline edit', stream(...scenarios.text));
test('DELETE stream from editable region', stream(...scenarios.editor));
test('DELETE stream from focus leaving a field', stream(...scenarios.blur));
test('DELETE stream from focus entering a field', stream(...scenarios.focus));
test('DELETE stream from form reset notification', stream(...scenarios.form));
test('DELETE stream from disclosure toggle', stream(...scenarios.open));
test('DELETE stream from dialog close', stream(...scenarios.modal));
test('DELETE stream from keyboard activation', stream(...scenarios.key));
test('DELETE stream from pointer release', stream(...scenarios.pointer));
test('DELETE stream from double click', stream(...scenarios.double));
test('DELETE stream from row data attribute', stream(...scenarios.dataset));
test('DELETE stream from SVG descendant', stream(...scenarios.svg));
test('DELETE stream from custom ready event', stream(...scenarios.ready));
test('DELETE stream from component selection', stream(...scenarios.composed));
test('DELETE stream from dotted event name', stream(...scenarios.period));
test('DELETE stream from delegated current target', stream(...scenarios.owner));
test('DELETE stream from link with query parameters', stream(...scenarios.link));
