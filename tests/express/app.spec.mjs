import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const errors = new WeakMap();

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on('pageerror', (error) => errors.get(page).push(error.message));
  // Serve the example's stylesheet compiler locally and use system fallback fonts.
  await page.route('https://**', (route) =>
    route.request().url() === 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4'
      ? route.fulfill({ path: require.resolve('@tailwindcss/browser'), contentType: 'application/javascript' })
      : route.abort(),
  );
  await page.goto('/');
  await expect(page.locator('main')).toHaveCSS('display', 'grid');
});

test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

async function audit(page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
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

test('the styled app passes axe before interaction', async ({ page }) => {
  await audit(page);
});

test('keyboard actions, JSON and form posts keep accessible results after morphing', async ({ page }) => {
  const increase = page.getByRole('button', { name: 'Increase' });
  await increase.press('Space');
  await expect(page.getByRole('status', { name: 'Count' })).toHaveText('1');
  await page.keyboard.press('Tab');
  const name = page.getByRole('textbox', { name: 'Your name' });
  await expect(name).toBeFocused();
  const value = 'علي <東京> & ไทย 🧑🏽‍💻';
  await name.fill(value);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: value })).toContainText('from Express');
  await expect(name).toBeFocused();
  const email = page.getByRole('textbox', { name: 'Email address' });
  await email.fill('a+b@example.org');
  await email.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'a+b@example.org' })).toContainText('on the list');
  await expect(email).toBeFocused();
  await audit(page);
});

test('debounced filtering and SSE progress expose intermediate and final state', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Filter towns' });
  await search.fill('bri');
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
