import { expect, test } from '@playwright/test';
import { texts } from '../text-fixtures.mjs';

for (const bundle of ['standalone-compact.js', 'sigmx.standalone.js', 'standalone.js', 'sigmx.standalone.all.js']) {
  test(`${bundle} preserves Unicode input, direction, selection and literal markup`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/text.html', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><meta charset="utf-8"><title>Text</title>
        <label>名前<input dir="auto" data-bind:名前></label>
        <output dir="auto" data-text="$名前"></output>
        <script type="module" src="/dist/${bundle}"></script>`,
      }),
    );
    await page.goto('/text.html');
    const input = page.getByLabel('名前');
    const output = page.locator('output');
    for (const [name, value] of Object.entries(texts)) {
      await input.fill(value);
      expect(await output.textContent(), name).toBe(value);
      expect(await output.locator('*').count()).toBe(0);
      if (name === 'Arabic' || name === 'Japanese')
        await expect(output).toHaveCSS('direction', name === 'Arabic' ? 'rtl' : 'ltr');
      const selected = await input.evaluate((field) => {
        field.setSelectionRange(0, field.value.length);
        window.sigmx.$.名前 = field.value;
        return [field.selectionStart, field.selectionEnd];
      });
      expect(selected).toEqual([0, value.length]);
    }
    expect(errors).toEqual([]);
  });
}
