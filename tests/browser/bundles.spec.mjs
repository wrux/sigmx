import { expect, test } from '@playwright/test';
import { characterEntities } from 'character-entities';
import { build } from 'esbuild';
import { extractExpressions, generateTable } from '../../dist/kernel/precompile.js';
import { selectPlugins } from '../../dist/kernel/scan.js';

test('precompiled attribute text agrees with the HTML parser for every named reference', async ({ page }) => {
  const inputs = Object.keys(characterEntities).flatMap((name) => [
    `&${name};`,
    `&${name}!`,
    `&${name}=1`,
    `&${name}0x`,
  ]);
  inputs.push(
    '&Amp;',
    '&APOS;',
    '&constructor;',
    '&amp;lt;',
    '&notit;',
    '&#x80;',
    '&#xD800;',
    'مرحبا&nbsp;ไทย&lrm;中文🇯🇵',
  );
  const markup = inputs.map((s) => `<i data-text="[${s}]"></i>`).join('');
  const expected = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return Array.from(doc.querySelectorAll('i'), (el) => el.getAttribute('data-text'));
  }, markup);
  const extracted = extractExpressions(markup, [{ name: 'text' }]);
  expect(extracted.length).toBe(expected.length);
  const mismatch = extracted.findIndex(({ src }, i) => src !== expected[i]);
  expect(mismatch, `expected ${expected[mismatch]}, got ${extracted[mismatch]?.src}`).toBe(-1);
});

// Literal HTML is parsed by both the build tools and the browser. Keep the
// reference bundle free of private-property renaming as well as minification.
const markup = `<main data-signals="{ right: false, a: 1, b: 2, count: 8, divisor: 2, rows: [{ n: 3 }] }">
  <i DATA-COMPUTED:chosen = "$right ? $b : $a"></i>
  <b data-text="el.title = typeof patch"></b>
  <em data-on-signal-patch:right="el.title = typeof patch"></em>
  <div>
    <output data-text =
      "$chosen // $ignored&#x2028;+/**/+\r\n $rows[0].n"></output>
    <button DATA-ON:click = "$ratio = $count++ / $divisor; $right = !$right" data-attr:aria-pressed="$right">Switch</button>
    <span data-text="'&#128; &#x1f680; &#x65e5;&nbsp;&NotEqualTilde; ' + $chosen"></span>
  </div>
</main>`;

const variants = {
  source: '/source.js',
  compact: '/dist/standalone-compact.js',
  full: '/dist/standalone.js',
  'minified compact': '/dist/sigmx.standalone.js',
  'minified full': '/dist/sigmx.standalone.all.js',
  'precompiled auto': '/auto-fixture.js',
};

