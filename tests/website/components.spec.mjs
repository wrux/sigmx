// Alpine UI interactions, exercised against the built Astro and Twig examples.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { accessibleNodes, expectAnnouncement } from '../accessibility.mjs';
import samples from './variants.json' with { type: 'json' };

async function visit(page, component, variant = false) {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  const path = `/ui/${component}/index.html`;
  const twig = test.info().project.metadata.twig;
  const preview = variant ? `${component}.${twig ? 'twig' : 'astro'}` : twig && component;
  if (preview) {
    await page.route(path, (route) =>
      route.fulfill({
        path: join(process.env.SIGMX_UI_FIXTURES, `${preview}.html`),
        headers: { 'x-preview': preview },
      }),
    );
  }
  const response = await page.goto(path);
  if (preview) expect(response.headers()['x-preview']).toBe(preview);
}

if (process.env.SIGMX_UI_FIXTURES) {
  test('a stale tab index leaves the first panel reachable', async ({ page }) => {
    await visit(page, 'tabs', true);
    const project = page.locator('#project');
    await expect(project.getByRole('tab', { selected: true })).toHaveId('project-tab-0');
    await expect(project.locator('[role=tab][tabindex="0"]')).toHaveId('project-tab-0');
    await expect(project.getByRole('tabpanel')).toHaveId('project-panel-0');
    await project.getByRole('tab', { selected: true }).press('End');
    await expect(project.getByRole('tabpanel')).toHaveId('project-panel-2');
  });

  test('filter sheet sends repeated fields once and returns focus with a submit action', async ({ page }) => {
    await visit(page, 'sheet', true);
    const pending = [];
    await page.route('**/products?*', (route) => {
      pending.push(route);
    });
    const trigger = page.locator('[data-dialog-open="filters"]');
    await trigger.press('Enter');
    const dialog = page.locator('#filters');
    const submit = dialog.getByRole('button', { name: 'Show results' });
    const silver = dialog.getByLabel('Silver');
    await silver.evaluate((el) => {
      el.required = true;
    });
    await submit.press('Enter');
    await expect(silver).toBeFocused();
    await expect(dialog).toHaveJSProperty('open', true);
    await silver.check();
    await dialog.getByLabel('Under £50').check();
    await submit.press('Enter');
    await expect.poll(() => pending.length).toBe(1);
    expect([...new URL(pending[0].request().url()).searchParams]).toEqual([
      ['elements', '0'],
      ['elements', '銀'],
      ['price', '0-50'],
    ]);
    await expect(dialog).toHaveJSProperty('open', false);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAccessibleName('Filters 3');
    await pending[0].fulfill({ status: 204 });
    expect(pending).toHaveLength(1);
  });

  test('filter sheet clears every group even with a field named elements', async ({ page }) => {
    await visit(page, 'sheet', true);
    await page.locator('[data-dialog-open="filters"]').press('Enter');
    const dialog = page.locator('#filters');
    await dialog.getByLabel('Under £50').check();
    await dialog.getByRole('button', { name: 'Clear all' }).press('Enter');
    expect(await dialog.locator('form').evaluate((form) => [...new FormData(form)])).toEqual([['price', '']]);
  });

  test('multilingual toast preserves quotes, backslashes and line endings', async ({ page }) => {
    await visit(page, 'toast', true);
    const { label, title, message } = samples.toast.buttons[0];
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator('#toasts [data-toast-title]')).toHaveJSProperty('textContent', title);
    await expect(page.locator('#toasts [data-toast-message]')).toHaveJSProperty('textContent', message);
  });

  test('a native reset button restores the original multilingual combobox option', async ({ page }) => {
    await visit(page, 'combobox', true);
    const input = page.locator('#city-input');
    const form = await exampleForm(input);
    await form.evaluate((el) => {
      const button = document.createElement('button');
      button.type = 'reset';
      button.textContent = 'Reset city';
      el.append(button);
    });
    await input.fill('กรุง');
    await input.press('Enter');
    const value = form.locator('[name=city]');
    await expect(value).toHaveValue('1');
    await form.getByRole('button', { name: 'Reset city' }).click();
    await expect(value).toHaveValue('01');
    await expect(input).toHaveValue('東京');
    await input.press('ArrowDown');
    await expect(page.getByRole('option', { selected: true })).toHaveText('東京');
    await input.press('Escape');
    await expect(input).toHaveValue('東京');
  });

  test('multilingual chips retain the submitted field name after edits', async ({ page }) => {
    await visit(page, 'chips', true);
    const input = page.locator('#post-tags-input');
    const added = "Ada's & مرحبا";
    await input.fill(added);
    await input.press('Enter');
    const { name, chips } = samples.chips;
    await expect(page.locator('#post-tags input[type=hidden]')).toHaveCount(chips.length + 1);
    const entries = await page.locator('#post-tags').evaluate((node) => {
      const form = document.createElement('form');
      form.append(node.cloneNode(true));
      return [...new FormData(form)];
    });
    expect(entries).toEqual([...chips, added].map((value) => [name, value]));
  });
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

