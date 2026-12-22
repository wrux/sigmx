import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../setup.mjs';
import { morph, morphInner } from '../../../dist/plugins/index.js';

const el = (html) => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.firstElementChild;
};
const mount = (t, html) => {
  const node = el(html);
  document.body.append(node);
  t.after(() => node.remove());
  return node;
};

test('keeps elements by id across reorders, updates text, inserts and removes', (t) => {
  const a = mount(t, '<ul><li id="x">x</li><li id="y"><input id="in"></li><li>gone</li></ul>');
  const input = a.querySelector('#in');
  input.value = 'typed';
  const y = a.querySelector('#y');
  morph(a, el('<ul><li id="y"><input id="in"></li><li id="x">x2</li><li>new</li></ul>'));
  assert.equal(a.children[0], y);
  assert.equal(a.querySelector('#in'), input);
  assert.equal(input.value, 'typed');
  assert.equal(a.children[1].textContent, 'x2');
  assert.equal(a.children[2].textContent, 'new');
  assert.equal(a.children.length, 3);
});

test('a preserved dialog stays open until the first patch that closes it', (t) => {
  const dialog = mount(t, '<dialog class="draft">Draft</dialog>');
  dialog.showModal();
  const close = t.mock.method(dialog, 'close');
  morph(dialog, el('<dialog data-preserve-attr="open">Saved</dialog>'));
  assert.equal(dialog.hasAttribute('class'), false);
  assert.equal(dialog.open, true);
  assert.equal(dialog.textContent, 'Saved');
  const closed = el('<dialog data-preserve-attr="">Done</dialog>');
  morph(dialog, closed);
  morph(dialog, closed);
  assert.equal(dialog.open, false);
  assert.equal(close.mock.callCount(), 1);
  const details = mount(t, '<details open></details>');
  morph(details, el('<details></details>'));
  assert.equal(details.open, false);
});

test('syncs attributes, text nodes and nested structure in place', (t) => {
  const a = mount(t, '<div class="a" title="t"><p>one</p><span>two</span></div>');
  const p = a.querySelector('p');
  morph(a, el('<div class="b" lang="en"><p>uno</p><em>three</em></div>'));
  assert.equal(a.className, 'b');
  assert.equal(a.hasAttribute('title'), false);
  assert.equal(a.getAttribute('lang'), 'en');
  assert.equal(a.querySelector('p'), p, 'compatible element reused');
  assert.equal(p.textContent, 'uno');
  assert.equal(a.children[1].tagName, 'EM');
});

test('live form state survives unless the server default changed; preserve-attr protects attributes', (t) => {
  const a = mount(
    t,
    '<form><input id="a" value="v"><input id="b" value="v"><input id="c" type="checkbox"><textarea id="t">d</textarea><p id="p" class="keep" data-preserve-attr="class">a</p></form>',
  );
  a.querySelector('#a').value = 'typed';
  a.querySelector('#b').value = 'typed';
  a.querySelector('#c').checked = true;
  morph(
    a,
    el(
      '<form><input id="a" value="v"><input id="b" value="new"><input id="c" type="checkbox"><textarea id="t">e</textarea><p id="p" class="new" data-preserve-attr="class">b</p></form>',
    ),
  );
  assert.equal(a.querySelector('#a').value, 'typed', 'same default: user input kept');
  assert.equal(a.querySelector('#b').value, 'new', 'changed default: overwritten');
  assert.equal(a.querySelector('#c').checked, true, 'checked attribute unchanged: state kept');
  assert.equal(a.querySelector('#t').value, 'e');
  assert.equal(a.querySelector('#p').className, 'keep');
  assert.equal(a.querySelector('#p').textContent, 'b');
});

test('a changed default dispatches sigmx-prop-change so bind can resync', (t) => {
  const a = mount(
    t,
    '<div><input id="i" value="1"><select id="s"><option>a</option><option selected>b</option></select></div>',
  );
  const seen = [];
  a.addEventListener('sigmx-prop-change', (e) => seen.push(e.target.id));
  morph(
    a,
    el('<div><input id="i" value="2"><select id="s"><option selected>a</option><option>b</option></select></div>'),
  );
  assert.equal(a.querySelector('#i').value, '2');
  assert.equal(a.querySelector('#s').value, 'a');
  assert.deepEqual([...new Set(seen)], ['i', 's'], 'one event per changed field (a select fires per changed option)');
});

