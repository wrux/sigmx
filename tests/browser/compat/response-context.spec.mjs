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
test('insert siblings before column header', before(...scenarios.heading));
test('insert siblings before table body', before(...scenarios.body));
test('insert siblings before option group', before(...scenarios.group));
test('insert siblings before ordered list item', before(...scenarios.list));
test('insert siblings before nested item', before(...scenarios.nested));
test('insert siblings before definition description', before(...scenarios.description));
test('insert siblings before definition term', before(...scenarios.term));
test('insert siblings before navigation link', before(...scenarios.nav));
test('insert siblings before article in a feed', before(...scenarios.article));
test('insert siblings before figure', before(...scenarios.figure));
test('insert siblings before sidebar', before(...scenarios.aside));
test('insert siblings before disclosure label', before(...scenarios.summary));
test('insert siblings before block quotation', before(...scenarios.quote));
test('insert siblings before inline emphasis', before(...scenarios.inline));
test('insert siblings before code block', before(...scenarios.code));
test('insert siblings before custom element', before(...scenarios.custom));
test('insert siblings before form', before(...scenarios.form));
test('insert siblings before form group', before(...scenarios.fieldset));
test('insert siblings before label', before(...scenarios.label));
test('insert siblings before button', before(...scenarios.button));
test('insert siblings before dialog', before(...scenarios.dialog));
test('insert siblings before calculated output', before(...scenarios.output));

test('insert siblings after table row', after(...scenarios.row));
test('insert siblings after table cell', after(...scenarios.cell));
test('insert siblings after column header', after(...scenarios.heading));
test('insert siblings after table body', after(...scenarios.body));
test('insert siblings after option group', after(...scenarios.group));
test('insert siblings after ordered list item', after(...scenarios.list));
test('insert siblings after nested item', after(...scenarios.nested));
test('insert siblings after definition description', after(...scenarios.description));
test('insert siblings after definition term', after(...scenarios.term));
test('insert siblings after navigation link', after(...scenarios.nav));
test('insert siblings after article in a feed', after(...scenarios.article));
test('insert siblings after figure', after(...scenarios.figure));
test('insert siblings after sidebar', after(...scenarios.aside));
test('insert siblings after disclosure label', after(...scenarios.summary));
test('insert siblings after block quotation', after(...scenarios.quote));
test('insert siblings after inline emphasis', after(...scenarios.inline));
test('insert siblings after code block', after(...scenarios.code));
test('insert siblings after custom element', after(...scenarios.custom));
test('insert siblings after form', after(...scenarios.form));
test('insert siblings after form group', after(...scenarios.fieldset));
test('insert siblings after label', after(...scenarios.label));
test('insert siblings after button', after(...scenarios.button));
test('insert siblings after dialog', after(...scenarios.dialog));
test('insert siblings after calculated output', after(...scenarios.output));

test('replace and release table row', replace(...scenarios.row));
test('replace and release table cell', replace(...scenarios.cell));
test('replace and release column header', replace(...scenarios.heading));
test('replace and release table body', replace(...scenarios.body));
test('replace and release option group', replace(...scenarios.group));
test('replace and release ordered list item', replace(...scenarios.list));
test('replace and release nested item', replace(...scenarios.nested));
test('replace and release definition description', replace(...scenarios.description));
test('replace and release definition term', replace(...scenarios.term));
test('replace and release navigation link', replace(...scenarios.nav));
test('replace and release article in a feed', replace(...scenarios.article));
test('replace and release figure', replace(...scenarios.figure));
test('replace and release sidebar', replace(...scenarios.aside));
test('replace and release disclosure label', replace(...scenarios.summary));
test('replace and release block quotation', replace(...scenarios.quote));
test('replace and release inline emphasis', replace(...scenarios.inline));
test('replace and release code block', replace(...scenarios.code));
test('replace and release custom element', replace(...scenarios.custom));
test('replace and release form', replace(...scenarios.form));
test('replace and release form group', replace(...scenarios.fieldset));
test('replace and release label', replace(...scenarios.label));
test('replace and release button', replace(...scenarios.button));
test('replace and release dialog', replace(...scenarios.dialog));
test('replace and release calculated output', replace(...scenarios.output));