test('tab navigation skips unavailable buttons and picks them up when restored', async ({ page }) => {
  await visit(page, 'tabs');
  const tabs = page.locator('#project [role=tab]');
  await tabs.first().focus();
  for (const attr of ['disabled', 'hidden', 'inert']) {
    await tabs.nth(1).evaluate((tab, name) => tab.setAttribute(name, ''), attr);
    await page.keyboard.press('ArrowRight');
    await expect(tabs.last()).toBeFocused();
    await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(tabs.first()).toBeFocused();
    await tabs.nth(1).evaluate((tab, name) => tab.removeAttribute(name), attr);
  }
  await tabs.nth(1).evaluate((tab) => {
    tab.style.display = 'none';
  });
  await page.keyboard.press('End');
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.first()).toBeFocused();
  await tabs.nth(1).evaluate((tab) => {
    tab.style.display = '';
  });
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#project-panel-1')).toBeFocused();
});

test('inactive tab panels isolate descendants with their own visibility styles', async ({ page, browserName }) => {
  await visit(page, 'tabs');
  const notes = page.locator('#project-notes');
  await notes.evaluate((el) => {
    el.style.visibility = 'visible';
  });
  const tab = page.locator('#project-tab-0');
  await tab.focus();
  await notes.evaluate((el) => el.focus());
  await expect(tab).toBeFocused();
  await expect(page.locator('#project-panel-2')).toHaveCSS('opacity', '0');
  // Playwright's role selector can include inert descendants. Inspect the browser's own tree.
  const exposed = async () =>
    (await accessibleNodes(page)).some(
      (node) => node.role.value === 'textbox' && node.name.value === 'Notes for the team',
    );
  if (browserName === 'chromium') expect(await exposed()).toBe(false);
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await expect(page.locator('#project-panel-2')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(notes).toBeFocused();
  if (browserName === 'chromium') expect(await exposed()).toBe(true);
});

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

test('menu skips disabled and hidden actions as availability changes', async ({ page }) => {
  await visit(page, 'menu');
  const items = page.locator('#project-menu button');
  await items.evaluateAll(([edit, duplicate, share]) => {
    edit.disabled = true;
    duplicate.hidden = true;
    share.inert = true;
  });
  await page.locator('#project-menu-button').press('ArrowDown');
  await expect(items.nth(3)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(items.last()).toBeFocused();
  await items.first().evaluate((edit) => {
    edit.disabled = false;
  });
  await page.keyboard.press('Home');
  await expect(items.first()).toBeFocused();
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
  test(`dialog names its contents, starts on cancel and closes with ${key}`, async ({ page, browserName }) => {
    await visit(page, 'dialog');
    const open = page.locator('[data-dialog-open="delete-project"]');
    await open.click();
    const dialog = page.locator('#delete-project');
    await expect(dialog).toHaveAccessibleName('Delete this project?');
    const description = 'Its pages, uploads and history go with it. This cannot be undone.';
    await expect(dialog).toHaveAccessibleDescription(description);
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    // A script attempting to focus the background must not escape the native modal.
    await open.evaluate((el) => el.focus());
    await expect(cancel).toBeFocused();
    if (browserName === 'chromium') {
      const nodes = await accessibleNodes(page);
      const modal = nodes.find((node) => node.role.value === 'dialog');
      expect(modal.name.value).toBe('Delete this project?');
      expect(modal.description.value).toBe(description);
      expect(modal.properties).toContainEqual(
        expect.objectContaining({ name: 'modal', value: expect.objectContaining({ value: true }) }),
      );
      expect(nodes.some((node) => node.role.value === 'button' && node.name.value === 'Delete project')).toBe(false);
    }
    await page.keyboard.press(key);
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
  });
}

async function exampleForm(control) {
  await control.evaluate((el) => {
    const root = el.closest('[data-signals]');
    const form = document.createElement('form');
    root.before(form);
    form.append(root);
  });
  return control.locator('xpath=ancestor::form[1]');
}

async function reset(form, cancel = false) {
  return form.evaluate(async (el, cancel) => {
    if (cancel) window.addEventListener('reset', (evt) => evt.preventDefault(), { once: true });
    el.reset();
    // Wait for data-bind to read the controls after the native default action.
    await new Promise((resolve) => setTimeout(resolve));
    return [...new FormData(el).values()];
  }, cancel);
}

test('combobox form reset restores the submitted choice as well as the query', async ({ page }) => {
  await visit(page, 'combobox');
  const input = page.locator('#city-input');
  const form = await exampleForm(input);
  await input.fill('ams');
  await input.press('Enter');
  expect(await reset(form, true)).toEqual(['ams']);
  await expect(input).toHaveValue('Amsterdam');
  await input.press('ArrowDown');
  expect(await reset(form)).toEqual(['']);
  await expect(input).toHaveValue('');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#city-list [aria-selected=true]')).toHaveCount(0);
  await input.press('Tab');
  await expect(input).toHaveValue('');
});

test('chips form reset restores initial tags after additions and removals', async ({ page }) => {
  await visit(page, 'chips');
  const input = page.locator('#post-tags-input');
  const form = await exampleForm(input);
  await input.press('Backspace');
  await input.fill('東京');
  await input.press('Enter');
  expect(await reset(form, true)).toEqual(['astro', 'hypermedia', '東京']);
  expect(await reset(form)).toEqual(['astro', 'hypermedia', 'signals']);
  await expect(form.getByRole('button', { name: 'Remove signals' })).toBeVisible();
  await expect(form.locator('[aria-live=polite]')).toBeEmpty();
});

test('choosing a radio updates the label and closes the single select', async ({ page }) => {
  await visit(page, 'select');
  const trigger = page.locator('#sort-trigger');
  const form = await exampleForm(trigger);
  await trigger.click();
  await page.locator('#sort-panel label').filter({ hasText: 'Oldest first' }).click();
  await expect(page.locator('#sort-value')).toHaveText('Oldest first');
  await expect(page.locator('[name=sort]:checked')).toHaveValue('oldest');
  expect(await reset(form, true)).toEqual(['oldest']);
  await expect(page.locator('#sort-value')).toHaveText('Oldest first');
  expect(await reset(form)).toEqual(['newest']);
  await expect(page.locator('#sort-value')).toHaveText('Newest first');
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

test('multiselect keeps focus and submitted values across the chip limit and reset', async ({ page }) => {
  await visit(page, 'multiselect');
  const trigger = page.locator('#toppings-trigger');
  const panel = page.locator('#toppings-panel');
  const form = await exampleForm(trigger);
  const values = () => form.evaluate((el) => new FormData(el).getAll('toppings'));
  const remove = page.getByRole('button', { name: /^Remove / });
  await trigger.press('ArrowUp');
  const last = panel.getByRole('checkbox', { name: 'Anchovies' });
  await expect(last).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(remove).toHaveCount(3);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await expect(trigger).toHaveAccessibleName('Toppings 4 selected');
  await expect(remove).toHaveCount(0);
  await expect(panel.getByRole('checkbox', { name: 'Peppers' })).toBeFocused();
  expect(await values()).toEqual(['basil', 'olives', 'peppers', 'anchovies']);
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  for (const [label, remaining] of [
    ['Olives', ['basil', 'anchovies']],
    ['Basil', ['anchovies']],
    ['Anchovies', []],
  ]) {
    await page.getByRole('button', { name: `Remove ${label}` }).press('Enter');
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAccessibleName(`Toppings ${remaining.length} selected`);
    expect(await values()).toEqual(remaining);
  }
  expect(await reset(form)).toEqual(['basil', 'olives']);
  await expect(trigger).toHaveAccessibleName('Toppings 2 selected');
  await expect(remove).toHaveCount(2);
});

test('opening an exclusive disclosure closes the previous answer', async ({ page }) => {
  await visit(page, 'accordion');
  const entries = page.locator('#faq summary');
  await entries.nth(0).press('Enter');
  await entries.nth(1).press('Space');
  await expect(page.locator('#faq details[open]')).toHaveCount(1);
  await expect(page.locator('#faq details[open] summary')).toContainText('refunds');
});

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
for (const [component, trigger] of Object.entries({
  accordion: '#faq summary',
  chips: '#post-tags-input',
  combobox: '#city-input',
  dialog: '[data-dialog-open="delete-project"]',
  menu: '#project-menu-button',
  multiselect: '#toppings-trigger',
  select: '#sort-trigger',
  sheet: '[data-dialog-open="filters"]',
  tabs: '#project-tab-2',
  toast: 'button:has-text("Save changes")',
})) {
  test(`${component} preview passes axe after interaction`, async ({ page }) => {
    await visit(page, component);
    const preview = page.locator(`section[aria-label="${component} preview"]`);
    await preview.locator(trigger).first().click();
    await page.addScriptTag({ path: axe });
    await preview.evaluate(async (el) => {
      const transitions = el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition);
      await Promise.allSettled(transitions.map((a) => a.finished));
    });
    const issues = await preview.evaluate(async (el) => {
      const { violations } = await window.axe.run(el, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      });
      return violations.flatMap(({ id, nodes }) =>
        nodes.map(({ target, failureSummary }) => [id, target, failureSummary]),
      );
    });
    expect(issues).toEqual([]);
  });
}

for (const [component, selector, value, key] of [
  ['chips', '#post-tags-input', '東京', 'Enter'],
  ['chips', '#post-tags-input', '', 'Backspace'],
  ['chips', '#post-tags-input', '東京,', ','],
  ['combobox', '#city-input', 'ber', 'Enter'],
  ['combobox', '#city-input', '東京', 'Escape'],
  ['combobox', '#city-input', 'ber', 'ArrowDown'],
]) {
  test(`${component} leaves ${key} to the input method during composition`, async ({ page }) => {
    await visit(page, component);
    const input = page.locator(selector);
    await input.focus();
    const accepted = await input.evaluate(
      (el, { value, key }) => {
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        el.value = value;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
        return el.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, isComposing: true }),
        );
      },
      { value, key },
    );
    expect(accepted).toBe(true);
    expect(await input.inputValue()).toBe(value);
    if (component === 'chips') {
      await expect(page.locator('#post-tags [data-remove]')).toHaveCount(3);
      await input.evaluate((el) => {
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: el.value }));
        // Some engines also send a final non-composing input.
        el.dispatchEvent(new InputEvent('input', { bubbles: true }));
      });
      if (value) {
        if (key === 'Enter') await input.press('Enter');
        await expect(page.locator('#post-tags [data-remove]')).toHaveCount(4);
        await expect(page.locator('#post-tags input[type=hidden]').last()).toHaveValue('東京');
      }
    } else {
      await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
      await expect(page.locator('input[name=city]')).toHaveValue('');
    }
  });
}