test('ignore-morph subtrees are left alone when marked on both sides', (t) => {
  const a = mount(t, '<div><section data-ignore-morph><em>old</em></section><section><em>old</em></section></div>');
  morph(a, el('<div><section data-ignore-morph><em>new</em></section><section><em>new</em></section></div>'));
  assert.equal(a.children[0].textContent, 'old');
  assert.equal(a.children[1].textContent, 'new');
  morph(a, el('<div><section><em>newer</em></section><section><em>new</em></section></div>'));
  assert.equal(a.children[0].textContent, 'newer', 'only ignored when both sides carry the attribute');
});

test('pulls a kept element out of a removed ancestor and into a new one', (t) => {
  const a = mount(t, '<div><section><input id="deep" value="v"></section></div>');
  const input = a.querySelector('#deep');
  input.value = 'edited';
  morph(a, el('<div><article><h2>t</h2><input id="deep" value="v"></article></div>'));
  assert.equal(a.querySelector('#deep'), input);
  assert.equal(input.value, 'edited');
  assert.equal(a.firstElementChild.tagName, 'ARTICLE');
  assert.equal(a.querySelector('section'), null);
});

test('pulling in a kept element keeps the unkeyed siblings that follow', (t) => {
  const a = mount(t, '<div><section><p id="k">k</p></section><input value="v"><span>tail</span></div>');
  const input = a.querySelector('input');
  input.value = 'typed';
  morph(a, el('<div><p id="k">k2</p><input value="v"><span>tail</span></div>'));
  assert.equal(a.querySelector('input'), input, 'the input without an id is reused');
  assert.equal(input.value, 'typed');
  assert.equal(a.textContent, 'k2tail');
});

test('an id that changes tag is recreated rather than kept', (t) => {
  const a = mount(t, '<div><span id="k">a</span></div>');
  const span = a.querySelector('#k');
  morph(a, el('<div><b id="k">a</b></div>'));
  assert.notEqual(a.querySelector('#k'), span);
  assert.equal(a.querySelector('#k').tagName, 'B');
});

test('custom attribute names for ignore and preserve, and template contents', (t) => {
  const a = mount(t, '<div><p app-ignore-morph>old</p><template id="tpl"><i>old</i></template></div>');
  morph(a, el('<div><p app-ignore-morph>new</p><template id="tpl"><i>new</i></template></div>'), {
    ignoreAttr: 'app-ignore-morph',
  });
  assert.equal(a.querySelector('p').textContent, 'old');
  assert.equal(a.querySelector('template').innerHTML, '<i>new</i>');
});

test('morphInner morphs children only and handles fragments', (t) => {
  const a = mount(t, '<ul class="keep"><li id="1">a</li><li id="2">b</li></ul>');
  const second = a.querySelector('[id="2"]');
  const frag = document.createDocumentFragment();
  frag.append(el('<li id="2">b2</li>'), el('<li id="3">c</li>'));
  morphInner(a, frag);
  assert.equal(a.className, 'keep');
  assert.deepEqual(
    [...a.children].map((c) => c.id),
    ['2', '3'],
  );
  assert.equal(a.children[0], second);
  assert.equal(second.textContent, 'b2');
});

test('scripts arriving through the morph are replaced with executable copies', (t) => {
  const a = mount(t, '<div><p>x</p></div>');
  morph(a, el('<div><p>x</p><script type="text/plain" data-x="1">1+1</script></div>'));
  const s = a.querySelector('script');
  assert.equal(s.getAttribute('data-x'), '1');
  assert.equal(s.text, '1+1');
  const before = s;
  morph(a, el('<div><p>x</p><script type="text/plain" data-x="1">1+1</script></div>'));
  assert.equal(a.querySelector('script'), before, 'an already-activated script is not replaced again');
});

