import { expect, test } from '@playwright/test';
import { extractExpressions, generateTable } from '../../../dist/kernel/precompile.js';
import { selectPlugins } from '../../../dist/kernel/scan.js';

// Alpine's CSP suite tests a restricted interpreter. Sigmx supports trusted JS.
// Test its actual guarantees under script-src 'self', with no runtime fallback.
for (const [name, markup, expected] of [
  ['dotted model', '<input data-bind:user.name><output data-text="$user.name"></output>', '東京'],
  [
    'nested assignment',
    '<button data-on:click="$user.name = evt.target.textContent">東京</button><output data-text="$user.name"></output>',
    '東京',
  ],
  [
    'computed',
    '<i data-computed:total="$n*3"></i><button data-on:click="$n++">Add</button><output data-text="$total"></output>',
    '6',
  ],
  ['conditional', '<button data-on:click="if ($n) { $n += 4 }">Add</button><output data-text="$n"></output>', '5'],
  [
    'event payload',
    `<div data-on:save="$n = evt.detail.count"><button data-on:click="@dispatch('save',{count:8})">Send</button></div><output data-text="$n"></output>`,
    '8',
  ],
  [
    'patch argument',
    '<div data-on-signal-patch:n="$answer = patch.n"></div><button data-on:click="$n++">Add</button><output data-text="$answer"></output>',
    '2',
  ],
  [
    'escaped expression',
    '<button data-on:click="$n++">Add</button><output data-text="$n &gt; 1 &amp;&amp; &quot;yes&quot;"></output>',
    'yes',
  ],
  [
    'model mask',
    '<input data-mask__dynamic="$pattern" data-bind:user.name><output data-text="$user.name"></output>',
    '12-34',
  ],
]) {
  test(`precompiled ${name} runs under a strict script policy`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const { plugins } = selectPlugins([markup]);
    const source = generateTable(extractExpressions(markup, plugins));
    await page.route('**/app.html', (r) =>
      r.fulfill({
        contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'self'" },
        body: `<!doctype html><meta charset="utf-8"><main>${markup}</main><script type="module" src="/start.js"></script>`,
      }),
    );
    await page.route('**/start.js', (r) =>
      r.fulfill({
        contentType: 'text/javascript',
        body: `
     import {createSigmx,precompiled} from '/dist/kernel/index.js';
     import {all} from '/dist/presets/all.js';
     ${source}
     window.errors=[];
     document.addEventListener('securitypolicyviolation',e=>window.errors.push(e.effectiveDirective));
     window.app=createSigmx({autoStart:false,plugins:all,expressions:precompiled(table),onError:e=>window.errors.push(e.message)});
     window.app.store.merge({n:1,pattern:'99-99',user:{name:''}});
     window.app.apply();
   `,
      }),
    );
    await page.goto('/app.html');
    if (markup.includes('<input')) await page.locator('input').fill(name === 'model mask' ? '1234' : '東京');
    else await page.locator('button').click();
    await expect(page.locator('output')).toHaveText(expected);
    expect(await page.evaluate(() => window.errors)).toEqual([]);
    expect(errors).toEqual([]);
  });
}
