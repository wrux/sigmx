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
const initial =
  (html, value) =>
  async ({ mount, page }) => {
    await mount(bind(html), { draft: { other: 1 } });
    expect(await read(page)).toEqual(value);
    expect(await page.evaluate(() => window.app.$.draft.other)).toBe(1);
  };
const restore =
  (html, value, next) =>
  async ({ mount, page }) => {
    await mount(`<main data-on:change="$changes++" data-on:input="$changes++">${bind(html)}</main>`, {
      draft: { field: next },
      changes: 0,
    });
    expect(await view(page)).toEqual(displayed(next));
    await page.evaluate((field) => {
      window.app.$.draft = { field };
    }, value);
    expect(await view(page)).toEqual(displayed(value));
    expect(await page.evaluate(() => window.app.$.changes)).toBe(0);
  };
const replace =
  (html, value, next) =>
  async ({ mount, page }) => {
    await mount(`<main>${bind(html)}</main>`, { draft: { field: value } });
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

test('seed a missing dotted path from leading zeroes', initial(...scenarios.text));
test('seed a missing dotted path from password whitespace', initial(...scenarios.password));
test('seed a missing dotted path from search clear', initial(...scenarios.search));
test('seed a missing dotted path from URL trimming', initial(...scenarios.url));
test('seed a missing dotted path from international telephone', initial(...scenarios.tel));
test('seed a missing dotted path from multiple addresses', initial(...scenarios.email));
test('seed a missing dotted path from negative decimal', initial(...scenarios.numeric));
test('seed a missing dotted path from numeric zero', initial(...scenarios.zero));
test('seed a missing dotted path from clearing a number', initial(...scenarios.empty));
test('seed a missing dotted path from stepped range', initial(...scenarios.range));
test('seed a missing dotted path from color normalization', initial(...scenarios.color));
test('seed a missing dotted path from leap day', initial(...scenarios.date));
test('seed a missing dotted path from time with seconds', initial(...scenarios.time));
test('seed a missing dotted path from local date and time', initial(...scenarios.local));
test('seed a missing dotted path from multiline draft', initial(...scenarios.textarea));
test('seed a missing dotted path from decoded entities', initial(...scenarios.escaped));
test('seed a missing dotted path from hidden value', initial(...scenarios.hidden));
test('seed a missing dotted path from checked default', initial(...scenarios.checkbox));
test('seed a missing dotted path from unchecked default', initial(...scenarios.unchecked));
test('seed a missing dotted path from custom checkbox value', initial(...scenarios.token));
test('seed a missing dotted path from implicit radio name', initial(...scenarios.radio));
test('seed a missing dotted path from explicit radio name', initial(...scenarios.named));
test('seed a missing dotted path from first option fallback', initial(...scenarios.first));
test('seed a missing dotted path from explicit selection', initial(...scenarios.chosen));
test('seed a missing dotted path from option text fallback', initial(...scenarios.option));
test('seed a missing dotted path from grouped options', initial(...scenarios.group));
test('seed a missing dotted path from noncontiguous selection', initial(...scenarios.multi));
test('seed a missing dotted path from clearing multiple choices', initial(...scenarios.unselect));
test('seed a missing dotted path from empty multiple select', initial(...scenarios.noSelection));
test('seed a missing dotted path from disabled selected option', initial(...scenarios.disabled));

test('restore from parent state without feedback for leading zeroes', restore(...scenarios.text));
test('restore from parent state without feedback for password whitespace', restore(...scenarios.password));
test('restore from parent state without feedback for search clear', restore(...scenarios.search));
test('restore from parent state without feedback for URL trimming', restore(...scenarios.url));
test('restore from parent state without feedback for international telephone', restore(...scenarios.tel));
test('restore from parent state without feedback for multiple addresses', restore(...scenarios.email));
test('restore from parent state without feedback for negative decimal', restore(...scenarios.numeric));
test('restore from parent state without feedback for numeric zero', restore(...scenarios.zero));
test('restore from parent state without feedback for clearing a number', restore(...scenarios.empty));
test('restore from parent state without feedback for stepped range', restore(...scenarios.range));
test('restore from parent state without feedback for color normalization', restore(...scenarios.color));
test('restore from parent state without feedback for leap day', restore(...scenarios.date));
test('restore from parent state without feedback for time with seconds', restore(...scenarios.time));
test('restore from parent state without feedback for local date and time', restore(...scenarios.local));
test('restore from parent state without feedback for multiline draft', restore(...scenarios.textarea));
test('restore from parent state without feedback for decoded entities', restore(...scenarios.escaped));
test('restore from parent state without feedback for hidden value', restore(...scenarios.hidden));
test('restore from parent state without feedback for checked default', restore(...scenarios.checkbox));
test('restore from parent state without feedback for unchecked default', restore(...scenarios.unchecked));
test('restore from parent state without feedback for custom checkbox value', restore(...scenarios.token));
test('restore from parent state without feedback for implicit radio name', restore(...scenarios.radio));
test('restore from parent state without feedback for explicit radio name', restore(...scenarios.named));
test('restore from parent state without feedback for first option fallback', restore(...scenarios.first));
test('restore from parent state without feedback for explicit selection', restore(...scenarios.chosen));
test('restore from parent state without feedback for option text fallback', restore(...scenarios.option));
test('restore from parent state without feedback for grouped options', restore(...scenarios.group));
test('restore from parent state without feedback for noncontiguous selection', restore(...scenarios.multi));
test('restore from parent state without feedback for clearing multiple choices', restore(...scenarios.unselect));
test('restore from parent state without feedback for empty multiple select', restore(...scenarios.noSelection));
test('restore from parent state without feedback for disabled selected option', restore(...scenarios.disabled));

test('ignore stale edits after replacing leading zeroes', replace(...scenarios.text));
test('ignore stale edits after replacing password whitespace', replace(...scenarios.password));
test('ignore stale edits after replacing search clear', replace(...scenarios.search));
test('ignore stale edits after replacing URL trimming', replace(...scenarios.url));
test('ignore stale edits after replacing international telephone', replace(...scenarios.tel));
test('ignore stale edits after replacing multiple addresses', replace(...scenarios.email));
test('ignore stale edits after replacing negative decimal', replace(...scenarios.numeric));
test('ignore stale edits after replacing numeric zero', replace(...scenarios.zero));
test('ignore stale edits after replacing clearing a number', replace(...scenarios.empty));
test('ignore stale edits after replacing stepped range', replace(...scenarios.range));
test('ignore stale edits after replacing color normalization', replace(...scenarios.color));
test('ignore stale edits after replacing leap day', replace(...scenarios.date));
test('ignore stale edits after replacing time with seconds', replace(...scenarios.time));
test('ignore stale edits after replacing local date and time', replace(...scenarios.local));
test('ignore stale edits after replacing multiline draft', replace(...scenarios.textarea));
test('ignore stale edits after replacing decoded entities', replace(...scenarios.escaped));
test('ignore stale edits after replacing hidden value', replace(...scenarios.hidden));
test('ignore stale edits after replacing checked default', replace(...scenarios.checkbox));
test('ignore stale edits after replacing unchecked default', replace(...scenarios.unchecked));
test('ignore stale edits after replacing custom checkbox value', replace(...scenarios.token));
test('ignore stale edits after replacing implicit radio name', replace(...scenarios.radio));
test('ignore stale edits after replacing explicit radio name', replace(...scenarios.named));
test('ignore stale edits after replacing first option fallback', replace(...scenarios.first));
test('ignore stale edits after replacing explicit selection', replace(...scenarios.chosen));
test('ignore stale edits after replacing option text fallback', replace(...scenarios.option));
test('ignore stale edits after replacing grouped options', replace(...scenarios.group));
test('ignore stale edits after replacing noncontiguous selection', replace(...scenarios.multi));
test('ignore stale edits after replacing clearing multiple choices', replace(...scenarios.unselect));
test('ignore stale edits after replacing empty multiple select', replace(...scenarios.noSelection));
test('ignore stale edits after replacing disabled selected option', replace(...scenarios.disabled));