for (const patch of [morph, morphInner]) {
  const mode = patch === morph ? 'outer' : 'inner';

  test(`${mode}: moving a keyed sibling ahead of an unkeyed input keeps its draft and listener`, (t) => {
    const root = mount(t, '<div><input value="original"><p id="status">waiting</p></div>');
    const [input, status] = root.children;
    input.value = 'draft';
    let calls = 0;
    input.addEventListener('input', () => calls++);
    const next = el('<div><p id="status">ready</p><input value="original"></div>');

    patch(root, next);
    assert.equal(root.innerHTML, next.innerHTML);
    assert.ok(root.firstElementChild === status, 'status was replaced');
    const field = root.lastElementChild;
    field.dispatchEvent(new Event('input'));
    assert.deepEqual(
      { reused: field === input, value: field.value, calls },
      { reused: true, value: 'draft', calls: 1 },
    );
  });

  test(`${mode}: every ordering of three keyed siblings preserves identity, including on replay`, (t) => {
    const list = (order) => el(`<ol>${[...order].map((id, i) => `<li id="${id}">${i}</li>`).join('')}</ol>`);
    const root = mount(t, list('abc').outerHTML);
    const items = new Map([...root.children].map((item) => [item.id, item]));
    const orders = ['abc', 'acb', 'bac', 'bca', 'cab', 'cba'];
    for (const from of orders) {
      for (const to of orders) {
        for (const order of [from, to, to]) {
          const next = list(order);
          const expected = next.innerHTML;
          patch(root, next);
          assert.equal(root.innerHTML, expected, `${from} → ${to}, applying ${order}`);
          for (const item of root.children) assert.ok(items.get(item.id) === item, `replaced ${item.id} in ${order}`);
        }
      }
    }
  });
}

test('moving keyed children between surviving parents leaves no duplicates or stale siblings', (t) => {
  const root = mount(t, '<main><div id="a"><input id="x"><i>old</i></div><div id="b"><b id="y">y</b></div></main>');
  const input = root.querySelector('#x');
  const label = root.querySelector('#y');
  input.value = 'draft';
  const next = el('<main><div id="a"><b id="y">new</b></div><div id="b"><input id="x"></div></main>');
  morph(root, next);
  assert.equal(root.innerHTML, next.innerHTML);
  assert.ok(root.querySelector('#x') === input);
  assert.ok(root.querySelector('#y') === label);
  assert.equal(input.value, 'draft');
});

test('preserved defaults stay local and replaying the same patch emits no extra field changes', (t) => {
  const root = mount(t, '<form><input id="a" value="old"><input id="b" value="old"></form>');
  const [local, remote] = root.children;
  local.value = remote.value = 'draft';
  const events = [];
  root.addEventListener('sigmx-prop-change', (event) => events.push([event.target.id, event.target.value]));
  const next = el(
    '<form><input id="a" data-preserve-attr="value" value="new" required><input id="b" value="new"></form>',
  );
  morph(root, next);
  assert.equal(remote.value, 'new');
  remote.value = 'second draft';
  morph(root, next);
  assert.equal(local.getAttribute('value'), 'old');
  assert.equal(local.value, 'draft');
  assert.equal(local.required, true);
  assert.equal(remote.value, 'second draft');
  assert.deepEqual(events, [['b', 'new']]);
});

test('an identical outer tree still updates nested template content', (t) => {
  const root = mount(t, '<div><section><template><b>old</b></template></section></div>');
  morph(root, el('<div><section><template><b>new</b></template></section></div>'));
  assert.equal(root.querySelector('template').content.firstElementChild.textContent, 'new');
});

// Each pair is a separate test so a broken transition cannot hide later cases.
// Keep an unkeyed tail to catch stale insertion points after moving a sibling into a parent.
const layouts = {
  empty: '',
  flat: '<div id="a"></div><div id="b"></div><input id="field">',
  reverse: '<input id="field"><div id="b"></div><div id="a"></div>',
  nested: '<div id="a"><div id="b"><input id="field"></div></div>',
  inverted: '<div id="b"><div id="a"><input id="field"></div></div>',
  left: '<div id="a"><input id="field"></div><div id="b"></div>',
  right: '<div id="a"></div><div id="b"><input id="field"></div>',
  wrapped: '<section><div id="a"></div></section><article><input id="field"><div id="b"></div></article>',
  mixed: 'before<!--marker--><div id="b"></div>after<input id="field">',
  retagged: '<aside id="a"><input id="field"></aside><div id="b"></div>',
};

