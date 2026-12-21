// Alpine UI interactions, exercised against the actual Sigmx Astro examples.
import { expect, test } from '@playwright/test';

async function visit(page, component) {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  await page.goto(`/ui/${component}/index.html`);
}

for (const [start, key, end] of [
  [0, 'ArrowRight', 1],
  [0, 'ArrowLeft', 2],
  [2, 'ArrowRight', 0],
  [1, 'Home', 0],
  [0, 'End', 2],
  [1, 'ArrowDown', 1],
]) {
  test(`tab ${start} handles ${key} with a single selected panel`, async ({ page }) => {
    await visit(page, 'tabs');
    const tabs = page.locator('#project [role=tab]');
    await tabs.nth(start).click();
    await page.keyboard.press(key);
    await expect(tabs.nth(end)).toBeFocused();
    await expect(tabs.nth(end)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#project [role=tab][tabindex="0"]')).toHaveCount(1);
    await expect(page.locator('#project [role=tabpanel]:visible')).toHaveId(`project-panel-${end}`);
  });
}

test('a draft survives switching tabs', async ({ page }) => {
  await visit(page, 'tabs');
  const notes = page.locator('#project-notes');
  await page.locator('#project-tab-2').click();
  await notes.fill('private draft');
  await page.locator('#project-tab-0').click();
  await expect(notes).toBeHidden();
  await page.locator('#project-tab-2').click();
  await expect(notes).toHaveValue('private draft');
});

for (const [query, key, label, code] of [
  ['', 'ArrowDown', 'Amsterdam', 'ams'],
  ['', 'ArrowUp', 'Vienna', 'vie'],
  ['ber', 'Enter', 'Berlin', 'ber'],
  ['AmS', 'ArrowDown', 'Amsterdam', 'ams'],
  ['  PAR ', 'ArrowDown', 'Paris', 'par'],
  ['br', 'ArrowUp', 'Brussels', 'bru'],
  ['on', 'ArrowUp', 'London', 'lon'],
]) {
  test(`combobox filters "${query}" and selects ${label} using ${key}`, async ({ page }) => {
    await visit(page, 'combobox');
    const input = page.locator('#city-input');
    await input.focus();
    if (query) await input.fill(query);
    if (key !== 'Enter') {
      await input.press(key);
      await expect(input).toHaveAttribute('aria-expanded', 'true');
      const active = await input.getAttribute('aria-activedescendant');
      await expect(page.locator(`[id="${active}"]`)).toHaveText(label);
      await expect(input).toBeFocused();
    }
    await input.press('Enter');
    await expect(input).toHaveValue(label);
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
    await expect(page.locator('input[name=city]')).toHaveValue(code);
    await expect(page.locator('#city-list [aria-selected=true]')).toHaveText(label);
  });
}

for (const key of ['Escape', 'Tab']) {
  test(`combobox ${key} discards an uncommitted query after mouse selection`, async ({ page }) => {
    await visit(page, 'combobox');
    const input = page.locator('#city-input');
    await input.click();
    await page.getByRole('option', { name: 'Paris', exact: true }).click();
    await input.fill('wrong');
    await input.press(key);
    await expect(input).toHaveValue('Paris');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('input[name=city]')).toHaveValue('par');
  });
}

test('no combobox matches cannot commit a hidden choice', async ({ page }) => {
  await visit(page, 'combobox');
  const input = page.locator('#city-input');
  await input.fill('zzz');
  await expect(page.getByRole('option')).toHaveCount(0);
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(page.locator('input[name=city]')).toHaveValue('');
  await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
});

for (const [key, label] of [
  ['ArrowDown', 'Edit'],
  ['ArrowUp', 'Delete'],
]) {
  test(`menu opens with ${key} and Escape restores its trigger`, async ({ page }) => {
    await visit(page, 'menu');
    const button = page.locator('#project-menu-button');
    await button.press(key);
    await expect(page.locator('#project-menu button:focus')).toHaveText(label);
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });
}

for (const key of ['Escape', 'Enter']) {
  test(`dialog names its contents, starts on cancel and closes with ${key}`, async ({ page }) => {
    await visit(page, 'dialog');
    const open = page.locator('[data-dialog-open="delete-project"]');
    await open.click();
    const dialog = page.locator('#delete-project');
    await expect(dialog).toHaveAccessibleName('Delete this project?');
    await expect(dialog.locator('[autofocus]')).toBeFocused();
    await page.keyboard.press(key);
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
  });
}

test('choosing a radio updates the label and closes the single select', async ({ page }) => {
  await visit(page, 'select');
  const trigger = page.locator('#sort-trigger');
  await trigger.click();
  await page.locator('#sort-panel label').filter({ hasText: 'Oldest first' }).click();
  await expect(page.locator('#sort-value')).toHaveText('Oldest first');
  await expect(page.locator('[name=sort]:checked')).toHaveValue('oldest');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('multiselect retains the panel across changes and clears the underlying checkboxes', async ({ page }) => {
  await visit(page, 'multiselect');
  const trigger = page.locator('#toppings-trigger');
  await trigger.click();
  await page.locator('#toppings-panel label').filter({ hasText: 'Peppers' }).click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveAccessibleName(/3 selected/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.locator('#toppings-panel :checked')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('opening an exclusive disclosure closes the previous answer', async ({ page }) => {
  await visit(page, 'accordion');
  const entries = page.locator('#faq summary');
  await entries.nth(0).press('Enter');
  await entries.nth(1).press('Space');
  await expect(page.locator('#faq details[open]')).toHaveCount(1);
  await expect(page.locator('#faq details[open] summary')).toContainText('refunds');
});
