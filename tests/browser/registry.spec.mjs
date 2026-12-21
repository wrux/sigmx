import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/registry.html', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="en" style="--scroll-lock-gap: 7px">
        <title>Registry</title>
        <script type="importmap">{"imports":{"sigmx":"/dist/kernel/index.js"}}</script>
        <main>
          <button data-dialog-open="details">Details</button>
          <dialog id="details" data-dialog data-scroll-lock aria-labelledby="heading">
            <h2 id="heading">Details</h2>
            <button autofocus data-dialog-close>Close</button>
            <div data-dialog-body>Loading</div>
          </dialog>
          <div data-disclosure="arrows"><button aria-controls="panel" aria-expanded="false">Menu</button></div>
          <div id="panel"><button>First</button><button>Last</button></div>
        </main></html>`,
    }),
  );
  await page.goto('/registry.html');
  await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { dialog } = await import('/dist/registry/dialog.js');
    const { disclosure } = await import('/dist/registry/disclosure.js');
    const { scrollLock } = await import('/dist/registry/scroll-lock.js');
    window.app = createSigmx({ plugins: [dialog, disclosure, scrollLock] });
  });
});

test('Escape returns focus to the opener and restores the page scroll styles', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Details' });
  await opener.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Details' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('overflow', 'visible');
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--scroll-lock-gap'))).toBe('7px');
});

test('a queued close event cannot reset a reopened dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'Details' }).press('Enter');
  await page.evaluate(async () => {
    const dialog = document.querySelector('dialog');
    const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    dialog.close();
    document.querySelector('[data-dialog-open]').click();
    dialog.querySelector('[data-dialog-body]').textContent = '新しい内容';
    await closed;
  });
  await expect(page.getByRole('dialog')).toContainText('新しい内容');
  await page.getByRole('button', { name: 'Close' }).press('Enter');
  await expect(page.locator('[data-dialog-body]')).toHaveText('Loading');
});

for (const action of ['escape', 'unmount', 'new direction', 'manual focus']) {
  test(`an opening disclosure cannot steal focus after ${action}`, async ({ page }) => {
    const focused = await page.evaluate(async (action) => {
      const trigger = document.querySelector('[aria-controls]');
      trigger.focus();
      const press = (key) => trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      press('ArrowDown');
      if (action === 'unmount') window.app.destroy();
      else if (action === 'manual focus') document.querySelector('#panel button:last-child').focus();
      else press(action === 'escape' ? 'Escape' : 'ArrowUp');
      await new Promise(requestAnimationFrame);
      return document.activeElement.textContent;
    }, action);
    expect(focused).toBe(action === 'new direction' || action === 'manual focus' ? 'Last' : 'Menu');
  });
}