for (const [from, before] of Object.entries(layouts)) {
  for (const [to, after] of Object.entries(layouts)) {
    test(`keyed layout: ${from} → ${to} preserves compatible nodes and matches the entire patch`, (t) => {
      const root = mount(t, `<main>${before}<footer>old</footer></main>`);
      const original = new Map([...root.querySelectorAll('[id]')].map((node) => [node.id, node]));
      if (original.has('field')) original.get('field').value = 'draft';
      const next = el(`<main>${after}<footer>new</footer></main>`);
      const expected = next.innerHTML;
      morph(root, next);
      assert.equal(root.innerHTML, expected);
      for (const node of root.querySelectorAll('[id]')) {
        const old = original.get(node.id);
        if (old?.localName !== node.localName) continue;
        assert.ok(old === node, `lost #${node.id}`);
        if (node.id === 'field') assert.equal(node.value, 'draft');
      }
    });
  }
}

for (const id of ['a:b', '0', 'constructor', '__proto__', 'a.b', '日本語', 'x[y]']) {
  test(`moving a field with literal id "${id}" preserves its state`, (t) => {
    const root = mount(t, `<div><input id="${id}"></div>`);
    const input = root.firstElementChild;
    input.value = 'draft';
    morph(root, el(`<div><section><input id="${id}" required></section></div>`));
    assert.ok(root.querySelector('section > input') === input);
    assert.equal(input.required, true);
    assert.equal(input.value, 'draft');
  });
}

for (const [before, after] of [
  ['text<!--old-->end', '<!--new-->start'],
  ['<i>old</i>', '  '],
  ['<!--old-->', ''],
  ['', 'one<b>two</b>three'],
  ['<b id="b">old</b>', '<!--left--><b id="b">new</b><!--right-->'],
  ['<input id="a">', '<input id="b">'],
]) {
  test(`inner fragment: ${JSON.stringify(before)} → ${JSON.stringify(after)}`, (t) => {
    const root = mount(t, `<section class="host">${before}</section>`);
    const template = document.createElement('template');
    template.innerHTML = after;
    morphInner(root, template.content);
    assert.equal(root.outerHTML, `<section class="host">${after}</section>`);
  });
}

test('an id mentioned only inside an ignored patch cannot keep a deleted sibling alive', (t) => {
  const island = '<aside data-ignore-morph="">local</aside>';
  const root = mount(t, `<main>${island}<input id="gone"></main>`);
  morph(root, el('<main><aside data-ignore-morph><input id="gone"></aside></main>'));
  assert.equal(root.innerHTML, island);
});

test('an ignored subtree keeps its live children even when an outside patch requests the same id', (t) => {
  const root = mount(t, '<main><aside data-ignore-morph><input id="local"></aside></main>');
  const input = root.querySelector('input');
  input.value = 'draft';
  morph(root, el('<main><aside data-ignore-morph></aside><input id="local"></main>'));
  assert.ok(root.querySelector('aside > input') === input, 'the patch stole the ignored input');
  assert.equal(input.value, 'draft');
});

for (const [before, after, expected] of [
  ['class="old"', 'class="new"', 'old'],
  ['class="old"', '', 'old'],
  ['', 'class="new"', null],
]) {
  test(`custom preserve attribute protects class from ${before || 'absent'} to ${after || 'absent'}`, (t) => {
    const root = mount(t, `<p ${before} title="local">old</p>`);
    morph(root, el(`<p ${after} keep="class   title" title="remote" lang="en">new</p>`), { preserveAttr: 'keep' });
    assert.equal(root.getAttribute('class'), expected);
    assert.equal(root.title, 'local');
    assert.equal(root.lang, 'en');
    assert.equal(root.textContent, 'new');
  });
}

