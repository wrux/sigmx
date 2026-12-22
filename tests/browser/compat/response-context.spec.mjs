import { expect, test } from './bundled.mjs';

// Parse fragments through the real HTML response path, including constrained table and form contexts.
const patch =
  (mode) =>
  (ancestors, tag, child) =>
  async ({ page, mount }) => {
    const inside = ['inner', 'append', 'prepend'].includes(mode);
    const element = inside ? child : tag;
    const previous = `<${child} id="old" data-on:probe="$old++"></${child}>`;
    const target = `<${tag} id="target">${previous}</${tag}>`;
    const tree = ancestors.split(' ').reduceRight((inner, name) => `<${name}>${inner}</${name}>`, target);
    await mount(`<button id="load" data-on:click="@get('/fragment')"></button>${tree}`, { old: 0, log: '' });
    const state = await page.evaluate(
      async ({ element, mode }) => {
        const old = document.getElementById('old');
        const target = document.getElementById('target');
        const parent = target.parentElement;
        const content = ['one', 'two']
          .map((id) => `<${element} id="${id}" data-on:probe="$log+='${id}'"></${element}>`)
          .join('');
        window.fetch = async () =>
          new Response(content, {
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Sigmx-Selector': '#target',
              'Sigmx-Mode': mode,
            },
          });
        await new Promise((resolve) => {
          document.addEventListener('sigmx-fetch', function done({ detail }) {
            if (detail.type === 'finished') {
              document.removeEventListener('sigmx-fetch', done);
              resolve();
            }
          });
          document.getElementById('load').click();
        });
        const probe = () => {
          for (const el of [old, document.getElementById('one'), document.getElementById('two')])
            el.dispatchEvent(new Event('probe'));
          return [window.app.$.old, window.app.$.log];
        };
        const mounted = probe();
        window.app.apply();
        const ids = (el) => Array.from(el.children, (node) => node.id);
        return [ids(parent), ids(target), old.isConnected, target.isConnected, mounted, probe()];
      },
      { element, mode },
    );
    const added = ['one', 'two'];
    const expected = {
      before: [[...added, 'target'], ['old']],
      after: [['target', ...added], ['old']],
      replace: [added, ['old']],
      inner: [['target'], added],
      prepend: [['target'], [...added, 'old']],
      append: [['target'], ['old', ...added]],
    };
    const kept = mode !== 'inner' && mode !== 'replace';
    expect(state).toEqual([
      ...expected[mode],
      kept,
      mode !== 'replace',
      [Number(kept), 'onetwo'],
      [2 * Number(kept), 'onetwoonetwo'],
    ]);
  };
const before = patch('before');
const after = patch('after');
const replace = patch('replace');
const inner = patch('inner');
const prepend = patch('prepend');
const append = patch('append');
const scenarios = {
  row: ['table tbody', 'tr', 'td'],
  cell: ['table tbody tr', 'td', 'span'],
  heading: ['table thead tr', 'th', 'abbr'],
  body: ['table', 'tbody', 'tr'],
  group: ['select', 'optgroup', 'option'],
  list: ['ol', 'li', 'span'],
  nested: ['ul li ul', 'li', 'b'],
  description: ['dl', 'dd', 'i'],
  term: ['dl', 'dt', 'em'],
  nav: ['nav', 'a', 'span'],
  article: ['main', 'article', 'p'],
  figure: ['section', 'figure', 'figcaption'],
  aside: ['div', 'aside', 'section'],
  summary: ['details', 'summary', 'span'],
  quote: ['article', 'blockquote', 'p'],
  inline: ['p', 'strong', 'em'],
  code: ['div', 'pre', 'code'],
  custom: ['section', 'user-card', 'user-name'],
  form: ['main', 'form', 'label'],
  fieldset: ['form', 'fieldset', 'label'],
  label: ['form', 'label', 'span'],
  button: ['form', 'button', 'span'],
  dialog: ['main', 'dialog', 'article'],
  output: ['form', 'output', 'span'],
};

test('insert siblings before table row', before(...scenarios.row));
test('insert siblings before table cell', before(...scenarios.cell));
test('insert siblings before option group', before(...scenarios.group));
test('insert siblings before ordered list item', before(...scenarios.list));
test('insert siblings before custom element', before(...scenarios.custom));
test('insert siblings before form', before(...scenarios.form));

test('insert siblings after table row', after(...scenarios.row));
test('insert siblings after column header', after(...scenarios.heading));
test('insert siblings after option group', after(...scenarios.group));
test('insert siblings after nested item', after(...scenarios.nested));
test('insert siblings after navigation link', after(...scenarios.nav));
test('insert siblings after button', after(...scenarios.button));

test('replace and release table row', replace(...scenarios.row));
test('replace and release table body', replace(...scenarios.body));
test('replace and release option group', replace(...scenarios.group));
test('replace and release article in a feed', replace(...scenarios.article));
test('replace and release form', replace(...scenarios.form));
test('replace and release dialog', replace(...scenarios.dialog));
test('replace and release calculated output', replace(...scenarios.output));

test('replace children of table row', inner(...scenarios.row));
test('replace children of table body', inner(...scenarios.body));
test('replace children of option group', inner(...scenarios.group));
test('replace children of definition description', inner(...scenarios.description));
test('replace children of disclosure label', inner(...scenarios.summary));
test('replace children of code block', inner(...scenarios.code));
test('replace children of custom element', inner(...scenarios.custom));
test('replace children of form', inner(...scenarios.form));
test('replace children of form group', inner(...scenarios.fieldset));

test('prepend to table row', prepend(...scenarios.row));
test('prepend to table cell', prepend(...scenarios.cell));
test('prepend to option group', prepend(...scenarios.group));
test('prepend to definition term', prepend(...scenarios.term));
test('prepend to figure', prepend(...scenarios.figure));
test('prepend to sidebar', prepend(...scenarios.aside));
test('prepend to label', prepend(...scenarios.label));

test('append to table row', append(...scenarios.row));
test('append to table body', append(...scenarios.body));
test('append to option group', append(...scenarios.group));
test('append to block quotation', append(...scenarios.quote));
test('append to inline emphasis', append(...scenarios.inline));
test('append to form', append(...scenarios.form));
test('append to button', append(...scenarios.button));
