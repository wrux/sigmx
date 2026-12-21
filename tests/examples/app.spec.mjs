import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { accessibleNodes, expectAnnouncement } from '../accessibility.mjs';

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
    await email.fill('missing-domain');
    const subscribe = page.getByRole('button', { name: 'Subscribe' });
    await subscribe.press('Space');
    await expect(email).toBeFocused();
    await expect(page.locator('input:invalid')).toHaveId('email');
    await expect(subscribe).toBeEnabled();
    await email.fill('a+b@example.org');
    await email.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'a+b@example.org' })).toContainText('on the list');
    await expect(email).toBeFocused();
    await audit(page);
  },
);

test(
  'pending forms retain keyboard focus and reject duplicate submissions independently',
  {
    tag: '@greeting',
  },
  async ({ page }, { project }) => {
    const forms = [
      ['greet', 'Your name', 'Ask the server', 'Sofia'],
      ['subscribe', 'Email address', 'Subscribe', 'mina@example.org'],
    ];
    if (project.metadata.app === 'vite') forms.pop();
    const pending = [];
    await page.route(/\/api\/(greet|subscribe)\b/, (route) => {
      pending.push(route);
    });
    await page.evaluate(() => {
      window.started = [];
      document.addEventListener('sigmx-fetch', ({ detail }) => {
        if (detail.type === 'started') window.started.push(detail.url);
      });
    });
    for (const [index, [, label, action, value]] of forms.entries()) {
      const field = page.getByLabel(label);
      const submit = page.getByRole('button', { name: action });
      await field.fill(value);
      await submit.press('Space');
      await expect.poll(() => pending.length).toBe(index + 1);
      await expect(submit).toBeDisabled();
      await expect(submit).toBeFocused();
      await page.keyboard.press('Enter');
      await field.press('Enter');
      await field.evaluate((input) => input.form.requestSubmit());
      await expect(field).toBeFocused();
    }
    await audit(page);
    expect(await page.evaluate(() => window.started)).toEqual(forms.map(([path]) => `/api/${path}`));
    // Finish in reverse order while a new draft is being typed.
    const name = page.getByLabel('Your name');
    await name.fill('Draft');
    while (pending.length) {
      const [, , action, value] = forms[pending.length - 1];
      await pending.pop().continue();
      await expect(page.getByRole('status').filter({ hasText: value })).toBeVisible();
      await expect(page.getByRole('button', { name: action })).toBeEnabled();
      if (pending.length) await expect(page.getByRole('button', { name: 'Ask the server' })).toBeDisabled();
      await expect(name).toBeFocused();
      await expect(name).toHaveValue('Draft');
    }
  },
);

async function expectStatus(page, text) {
  await expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();
  if (test.info().project.use.browserName === 'chromium')
    expectAnnouncement(await accessibleNodes(page), 'status', 'polite', text);
}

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
  await expect(start).toBeFocused();
  await expect(bar).toHaveAttribute('aria-valuenow', /^[1-9]0$/);
  await expect(bar).toHaveAttribute('aria-valuenow', '100');
  await expect(start).toBeEnabled();
  await expect(start).toBeFocused();
  await expectStatus(page, 'Stream complete');
  await audit(page);
});

test('progress rejects repeat activation before headers and releases the button on failure', {
  tag: '@stream',
}, async ({ page }) => {
  const requests = [];
  await page.route('**/api/progress*', (route) => {
    requests.push(route);
  });
  const start = page.getByRole('button', { name: 'Start' });
  await start.press('Enter');
  await expect.poll(() => requests.length).toBe(1);
  await expect(start).toBeDisabled();
  await expect(start).toBeFocused();
  await expectStatus(page, 'Streaming');
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await page.getByRole('searchbox').focus();
  await requests[0].fulfill({ status: 503 });
  await expect(start).toBeEnabled();
  await expect(page.getByRole('searchbox')).toBeFocused();
  expect(requests).toHaveLength(1);
  await expectStatus(page, 'Stream interrupted');
  await page.unroute('**/api/progress*');
  await start.press('Space');
  await expectStatus(page, 'Stream complete');
  await expect(start).toBeFocused();
});

test('controls and server results reflow on narrow screens and with enlarged text', async ({ page }, { project }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const check = async (stage) => {
    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      const failures = [];
      if (root.scrollWidth > root.clientWidth) failures.push(`page: ${root.scrollWidth} > ${root.clientWidth}`);
      const [minus, plus] = document.querySelectorAll('.btn-round');
      if (minus.offsetTop !== plus.offsetTop) failures.push('counter buttons split across rows');
      for (const el of document.querySelectorAll('main, section, button, input, [role="status"], output')) {
        const { left, right, width } = el.getBoundingClientRect();
        if (
          left < -1 ||
          right > root.clientWidth + 1 ||
          width === 0 ||
          (el.tagName !== 'INPUT' && el.scrollWidth > el.clientWidth + 1)
        )
          failures.push(`${el.id || el.tagName}: ${Math.round(left)}..${Math.round(right)}`);
      }
      return failures;
    });
    expect.soft(overflow, stage).toEqual([]);
  };
  await expect(page.locator('[data-cloak]')).toHaveCount(0);
  await check('initial layout');
  const increase = page.getByRole('button', { name: 'Increase' });
  for (let i = 0; i < 5; i++) await increase.press('Space');
  await expect(page.getByText('that is a lot of clicks')).toBeVisible();
  if (project.metadata.app !== 'astro') {
    const name = page.getByLabel('Your name');
    const value = 'Alexandria'.repeat(6);
    await name.fill(value);
    await name.press('Enter');
    await expect(page.locator('#greeting')).toContainText(value);
    await expect(name).toBeFocused();
  }
  if (['express', 'hono'].includes(project.metadata.app)) {
    const email = page.getByLabel('Email address');
    const address = `${'example'.repeat(7)}@example.org`;
    await email.fill(address);
    await email.press('Enter');
    await expect(page.locator('#subscribe')).toContainText(address);
    await expect(email).toBeFocused();
  }
  await check('updated layout');
  await page.setViewportSize({ width: 640, height: 640 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await check('double text size');
  await page.setViewportSize({ width: 320, height: 640 });
  await check('double text size on a narrow screen');
});