// Replay the same deterministic edits in each mode. A field keeps a draft only
// while it remains present and its server default has not changed.
for (const mode of ['inner', 'outer']) {
  for (const seed of [7, 23, 101, 409]) {
    test(`${mode}: 50 successive keyed edits with local drafts (seed ${seed})`, (t) => {
      let state = seed;
      const pick = (limit) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor((state / 2 ** 32) * limit);
      };
      const root = mount(t, '<div></div>');
      const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
      const defaults = new Map(ids.map((id) => [id, 'start']));
      const previous = new Map();
      for (let step = 0; step < 50; step++) {
        const [moved] = ids.splice(pick(ids.length), 1);
        ids.splice(pick(ids.length + 1), 0, moved);
        const visible = ids.slice(0, 1 + pick(ids.length));
        if (step % 3 === 0) defaults.set(visible[pick(visible.length)], String(step));
        const html = visible.map((id) => `<input id="${id}" value="${defaults.get(id)}">`).join('');
        const next = el(`<div>${html}</div>`);
        const context = `step ${step}, ids ${visible.join(',')}`;
        if (mode === 'inner') morphInner(root, next);
        else morph(root, next);
        assert.equal(root.innerHTML, html, context);
        for (const id of previous.keys()) {
          if (!visible.includes(id)) {
            assert.ok(!previous.get(id).node.isConnected, context);
            previous.delete(id);
          }
        }
        for (const node of root.children) {
          const id = node.id;
          const old = previous.get(id);
          const value = defaults.get(id);
          if (old) assert.ok(node === old.node, `${context} replaced #${id}`);
          assert.equal(node.value, old?.value === value ? old.draft : value, `${context} #${id}`);
          const draft = `draft-${step}-${id}`;
          node.value = draft;
          previous.set(id, { node, value, draft });
        }
      }
    });
  }
}

// Move, add and delete cards across three independently ordered columns.
// Build expected markup from a plain model, keeping references only for cards
// that survived the last patch. Failures include the seed and exact transition.
for (const seed of [11, 37, 71, 113]) {
  test(`generated board: 250 cross-column patches (seed ${seed})`, (t) => {
    let random = seed;
    const pick = (n) => {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      return Math.floor((random / 2 ** 32) * n);
    };
    const root = mount(t, '<main></main>');
    const columns = [0, 1, 2];
    const cards = new Map();
    for (let step = 0; step < 250; step++) {
      const lists = [[], [], []];
      for (let id = 0; id < 8; id++) {
        const list = lists[pick(4)];
        if (list) list.splice(pick(list.length + 1), 0, id);
      }
      const [first] = columns.splice(pick(3), 1);
      columns.unshift(first);
      const html = columns
        .map((col) => {
          const fields = lists[col].map((id) => `<input id="item-${id}" title="${step}">`).join('');
          return `<section id="col-${col}"><h2>${col}</h2>${fields}<small>${lists[col].length}</small></section>`;
        })
        .join('');
      const before = root.innerHTML;
      const next = el(`<main>${html}</main>`);
      try {
        morph(root, next);
        assert.equal(root.innerHTML, html);
        const present = new Set();
        for (const field of root.querySelectorAll('input')) {
          const old = cards.get(field.id);
          if (old) assert.ok(field === old, `replaced ${field.id}`);
          assert.equal(field.value, old ? `draft-${field.id}` : '');
          field.value = `draft-${field.id}`;
          present.add(field.id);
          cards.set(field.id, field);
        }
        for (const [id, node] of cards)
          if (!present.has(id)) {
            assert.ok(!node.isConnected);
            cards.delete(id);
          }
      } catch (cause) {
        throw new Error(`step ${step}: ${before} → ${html}`, { cause });
      }
    }
  });
}

// Compare the rendered result with a fresh parse independently of how
// unkeyed siblings are matched. Each pair varies optional surrounding markup.
const articleVariants = Array.from({ length: 32 }, (_, bits) => {
  const tag = bits & 1 ? 'h2' : 'h3';
  const heading = `<${tag} class="${bits & 2 ? 'new' : 'old'}">Title &amp; ${bits}</${tag}>`;
  const summary = bits & 4 ? '<p>Intro <em>here</em></p>' : 'Plain text';
  const note = bits & 8 ? '<!--note--><aside hidden>Extra</aside>' : '';
  const link = '<a href="/next">Read more</a>';
  return bits & 16 ? `${note}${heading}${summary}${link}` : `${heading}${link}${summary}${note}`;
});