test('replace children of table row', inner(...scenarios.row));
test('replace children of table cell', inner(...scenarios.cell));
test('replace children of column header', inner(...scenarios.heading));
test('replace children of table body', inner(...scenarios.body));
test('replace children of option group', inner(...scenarios.group));
test('replace children of ordered list item', inner(...scenarios.list));
test('replace children of nested item', inner(...scenarios.nested));
test('replace children of definition description', inner(...scenarios.description));
test('replace children of definition term', inner(...scenarios.term));
test('replace children of navigation link', inner(...scenarios.nav));
test('replace children of article in a feed', inner(...scenarios.article));
test('replace children of figure', inner(...scenarios.figure));
test('replace children of sidebar', inner(...scenarios.aside));
test('replace children of disclosure label', inner(...scenarios.summary));
test('replace children of block quotation', inner(...scenarios.quote));
test('replace children of inline emphasis', inner(...scenarios.inline));
test('replace children of code block', inner(...scenarios.code));
test('replace children of custom element', inner(...scenarios.custom));
test('replace children of form', inner(...scenarios.form));
test('replace children of form group', inner(...scenarios.fieldset));
test('replace children of label', inner(...scenarios.label));
test('replace children of button', inner(...scenarios.button));
test('replace children of dialog', inner(...scenarios.dialog));
test('replace children of calculated output', inner(...scenarios.output));

test('prepend to table row', prepend(...scenarios.row));
test('prepend to table cell', prepend(...scenarios.cell));
test('prepend to column header', prepend(...scenarios.heading));
test('prepend to table body', prepend(...scenarios.body));
test('prepend to option group', prepend(...scenarios.group));
test('prepend to ordered list item', prepend(...scenarios.list));
test('prepend to nested item', prepend(...scenarios.nested));
test('prepend to definition description', prepend(...scenarios.description));
test('prepend to definition term', prepend(...scenarios.term));
test('prepend to navigation link', prepend(...scenarios.nav));
test('prepend to article in a feed', prepend(...scenarios.article));
test('prepend to figure', prepend(...scenarios.figure));
test('prepend to sidebar', prepend(...scenarios.aside));
test('prepend to disclosure label', prepend(...scenarios.summary));
test('prepend to block quotation', prepend(...scenarios.quote));
test('prepend to inline emphasis', prepend(...scenarios.inline));
test('prepend to code block', prepend(...scenarios.code));
test('prepend to custom element', prepend(...scenarios.custom));
test('prepend to form', prepend(...scenarios.form));
test('prepend to form group', prepend(...scenarios.fieldset));
test('prepend to label', prepend(...scenarios.label));
test('prepend to button', prepend(...scenarios.button));
test('prepend to dialog', prepend(...scenarios.dialog));
test('prepend to calculated output', prepend(...scenarios.output));

test('append to table row', append(...scenarios.row));
test('append to table cell', append(...scenarios.cell));
test('append to column header', append(...scenarios.heading));
test('append to table body', append(...scenarios.body));
test('append to option group', append(...scenarios.group));
test('append to ordered list item', append(...scenarios.list));
test('append to nested item', append(...scenarios.nested));
test('append to definition description', append(...scenarios.description));
test('append to definition term', append(...scenarios.term));
test('append to navigation link', append(...scenarios.nav));
test('append to article in a feed', append(...scenarios.article));
test('append to figure', append(...scenarios.figure));
test('append to sidebar', append(...scenarios.aside));
test('append to disclosure label', append(...scenarios.summary));
test('append to block quotation', append(...scenarios.quote));
test('append to inline emphasis', append(...scenarios.inline));
test('append to code block', append(...scenarios.code));
test('append to custom element', append(...scenarios.custom));
test('append to form', append(...scenarios.form));
test('append to form group', append(...scenarios.fieldset));
test('append to label', append(...scenarios.label));
test('append to button', append(...scenarios.button));
test('append to dialog', append(...scenarios.dialog));
test('append to calculated output', append(...scenarios.output));
