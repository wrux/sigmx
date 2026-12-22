import { expect, test } from '@playwright/test';
import { generateTable } from '../../dist/kernel/precompile.js';

const click = "$count++; 'saved;';";
const init = "if ($count) { el.title = 'ready'; }";
const table = generateTable([click, init, '$count'].map((src) => ({ src, params: ['el', 'evt'] })));
const nonce = 'c2lnbXgtZml4dHVyZQ==';

for (const mode of ['nonce', 'precompiled', 'blocked']) {
  test(`strict CSP obeys the ${mode} expression policy`, async ({ page }) => {
    const violations = [];
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.exposeFunction('reportViolation', (directive) => violations.push(directive));
    await page.route('**/csp.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: {
          'Content-Security-Policy': `default-src 'none'; script-src 'self' 'nonce-${nonce}'; trusted-types sigmx; require-trusted-types-for 'script'`,
        },
        body: `<!doctype html><title>CSP</title>
        <main><button data-init="${init}" data-on:click="${click}">Add</button><output data-text="$count">idle</output>
        <div data-ignore><span data-text="$count">ignored</span></div></main>
        <script type="module" src="/fixture.js"></script>`,
      }),
    );
    await page.route('**/fixture.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `import {createSigmx,precompiled} from '/dist/kernel/index.js';
        import {cspCompiler} from '/dist/kernel/strict-csp.js';
        import {all} from '/dist/presets/all.js';
        document.addEventListener('securitypolicyviolation',e=>window.reportViolation(e.effectiveDirective));
        ${mode === 'precompiled' ? table : ''}
        const options = ${mode === 'precompiled' ? '{expressions:precompiled(table)}' : `{compile:cspCompiler('${nonce}')}`};
        const app=createSigmx({...options,plugins:all,autoStart:false});
        app.$.count=1;
        app.apply(document.querySelector('main'));
        if ('${mode}'==='blocked') {
          try { cspCompiler('d3Jvbmc=')([], 'return 1'); }
          catch (e) { document.body.dataset.blocked=e.message; }
        }`,
      }),
    );
    await page.goto('/csp.html');
    await expect(page.locator('output')).toHaveText('1');
    await expect(page.getByRole('button')).toHaveAttribute('title', 'ready');
    await page.getByRole('button').click();
    await expect(page.locator('output')).toHaveText('2');
    await expect(page.locator('span')).toHaveText('ignored');
    await expect(page.locator('script:not([src])')).toHaveCount(0);
    if (mode === 'blocked') {
      await expect(page.locator('body')).toHaveAttribute('data-blocked', '8');
      await expect.poll(() => violations.length).toBe(1);
      expect(violations[0]).toMatch(/^script-src/);
    } else expect(violations).toEqual([]);
    expect(errors).toEqual([]);
  });
}