test('chips announce committed text and return focus on keyboard removal', async ({ page }) => {
  await visit(page, 'chips');
  const input = page.locator('#post-tags-input');
  const status = page.locator('#post-tags [aria-live=polite]');
  const tag = '東京 & ไทย 🌱';
  await input.fill(tag);
  await input.press('Enter');
  await expect(status).toHaveText(`Added ${tag}`);
  const values = page.locator('#post-tags input[type=hidden]');
  await expect(values.last()).toHaveValue(tag);
  await input.fill(tag);
  await input.press('Enter');
  await expect(status).toHaveText('Already added');
  await expect(values).toHaveCount(4);
  await page.getByRole('button', { name: `Remove ${tag}` }).press('Space');
  await expect(input).toBeFocused();
  await expect(status).toHaveText(`Removed ${tag}`);
  await expect(values).toHaveCount(3);
});

test('filter sheet badge tracks native reset and ignores a cancelled reset', async ({ page }) => {
  await visit(page, 'sheet');
  const trigger = page.locator('[data-dialog-open="filters"]');
  await trigger.press('Enter');
  const form = page.locator('#filters form');
  await form.getByRole('checkbox', { name: /Shirts/ }).press('Space');
  expect(await reset(form, true)).toEqual(['jackets', 'shirts', '']);
  await expect(trigger.locator('[data-text]')).toHaveText('2');
  expect(await reset(form)).toEqual(['jackets', '']);
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAccessibleName('Filters 1');
});

