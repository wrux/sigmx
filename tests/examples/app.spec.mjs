import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const errors = new WeakMap();

test.beforeEach(async ({ page }, { project }) => {
  errors.set(page, []);
  page.on('pageerror', (error) => errors.get(page).push(error.message));
  // Serve the example's stylesheet compiler locally and use system fallback fonts.
  await page.route('https://**', (route) =>
    route.request().url() === 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4'
      ? route.fulfill({ path: require.resolve('@tailwindcss/browser'), contentType: 'application/javascript' })
      : route.abort(),
  );
  // The Astro example promises a precompiled client with no runtime compiler.
  if (project.metadata.app === 'astro') {
    await page.route('/', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': "script-src 'self'" },
      });
    });
  }
  await page.route('**/axe.js', (route) =>
    route.fulfill({ path: require.resolve('axe-core/axe.min.js'), contentType: 'application/javascript' }),
  );
  await page.goto('/');
  if (project.metadata.app === 'astro') {
    // Run in an ordinary page script. DevTools evaluation can bypass the document policy.
    await page.route('**/probe.js', (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: "try { new Function('return 1'); } catch (e) { window.blocked = e instanceof EvalError; }",
      }),
    );
    await page.addScriptTag({ url: '/probe.js' });
    expect(await page.evaluate(() => window.blocked)).toBe(true);
  }
  await expect(page.locator('main')).toHaveCSS('display', 'grid');
});

test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

async function audit(page) {
  await page.addScriptTag({ url: '/axe.js' });
  const issues = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    });
    return violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => [id, target, failureSummary]),
    );
  });
  expect(issues).toEqual([]);
}

test('the styled app passes axe and exposes keyboard counter changes', async ({ page }) => {
  await audit(page);
  const increase = page.getByRole('button', { name: 'Increase' });
  await increase.press('Space');
  await expect(page.getByRole('status', { name: 'Count' })).toHaveText('1');
});

test(
  'keyboard greeting preserves multilingual input through a round trip',
  { tag: '@greeting' },
  async ({ page }, { project }) => {
    const { app } = project.metadata;
    await page.getByRole('button', { name: 'Increase' }).focus();
    await page.keyboard.press('Tab');
    const name = page.getByRole('textbox', { name: 'Your name' });
    await expect(name).toBeFocused();
    await expect(page.getByLabel('Your name')).toBeFocused();
    const value = 'Zoë علي <東京> & ไทย 🧑🏽‍💻';
    await name.fill(value);
    if (app === 'vite') await expect(page.locator('[data-upper]')).toHaveText(value.toUpperCase());
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: value })).toContainText(
      { express: 'from Express', hono: 'from Hono', vite: 'from the server' }[app],
    );
    await expect(name).toBeFocused();
    if (app === 'vite') return audit(page);
    const email = page.getByRole('textbox', { name: 'Email address' });
    await expect(page.getByLabel('Email address')).toHaveAttribute('name', 'email');
    await email.fill('a+b@example.org');
    await email.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'a+b@example.org' })).toContainText('on the list');
    await expect(email).toBeFocused();
    await audit(page);
  },
);

test('debounced filtering and streamed progress expose intermediate and final state', { tag: '@stream' }, async ({
  page,
}) => {
  const search = page.getByRole('searchbox', { name: 'Filter towns' });
  await search.fill('bri');
  await expect(page.getByLabel('Filter towns')).toBeFocused();
  const results = page.getByRole('list', { name: 'Towns' });
  await expect(results.getByRole('listitem')).toHaveText(['Bristol']);
  await expect(results).toHaveCSS('opacity', '1');
  await expect(search).toBeFocused();
  await search.fill('北京');
  await expect(results).toHaveText('No towns match.');
  await expect(results).toHaveAttribute('aria-live', 'polite');
  const bar = page.getByRole('progressbar', { name: 'Streamed progress' });
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  const start = page.getByRole('button', { name: 'Start' });
  await start.press('Enter');
  await expect(start).toBeDisabled();
  await expect(bar).toHaveAttribute('aria-valuenow', /^[1-9]0$/);
  await expect(bar).toHaveAttribute('aria-valuenow', '100');
  await expect(start).toBeEnabled();
  await audit(page);
});
