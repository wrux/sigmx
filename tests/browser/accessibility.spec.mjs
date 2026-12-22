import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const controls = `
  <button type="button" aria-controls="details" data-attr:aria-expanded="$open"
    data-on:click="$open = !$open">Contact details</button>
  <div id="details" data-collapse="$open">
    <label for="email">Email</label>
    <input id="email" type="email" data-bind:email aria-describedby="hint"
      data-attr="{ 'aria-invalid': $invalid }">
    <p id="hint">Use your work email.</p>
  </div>
  <label for="notes">Notes</label><input id="notes">
  <p role="status" id="status">Ready</p>`;

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/contact.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
    <html lang="en"><title>Profile</title><style>button,input{min-height:32px}</style><body>
      <main data-signals="{ open: false, invalid: false }"><h1>Profile</h1>${controls}</main>
      <script type="module" src="/dist/sigmx.standalone.all.js"></script>
    </body></html>`,
    }),
  );
  await page.goto('/contact.html');
  await page.waitForFunction(() => window.sigmx?.$.open === false);
});

const toggle = (page) => page.getByRole('button', { name: 'Contact details' });

test('keyboard navigation skips closed controls and enters them when expanded', async ({ page }) => {
  const button = toggle(page);
  await button.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Notes')).toBeFocused();
  await button.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Email')).toBeFocused();
});

test('a server refresh leaves a closed panel out of the tab order', async ({ page, browserName }) => {
  await page.evaluate(
    (html) =>
      window.sigmx.runtime.handle('sigmx-patch-elements', {
        selector: 'main',
        mode: 'inner',
        elements: `<h1>Updated profile</h1>${html}`,
      }),
    controls,
  );
  await toggle(page).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Notes')).toBeFocused();
  await expect(page.locator('#details')).toHaveJSProperty('inert', true);
  // Role locators include inert descendants. Check Chromium's native accessibility tree directly.
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page);
    const fields = async () =>
      (await session.send('Accessibility.getFullAXTree')).nodes
        .filter((node) => !node.ignored && node.role?.value === 'textbox')
        .map((node) => node.name?.value)
        .sort();
    expect(await fields()).toEqual(['Notes']);
    await toggle(page).press('Enter');
    expect(await fields()).toEqual(['Email', 'Notes']);
  }
});

test('ARIA booleans track signals and null removes an optional state', async ({ page }) => {
  const button = toggle(page);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.press('Space');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const email = page.getByRole('textbox', { name: 'Email' });
  await expect(email).toHaveAttribute('aria-invalid', 'false');
  await page.evaluate(() => {
    window.sigmx.$.invalid = true;
  });
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await page.evaluate(() => {
    window.sigmx.$.invalid = null;
  });
  await expect(email).not.toHaveAttribute('aria-invalid');
});

test('server feedback updates the accessible description and status without interrupting editing', async ({ page }) => {
  await toggle(page).press('Enter');
  const field = page.getByRole('textbox', { name: 'Email' });
  await field.fill('draft@example.org');
  await expect(field).toHaveAccessibleDescription('Use your work email.');
  await page.evaluate(() =>
    window.sigmx.runtime.handle('sigmx-patch-elements', {
      elements: '<p id="hint">Check your inbox.</p><p id="status" role="status">Saved</p>',
    }),
  );
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('draft@example.org');
  await expect(field).toHaveAccessibleDescription('Check your inbox.');
  await expect(page.getByRole('status')).toHaveText('Saved');
});

test('reduced motion is honoured even when enabled after mount', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload();
  await page.waitForFunction(() => window.sigmx?.$.open === false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const animations = await page.evaluate(() => {
    window.sigmx.$.open = true;
    return document.getAnimations().length;
  });
  expect(animations).toBe(0);
});

test('axe checks the closed and expanded form, including server validation feedback', async ({ page }) => {
  await page.addScriptTag({ path: axe });
  const audit = async () =>
    page.evaluate(async () => {
      const result = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return result.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]);
    });
  expect.soft(await audit()).toEqual([]);
  await toggle(page).press('Enter');
  await page.evaluate(() => {
    window.sigmx.$.invalid = true;
    window.sigmx.runtime.handle('sigmx-patch-elements', { elements: '<p id="hint">Enter a valid email address.</p>' });
  });
  expect(await audit()).toEqual([]);
});

for (const directive of ['collapse', 'transition']) {
  test(`${directive} follows the button state throughout a long animation`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
    await page.evaluate((name) => {
      window.sigmx.runtime.handle('sigmx-patch-elements', {
        selector: '#details',
        mode: 'replace',
        elements: `<section id="details" data-${name}__duration.60s="$open"><label>Email<input id="email"></label></section>`,
      });
    }, directive);
    const button = toggle(page);
    const email = page.getByLabel('Email');
    await button.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(await page.locator('#details').evaluate((el) => el.getAnimations().length)).toBe(1);
    await page.keyboard.press('Tab');
    await expect.soft(email).toBeFocused({ timeout: 500 });
    await button.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Notes')).toBeFocused({ timeout: 500 });
  });
}

test('scroll and focus honour reduced motion even on a smooth-scrolling page', async ({ page }) => {
  const result = await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'smooth';
    const main = document.querySelector('main');
    main.insertAdjacentHTML(
      'beforeend',
      '<div style="height:300vh"></div><button data-scroll-into-view__smooth__focus>Latest</button>',
    );
    const target = main.lastElementChild;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return [document.activeElement === target, target.getBoundingClientRect().bottom <= innerHeight + 1];
  });
  expect(result).toEqual([true, true]);
});

test('a keyboard reset restores the latest server default and clears accessible validation feedback', async ({
  page,
  browserName,
}) => {
  await page.evaluate(() => {
    window.sigmx.runtime.handle('patch-elements', {
      selector: 'main',
      mode: 'inner',
      elements: `<form>
        <label>City<input id="city" data-bind:city value="東京" aria-describedby="feedback" data-attr:aria-invalid="$city === ''"></label>
        <p id="feedback" role="status" data-text="$city === '' ? 'Enter a city' : 'City: ' + $city"></p>
        <button type="reset">Reset</button>
      </form>`,
    });
  });
  const city = page.getByRole('textbox', { name: 'City' });
  const reset = page.getByRole('button', { name: 'Reset' });
  const feedback = page.getByRole('status');
  await expect(city).toHaveAccessibleDescription('City: 東京');
  await page.evaluate(() =>
    window.sigmx.runtime.handle('patch-elements', {
      elements: document.querySelector('#city').outerHTML.replace('東京', 'القاهرة'),
    }),
  );
  await expect(city).toHaveValue('القاهرة');
  await city.fill('');
  await expect(city).toHaveAttribute('aria-invalid', 'true');
  await expect(city).toHaveAccessibleDescription('Enter a city');
  // macOS WebKit uses Option+Tab to include buttons in keyboard navigation.
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
  await expect(reset).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(feedback).toHaveText('City: القاهرة');
  await expect(city).toHaveAccessibleDescription('City: القاهرة');
  await expect(city).toHaveAttribute('aria-invalid', 'false');
  await expect(reset).toBeFocused();
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page);
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    const field = nodes.find((n) => !n.ignored && n.role.value === 'textbox' && n.name.value === 'City');
    expect(field.description.value).toBe('City: القاهرة');
    expect(field.value.value).toBe('القاهرة');
    const status = nodes.find((n) => !n.ignored && n.role.value === 'status');
    expect(status.properties.find((p) => p.name === 'live').value.value).toBe('polite');
    expect(nodes.some((n) => !n.ignored && n.name.value === 'Enter a city')).toBe(false);
  }
});