test('filter sheet exposes the active count and restores focus after submit and Escape', async ({ page }) => {
  await visit(page, 'sheet');
  const trigger = page.locator('[data-dialog-open="filters"]');
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Filters' });
  await expect(dialog).toHaveAccessibleDescription('128 products');
  await dialog.getByRole('checkbox', { name: /Shirts/ }).press('Space');
  await dialog.locator('[type=submit]').press('Enter');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName('Filters 2');
  await trigger.press('Space');
  await dialog.getByRole('button', { name: 'Clear all' }).press('Enter');
  await expect(dialog.locator('input:checked')).toHaveCount(1);
  await expect(dialog.locator('input:checked')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName('Filters');
});

test('repeated saves clear and repopulate the same live region once each', async ({ page, browserName }) => {
  await page.clock.install();
  await visit(page, 'toast');
  const save = page.getByRole('button', { name: 'Save changes', exact: true });
  const message = 'Changes saved. Your profile is up to date.';
  await save.press('Enter');
  const status = page.locator('[data-announce="polite"]');
  await expect(status).toHaveText(message);
  await status.evaluate((el) => {
    window.updates = [];
    new MutationObserver(() => window.updates.push(el.textContent)).observe(el, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await page.clock.fastForward(7000);
  await expect(page.locator('#toasts li')).toHaveCount(0);
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  await save.press('Enter');
  expect(await status.textContent()).toBe('');
  await page.clock.runFor(500);
  expect(await page.evaluate(() => window.updates)).toEqual(['', message]);
  await expect(status).toHaveAttribute('aria-atomic', 'true');
  await expect(save).toBeFocused();
  if (browserName === 'chromium') expectAnnouncement(await accessibleNodes(page), 'status', 'polite', message);
});

test('toasts announce priority without stealing focus and support keyboard dismissal', async ({
  page,
  browserName,
}) => {
  await visit(page, 'toast');
  const toast = page.locator('#toasts li');
  for (const [action, priority, content] of [
    ['Save changes', 'polite', 'Changes saved. Your profile is up to date.'],
    ['Upload file', 'assertive', 'Upload failed. report.pdf is over the 10 MB limit.'],
  ]) {
    const button = page.getByRole('button', { name: action, exact: true });
    await button.press('Enter');
    await expect(page.locator(`[data-announce="${priority}"][aria-live="${priority}"]`)).toHaveText(content);
    await expect(button).toBeFocused();
    if (browserName === 'chromium') {
      const role = priority === 'assertive' ? 'alert' : 'status';
      expectAnnouncement(await accessibleNodes(page), role, priority, content);
    }
  }
  await page.keyboard.press('Alt+t');
  await expect(toast.last().getByRole('button', { name: 'Dismiss' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toast).toHaveCount(1);
  await expect(toast).toContainText('Changes saved');
  await expect(toast.locator('button')).toBeFocused();
});

test('native IME commits a delimited tag only when composition ends', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native IME injection requires CDP');
  await visit(page, 'chips');
  const field = page.locator('#post-tags-input');
  await field.focus();
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: 'とう,', selectionStart: 3, selectionEnd: 3 });
  expect(await field.inputValue()).toBe('とう,');
  await session.send('Input.insertText', { text: '東京,' });
  expect(await field.inputValue()).toBe('');
  await expect(page.locator('#post-tags input[type=hidden]').last()).toHaveValue('東京');
  await expect(page.locator('#post-tags [data-remove]')).toHaveCount(4);
});

test('keyboard navigation keeps the active city visible when wrapping past the scroll boundary', async ({
  page,
  browserName,
}) => {
  await visit(page, 'combobox');
  const input = page.getByRole('combobox', { name: 'City' });
  await input.focus();
  for (const [key, city] of [
    ['ArrowUp', 'Vienna'],
    ['ArrowDown', 'Amsterdam'],
    ['ArrowUp', 'Vienna'],
  ]) {
    await input.press(key);
    const option = page.getByRole('option', { name: city, exact: true });
    await expect(input).toHaveAttribute('aria-activedescendant', await option.getAttribute('id'));
    await expect(option).toBeInViewport({ ratio: 0.95 });
    if (browserName === 'chromium') {
      const nodes = await accessibleNodes(page);
      const field = nodes.find((n) => n.role.value === 'combobox' && n.name.value === 'City');
      const active = field.properties.find((p) => p.name === 'activedescendant');
      const id = active?.value.relatedNodes[0]?.backendDOMNodeId;
      const target = nodes.find((n) => n.role.value === 'option' && n.backendDOMNodeId === id);
      expect(target?.name.value).toBe(city);
    }
    await expect(input).toBeFocused();
  }
  await input.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Vienna');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
  if (browserName === 'chromium') {
    const nodes = await accessibleNodes(page);
    const field = nodes.find((n) => n.role.value === 'combobox' && n.name.value === 'City');
    expect(field.value.value).toBe('Vienna');
    expect(field.properties.find((p) => p.name === 'expanded')?.value.value).toBe(false);
    expect(field.properties.some((p) => p.name === 'activedescendant')).toBe(false);
    expect(nodes.some((n) => n.role.value === 'option' && n.name.value === 'Vienna')).toBe(false);
  }
});

test('Enter on the open city list selects its first match before any typing', async ({ page }) => {
  await visit(page, 'combobox');
  const input = page.getByRole('combobox', { name: 'City' });
  await input.click();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
  await input.press('Enter');
  await expect(input).toHaveValue('Amsterdam');
  await expect(page.locator('input[name=city]')).toHaveValue('ams');
});

test('Enter without a match restores the submitted city before the next keypress', async ({ page }) => {
  await visit(page, 'combobox');
  const input = page.getByRole('combobox', { name: 'City' });
  await input.fill('ber');
  await input.press('Enter');
  await input.fill('zzz');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(input).toHaveValue('Berlin');
  await expect(page.locator('input[name=city]')).toHaveValue('ber');
  await input.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'Berlin' })).toBeVisible();
});