for (const [index, from] of articleVariants.entries()) {
  test(`unkeyed article variant ${index} matches a fresh parse after every layout change`, () => {
    for (const [target, to] of articleVariants.entries()) {
      const root = el(`<article>${from}</article>`);
      const next = el(`<article>${to}</article>`);
      const expected = next.outerHTML;
      morph(root, next);
      assert.equal(root.outerHTML, expected, `variant ${index} → ${target}`);
    }
  });
}

test('respects focus assigned by a property change handler', (t) => {
  const root = mount(t, '<div><button>Review</button><input value="old"></div>');
  const field = root.lastElementChild;
  field.focus();
  field.addEventListener('sigmx-prop-change', () => root.firstElementChild.focus());
  morph(root, el('<div><button>Review</button><input value="new"></div>'));
  assert.ok(document.activeElement === root.firstElementChild);
});

test('restores the innermost focused control when moving a keyed shadow host', (t) => {
  const root = mount(t, '<main><section><div id="host"></div></section></main>');
  const host = root.querySelector('#host');
  const nested = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'));
  const field = nested.attachShadow({ mode: 'open' }).appendChild(document.createElement('input'));
  field.focus();
  morph(root, el('<main><article><div id="host"></div></article></main>'));
  assert.ok(root.querySelector('article > #host') === host);
  assert.ok(nested.shadowRoot.activeElement === field);
});

test('moving an option updates the surviving field without publishing from a discarded one', (t) => {
  const root = mount(
    t,
    '<main><select id="a" multiple></select><select id="b" multiple><option id="x" selected>X</option></select></main>',
  );
  const events = [];
  for (const field of root.children) field.addEventListener('sigmx-prop-change', () => events.push(field.id));
  morph(root, el('<main><select id="a" multiple><option id="x" selected>X</option></select></main>'));
  assert.deepEqual(events, ['a']);
});

test('moving a selected group between retained fields publishes once per field', (t) => {
  const group = '<optgroup id="g" label="City"><option selected>東京</option></optgroup>';
  const tree = (left) =>
    `<main><select id="a" multiple>${left ? group : ''}</select><select id="b" multiple>${left ? '' : group}</select></main>`;
  const root = mount(t, tree(true));
  const events = [];
  root.addEventListener('sigmx-prop-change', (e) => events.push([e.target.id, e.target.value]));
  morph(root, el(tree(false)));
  assert.deepEqual(events.sort(), [
    ['a', ''],
    ['b', '東京'],
  ]);
});

test('a new input type notifies once when the live text and default both stay the same', (t) => {
  const field = mount(t, '<input type="text" value="10">');
  field.value = '42';
  const events = [];
  field.addEventListener('sigmx-prop-change', () => events.push([field.type, field.value]));
  for (const type of ['number', 'number', 'text']) morph(field, el(`<input type="${type}" value="10">`));
  assert.deepEqual(events, [
    ['number', '42'],
    ['text', '42'],
  ]);
});

test('switching between text-like inputs does not publish a pending edit', (t) => {
  const field = mount(t, '<input type="password">');
  field.value = 'pending';
  let events = 0;
  field.addEventListener('sigmx-prop-change', () => events++);
  morph(field, el('<input type="text">'));
  assert.equal(field.value, 'pending');
  assert.equal(events, 0);
});

test('a checkbox becoming a radio notifies even when its value is unchanged', (t) => {
  const field = mount(t, '<input type="checkbox" value="x" checked>');
  const events = [];
  field.addEventListener('sigmx-prop-change', () => events.push(field.type));
  morph(field, el('<input type="radio" value="x" checked>'));
  assert.deepEqual(events, ['radio']);
});

test('restores focus relative to the root being patched inside a shadow tree', (t) => {
  const root = mount(t, '<div></div>').attachShadow({ mode: 'open' });
  root.innerHTML = '<main><section><input id="draft"></section></main>';
  const field = root.querySelector('input');
  field.focus();
  morph(root.firstChild, el('<main><article><input id="draft"></article></main>'));
  assert.ok(root.activeElement === field);
  assert.ok(root.querySelector('article > input') === field);
});
