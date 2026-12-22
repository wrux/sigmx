import { test as base, expect } from '@playwright/test';

export { expect };
export const test = base.extend({
  bundle: [null, { scope: 'worker' }],
  shadow: [false, { option: true }],
  mount: async ({ page, shadow, bundle }, use) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/compat.html*', (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><body></body>' }),
    );
    await page.goto('/compat.html');
    if (bundle) await page.addScriptTag({ content: bundle });
    await use(async (html, signals = {}, options = {}) => {
      await page.evaluate(
        async ({ html, signals, options, shadow }) => {
          const { createSigmx } = window.testModules ?? (await import('/dist/kernel/index.js'));
          const { all } = window.testModules ?? (await import('/dist/presets/all.js'));
          window.app?.destroy();
          document.body.innerHTML = html;
          // Sigmx discovers triggers in explicitly mounted shadow roots. Response selectors target the document.
          let root;
          if (shadow) {
            const trigger = document.body.firstElementChild;
            const host = document.body.appendChild(document.createElement('div'));
            root = host.attachShadow({ mode: 'open' });
            root.append(trigger);
          }
          window.failures = [];
          window.app = createSigmx({
            ...options,
            plugins: all,
            autoStart: false,
            onError: (e, info) => window.failures.push([info.attr, e.message]),
          });
          window.app.store.merge(signals);
          window.app.apply();
          if (root) window.app.apply(root);
          await Promise.resolve();
        },
        { html, signals, options, shadow },
      );
    });
    expect(
      await page.evaluate(() => {
        window.app?.destroy();
        return window.failures;
      }),
    ).toEqual([]);
    expect(errors).toEqual([]);
  },
});