test('source file tabs support keyboard navigation independently of the preview', async ({ page }) => {
  await visit(page, 'tabs');
  const source = page.getByRole('region', { name: 'tabs source' });
  const list = source.getByRole('tablist', { name: 'tabs files' });
  await list.getByRole('tab', { name: 'HTML' }).focus();
  for (const [key, name] of [
    ['ArrowLeft', 'Twig'],
    ['ArrowRight', 'HTML'],
    ['End', 'Twig'],
    ['Home', 'HTML'],
    ['ArrowRight', 'Astro'],
  ]) {
    await page.keyboard.press(key);
    const selected = list.getByRole('tab', { selected: true });
    await expect(selected).toHaveAccessibleName(name);
    await expect(selected).toBeFocused();
    await expect(list.locator('[role=tab][tabindex="0"]')).toHaveCount(1);
    await expect(source.getByRole('tabpanel')).toHaveAccessibleName(name);
    await expect(page.locator('#project-tab-0')).toHaveAttribute('aria-selected', 'true');
  }
  await expect(source.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', /Tabs\.astro$/);
});

test('closing a filtered city list with its button discards the draft and highlight', async ({ page }) => {
  await visit(page, 'combobox');
  const input = page.getByRole('combobox', { name: 'City' });
  const toggle = page.getByRole('button', { name: 'Show all city' });
  await input.fill('par');
  await input.press('Enter');
  await input.fill('ber');
  await input.press('ArrowDown');
  await toggle.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(input).toHaveValue('Paris');
  await expect(page.locator('input[name=city]')).toHaveValue('par');
  await toggle.click();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
  await expect(page.getByRole('option', { name: 'Vienna' })).toBeVisible();
});

test('a toast keeps its keyboard focus until the reader leaves, then expires', async ({ page }) => {
  await page.clock.install();
  await visit(page, 'toast');
  const save = page.getByRole('button', { name: 'Save changes', exact: true });
  await save.press('Enter');
  const toast = page.locator('#toasts li');
  await expect(toast).toHaveCount(1);
  await page.keyboard.press('Alt+t');
  await expect(toast.locator('button')).toBeFocused();
  await page.clock.fastForward(7000);
  await expect(toast.locator('button')).toBeFocused();
  await save.focus();
  await page.clock.fastForward(4000);
  await expect(toast).toHaveCount(1);
  await page.clock.fastForward(3000);
  await expect(toast).toHaveCount(0);
  await expect(save).toBeFocused();
});

test('dismissing the last notification returns to the control that invoked the shortcut', async ({ page }) => {
  await visit(page, 'toast');
  await page.getByRole('button', { name: 'Save changes', exact: true }).press('Enter');
  const origin = page.getByRole('button', { name: 'Send invite', exact: true });
  await origin.focus();
  await page.keyboard.press('Alt+t');
  const dismiss = page.locator('#toasts li button');
  await expect(dismiss).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dismiss).toHaveCount(0);
  await expect(origin).toBeFocused();
});

test('stacked notifications identify the message each button dismisses', async ({ page }) => {
  await visit(page, 'toast');
  for (const name of ['Save changes', 'Upload file']) {
    await page.getByRole('button', { name, exact: true }).press('Enter');
  }
  const buttons = page.locator('#toasts li button');
  await expect(buttons.first()).toHaveAccessibleName('Dismiss Changes saved');
  await expect(buttons.last()).toHaveAccessibleName('Dismiss Upload failed');
  await page.keyboard.press('Alt+t');
  await page.keyboard.press('Space');
  await expect(buttons).toHaveCount(1);
  await expect(buttons.first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Upload file', exact: true })).toBeFocused();
});

test('a focused toast stays legible with motion enabled', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await visit(page, 'toast');
  await page.getByRole('button', { name: 'Save changes', exact: true }).press('Enter');
  const toast = page.locator('#toasts li');
  await expect(toast).toHaveCount(1);
  await page.keyboard.press('Alt+t');
  await expect(toast.locator('button')).toBeFocused();
  await expect(toast).toHaveCSS('filter', 'none');
  await expect(toast).toHaveCSS('opacity', '1');
});
