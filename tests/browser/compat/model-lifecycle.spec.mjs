import { expect, test } from './bundled.mjs';

const bind = (html) => html.replace(/<(input|textarea|select)\b/g, '<$1 data-bind="draft.field"');
const read = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.app.$.draft.field)));
const view = (page) =>
  page.locator('[data-bind]').evaluateAll((fields) => {
    const [el] = fields;
    if (el.type === 'radio') return fields.find((f) => f.checked)?.value;
    if (el.type === 'checkbox') return el.value === 'on' ? el.checked : el.checked ? el.value : '';
    if (el.type === 'select-multiple') return Array.from(el.selectedOptions, (o) => o.value);
    return el.value;
  });
const displayed = (v) => (typeof v === 'number' ? String(v) : v);
// Observe a missing value, then mount a fresh field with an explicit model.
// Reset the parent and replace its editor before attempting a stale edit.
const lifecycle =
  (html, value, next) =>
  async ({ mount, page }) => {
    await mount(`<main data-on:change="$changes++" data-on:input="$changes++">${bind(html)}</main>`, {
      draft: { other: 1 },
      changes: 0,
    });
    expect(await read(page)).toEqual(value);
    expect(await page.evaluate(() => window.app.$.draft.other)).toBe(1);
    await page.evaluate((field) => {
      const main = document.querySelector('main');
      const fresh = main.innerHTML;
      main.replaceChildren();
      window.app.$.draft = { field };
      main.innerHTML = fresh;
    }, next);
    expect(await view(page)).toEqual(displayed(next));
    await page.evaluate((field) => {
      window.app.$.draft = { field };
    }, value);
    expect(await view(page)).toEqual(displayed(value));
    expect(await page.evaluate(() => window.app.$.changes)).toBe(0);
    await page.evaluate((next) => {
      const main = document.querySelector('main');
      window.old = main;
      main.replaceWith(main.cloneNode(true));
      window.app.$.draft.field = next;
    }, next);
    expect(await view(page)).toEqual(displayed(next));
    await page.evaluate((value) => {
      for (const el of window.old.querySelectorAll('[data-bind]')) {
        if (el.type === 'checkbox') el.checked = !!value;
        else if (el.type === 'radio') el.checked = el.value === value;
        else if (el.type === 'select-multiple') {
          for (const o of el.options) o.selected = value.includes(o.value);
        } else el.value = value;
        el.dispatchEvent(new Event(el.localName === 'select' ? 'change' : 'input'));
      }
    }, value);
    expect(await read(page)).toEqual(next);
  };
const scenarios = {
  text: ['<input value=007>', '007', '009'],
  password: ['<input type=password value="a b">', 'a b', ' b '],
  search: ['<input type=search value=find>', 'find', ''],
  url: ['<input type=url value=" https://a.test ">', 'https://a.test', 'https://b.test/'],
  tel: ['<input type=tel value="+44 123">', '+44 123', '+33 4'],
  email: ['<input type=email multiple value="a@b.co, b@c.co">', 'a@b.co,b@c.co', 'x@y.co'],
  numeric: ['<input type=number step=any value=-0.25>', -0.25, 1.5],
  zero: ['<input type=number value=0>', 0, -1],
  empty: ['<input type=number value=7>', 7, ''],
  range: ['<input type=range min=-10 max=10 step=2 value=-2>', -2, 0],
  color: ['<input type=color value="#FFAA00">', '#ffaa00', '#111111'],
  date: ['<input type=date value=2024-02-29>', '2024-02-29', '2025-01-01'],
  time: ['<input type=time step=1 value=09:45:11>', '09:45:11', '23:00:01'],
  local: ['<input type=datetime-local value=2026-01-01T12:01>', '2026-01-01T12:01', '2026-02-01T00:00'],
  textarea: ['<textarea>one\ntwo</textarea>', 'one\ntwo', 'three\nfour'],
  escaped: ['<textarea>&lt;b&gt;</textarea>', '<b>', '<i>'],
  hidden: ['<input type=hidden value=old>', 'old', 'next'],
  checkbox: ['<input type=checkbox checked>', true, false],
  unchecked: ['<input type=checkbox>', false, true],
  token: ['<input type=checkbox value=yes checked>', 'yes', ''],
  radio: ['<input type=radio value=a checked><input type=radio value=b>', 'a', 'b'],
  named: ['<input type=radio name=pick value=1><input type=radio name=pick value=0 checked>', '0', '1'],
  first: ['<select><option>a</option><option>b</option></select>', 'a', 'b'],
  chosen: ['<select><option>a</option><option selected>b</option></select>', 'b', 'a'],
  option: ['<select><option> A   B </option><option>C</option></select>', 'A B', 'C'],
  group: [
    '<select><optgroup label=A><option value=1>One</option><option value=2>Two</option></optgroup></select>',
    '1',
    '2',
  ],
  multi: [
    '<select multiple><option selected>a</option><option>b</option><option selected>c</option></select>',
    ['a', 'c'],
    ['b'],
  ],
  unselect: ['<select multiple><option selected>a</option><option>b</option></select>', ['a'], []],
  noSelection: ['<select multiple><option>a</option><option>b</option></select>', [], ['a', 'b']],
  disabled: ['<select><option disabled selected>x</option><option>y</option></select>', 'x', 'y'],
};

test('model lifecycle for leading zeroes', lifecycle(...scenarios.text));
test('model lifecycle for password whitespace', lifecycle(...scenarios.password));
test('model lifecycle for search clear', lifecycle(...scenarios.search));
test('model lifecycle for URL trimming', lifecycle(...scenarios.url));
test('model lifecycle for international telephone', lifecycle(...scenarios.tel));
test('model lifecycle for multiple addresses', lifecycle(...scenarios.email));
test('model lifecycle for negative decimal', lifecycle(...scenarios.numeric));
test('model lifecycle for numeric zero', lifecycle(...scenarios.zero));
test('model lifecycle for clearing a number', lifecycle(...scenarios.empty));
test('model lifecycle for stepped range', lifecycle(...scenarios.range));
test('model lifecycle for color normalization', lifecycle(...scenarios.color));
test('model lifecycle for leap day', lifecycle(...scenarios.date));
test('model lifecycle for time with seconds', lifecycle(...scenarios.time));
test('model lifecycle for local date and time', lifecycle(...scenarios.local));
test('model lifecycle for multiline draft', lifecycle(...scenarios.textarea));
test('model lifecycle for decoded entities', lifecycle(...scenarios.escaped));
test('model lifecycle for hidden value', lifecycle(...scenarios.hidden));
test('model lifecycle for checked default', lifecycle(...scenarios.checkbox));
test('model lifecycle for unchecked default', lifecycle(...scenarios.unchecked));
test('model lifecycle for custom checkbox value', lifecycle(...scenarios.token));
test('model lifecycle for implicit radio name', lifecycle(...scenarios.radio));
test('model lifecycle for explicit radio name', lifecycle(...scenarios.named));
test('model lifecycle for first option fallback', lifecycle(...scenarios.first));
test('model lifecycle for explicit selection', lifecycle(...scenarios.chosen));
test('model lifecycle for option text fallback', lifecycle(...scenarios.option));
test('model lifecycle for grouped options', lifecycle(...scenarios.group));
test('model lifecycle for noncontiguous selection', lifecycle(...scenarios.multi));
test('model lifecycle for clearing multiple choices', lifecycle(...scenarios.unselect));
test('model lifecycle for empty multiple select', lifecycle(...scenarios.noSelection));
test('model lifecycle for disabled selected option', lifecycle(...scenarios.disabled));