for (const [name, entry] of Object.entries(variants)) {
  test(`${name} follows the selected dependency, current row and teardown`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    if (name === 'source') {
      const result = await build({
        entryPoints: ['src/standalone.ts'],
        bundle: true,
        write: false,
        format: 'esm',
        target: 'es2022',
      });
      await page.route('**/source.js', (r) =>
        r.fulfill({ contentType: 'text/javascript', body: result.outputFiles[0].text }),
      );
    }
    if (name === 'precompiled auto') {
      const { plugins } = selectPlugins([markup]);
      const table = generateTable(extractExpressions(markup, plugins));
      await page.route('**/auto-fixture.js', (r) =>
        r.fulfill({
          contentType: 'text/javascript',
          body: `import {createSigmx, precompiled} from '/dist/kernel/index.js';
          import * as builtins from '/dist/plugins/index.js';
          ${table}
          const plugins = [${plugins.map((p) => `builtins.${p.export}`).join(',')}];
          window.sigmx = createSigmx({plugins, expressions: precompiled(table)});`,
        }),
      );
    }
    await page.route('**/bundle.html', (r) =>
      r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><title>Bundle parity</title>${markup}<script type="module" src="${entry}"></script>`,
      }),
    );
    await page.goto('/bundle.html');
    const trace = await page.evaluate(async () => {
      const { $, store } = window.sigmx;
      const button = document.querySelector('button');
      const snapshots = [];
      const read = () =>
        snapshots.push([
          document.querySelector('output').textContent,
          button.getAttribute('aria-pressed'),
          document.querySelector('span').textContent,
        ]);
      read();
      button.click();
      read();
      const owner = document.querySelector('i');
      owner.after(owner.cloneNode(true));
      owner.remove();
      await Promise.resolve();
      store.merge({ '': null, 'rows..n': 0, 'chosen.stale': true, a: 8, b: 5 });
      store.merge({ stale: true }, { at: 'rows', ifMissing: true });
      read();
      const retired = $.rows;
      $.rows = [{ n: 7 }];
      retired[0].n++;
      $.rows[0].n++;
      read();
      button.click();
      read();
      $.alias = [...$.rows];
      $.alias[0].n++;
      read();
      // Rotate a saved nested list, then remove a row shared with the rendered list.
      $.groups = [[$.rows[0], { n: 20 }]];
      const group = $.groups[0];
      const shared = group[0];
      const changes = [];
      const off = store.onPatch((patch) => changes.push(Object.keys(patch).sort()));
      group.sort((a, b) => a.n - b.n); // already sorted, no patch
      group.reverse();
      group.pop();
      group.splice(0, 0);
      shared.n++;
      off();
      read();
      window.sigmx.destroy();
      button.click();
      $.a = 100;
      read();
      const titles = [...document.querySelectorAll('b, em')].map((el) => el.title);
      return { snapshots, changes, right: $.right, titles, count: $.count, ratio: $.ratio };
    });
    expect(errors).toEqual([]);
    expect(trace).toEqual({
      snapshots: [
        ['4', 'false', '€ 🚀 日\u00a0≂\u0338 1'],
        ['5', 'true', '€ 🚀 日\u00a0≂\u0338 2'],
        ['8', 'true', '€ 🚀 日\u00a0≂\u0338 5'],
        ['13', 'true', '€ 🚀 日\u00a0≂\u0338 5'],
        ['16', 'false', '€ 🚀 日\u00a0≂\u0338 8'],
        ['17', 'false', '€ 🚀 日\u00a0≂\u0338 8'],
        ['18', 'false', '€ 🚀 日\u00a0≂\u0338 8'],
        ['18', 'false', '€ 🚀 日\u00a0≂\u0338 8'],
      ],
      changes: [['groups'], ['groups'], ['alias', 'rows']],
      right: false,
      count: 10,
      ratio: 4.5,
      titles: ['undefined', 'object'],
    });
  });
}

test('a late patch listener recompiles a previously seen expression with the patch argument', async ({ page }) => {
  const src = "el.title = typeof patch === 'undefined' ? 'idle' : patch.message";
  const code = generateTable([{ src, params: ['el', 'evt'] }]);
  await page.route('**/late-table.js', (route) => route.fulfill({ contentType: 'text/javascript', body: code }));
  await page.route('**/late.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: `<output data-text="${src}"></output>` }),
  );
  await page.goto('/late.html');
  const result = await page.evaluate(async () => {
    const { createRuntime, precompiled, functionCompiler, runtimeExpressions } = await import('/dist/kernel/index.js');
    const { onSignalPatch, text } = await import('/dist/plugins/index.js');
    const { table } = await import('/late-table.js');
    const misses = [];
    const app = createRuntime({
      plugins: [text, onSignalPatch],
      expressions: precompiled(table, runtimeExpressions(functionCompiler), (s) => misses.push(s)),
    });
    const output = document.querySelector('output');
    const listener = document.createElement('i');
    listener.setAttribute('data-on-signal-patch:message', output.getAttribute('data-text'));
    document.body.append(listener);
    await Promise.resolve();
    app.$.message = 'تم الحفظ';
    const first = listener.title;
    app.$.message = '保存済み';
    app.destroy();
    return [output.title, first, listener.title, misses];
  });
  expect(result).toEqual(['idle', 'تم الحفظ', '保存済み', [src]]);
});
