import { expect, test } from './fixture.mjs';

// Alpine x-bind, x-bind-class, x-bind-style, x-show and x-text.
for (const [name, initial, next, before, after] of [
  ['title', '', null, '', null],
  ['data-rank2', 0, false, '0', null],
  ['tabindex', -1, 0, '-1', '0'],
  ['disabled', true, false, '', null],
  ['required', false, true, null, ''],
  ['readonly', '', null, '', null],
  ['title', ['red', 'blue'], { key: 1 }, 'red,blue', '[object Object]'],
  ...['pressed', 'checked', 'expanded', 'selected', 'hidden'].map((key) => [
    `aria-${key}`,
    false,
    true,
    'false',
    'true',
  ]),
]) {
  test(`attribute ${name} converts ${JSON.stringify(initial)} and removes null`, async ({ page, mount }) => {
    await mount(`<input data-attr:${name}="$value">`, { value: initial });
    const input = page.locator('input');
    expect(await input.getAttribute(name)).toBe(before);
    await page.evaluate((v) => {
      window.app.$.value = v;
    }, next);
    expect(await input.getAttribute(name)).toBe(after);
    await page.evaluate(() => {
      window.app.$.value = null;
    });
    expect(await input.getAttribute(name)).toBeNull();
  });
}

for (const [prop, css, initial, next] of [
  ['backgroundColor', 'background-color', 'red', 'blue'],
  ['border-color', 'border-color', 'green', 'red'],
  ['--accent', '--accent', 'red', 'gold'],
  ['opacity', 'opacity', '1', 0],
]) {
  test(`style map restores ${prop} and preserves unrelated properties`, async ({ page, mount }) => {
    await mount(`<aside style="color:purple;${css}:${initial}" data-style="$theme"></aside>`, {
      theme: { [prop]: next },
    });
    const read = () =>
      page.locator('aside').evaluate((el, key) => [el.style.color, el.style.getPropertyValue(key).trim()], css);
    expect(await read()).toEqual(['purple', String(next)]);
    await page.evaluate(() => {
      window.app.$.theme = { marginTop: '3px' };
    });
    expect(await read()).toEqual(['purple', initial]);
    await page.evaluate(() => window.app.destroy());
    expect(await page.locator('aside').evaluate((el) => el.style.marginTop)).toBe('');
  });
}

test('class maps split whitespace, retire missing keys and keep static classes', async ({ page, mount }) => {
  await mount('<p class="fixed" data-class="$classes"></p>', { classes: { ' fixed  one\ntwo ': true, three: false } });
  const read = () => page.locator('p').evaluate((el) => [...el.classList].sort());
  expect(await read()).toEqual(['fixed', 'one', 'two']);
  await page.evaluate(() => {
    window.app.$.classes = { three: true, fixed: false };
  });
  expect(await read()).toEqual(['fixed', 'three']);
  await page.evaluate(() => window.app.destroy());
  expect(await read()).toEqual(['fixed']);
});

for (const display of ['', 'none', 'inline-flex', 'grid']) {
  test(`show restores display from "${display}" across rapid changes`, async ({ page, mount }) => {
    await mount(`<div style="color:red;display:${display}" data-show="$open">Panel</div>`, { open: false });
    await expect(page.locator('div')).toBeHidden();
    expect(
      await page.evaluate(() => {
        const { $ } = window.app;
        const el = document.querySelector('div');
        $.open = true;
        $.open = false;
        $.open = true;
        return [el.style.display, el.style.color];
      }),
    ).toEqual([display === 'none' ? '' : display, 'red']);
    await expect(page.locator('div')).toBeVisible();
  });
}

for (const tag of ['p', 'svg', 'output']) {
  test(`${tag} text is reactive, literal and null-safe`, async ({ page, mount }) => {
    await mount(`<${tag} data-text="$user.name">initial</${tag}>`, { user: { name: 'old' } });
    const text = page.locator(tag);
    await expect(text).toHaveText('old');
    await page.evaluate(() => {
      window.app.$.user = { name: '<b>東京</b>' };
    });
    await expect(text).toHaveText('<b>東京</b>');
    await expect(text.locator('b')).toHaveCount(0);
    await page.evaluate(() => {
      window.app.$.user.name = null;
    });
    await expect(text).toHaveText('');
  });
}

// Alpine x-model, x-init, x-cloak and reset cases. The default event is input for inputs.
for (const [type, value, updated] of [
  ['text', '011', '012'],
  ['password', 'secret', 'changed'],
  ['email', 'a@b.co', 'b@a.co'],
  ['date', '2026-01-01', '2026-01-02'],
  ['number', 12, 0],
  ['range', 21, 75],
  ['color', '#ff0000', '#abcdef'],
  ['time', '07:20', '10:30'],
  ['textarea', 'abc', 'a\nb'],
]) {
  test(`${type} syncs a dotted model in both directions`, async ({ page, mount }) => {
    await mount(
      type === 'textarea'
        ? '<textarea data-bind="user.draft"></textarea>'
        : `<input type="${type}" data-bind:user.draft>`,
      { user: { draft: value } },
    );
    const field = page.locator('input,textarea');
    await expect(field).toHaveValue(String(value));
    await field.evaluate((el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, String(updated));
    expect(await page.evaluate(() => window.app.$.user.draft)).toBe(updated);
    await page.evaluate((v) => {
      window.app.$.user.draft = v;
    }, value);
    await expect(field).toHaveValue(String(value));
  });
}

for (const event of ['blur', 'change', 'input', 'change.blur']) {
  test(`model event override ${event} commits only on the selected events`, async ({ page, mount }) => {
    await mount(`<input data-bind:text__event.${event}>`, { text: 'start' });
    const values = await page.evaluate(() => {
      const field = document.querySelector('input');
      return ['input', 'change', 'blur'].map((type) => {
        field.value = type;
        field.dispatchEvent(new Event(type));
        return window.app.$.text;
      });
    });
    let value = 'start';
    expect(values).toEqual(
      ['input', 'change', 'blur'].map((type) => {
        if (event.split('.').includes(type)) value = type;
        return value;
      }),
    );
  });
}

for (const [kind, initial, next] of [
  ['radio', 1, 2],
  ['select', 1, 2],
  ['checkbox', ['1'], ['1', '2']],
  ['multiple', ['1'], ['2']],
]) {
  test(`model ${kind} preserves the typed selection and submitted values`, async ({ page, mount }) => {
    const choices = ['radio', 'checkbox'].includes(kind)
      ? [1, 2].map((v) => `<input type="${kind}" value="${v}" name="v" data-bind:choice>`).join('')
      : `<select name="v" data-bind:choice ${kind === 'multiple' ? 'multiple' : ''}><option>1</option><option>2</option></select>`;
    await mount(`<form>${choices}</form>`, { choice: initial });
    const values = () => page.evaluate(() => new FormData(document.querySelector('form')).getAll('v'));
    expect(await values()).toEqual(['1']);
    if (await page.locator('select').count()) await page.locator('select').selectOption('2');
    else await page.locator('input').last().check();
    expect(await page.evaluate(() => JSON.parse(JSON.stringify(window.app.$.choice)))).toEqual(next);
    expect(await values()).toEqual([next].flat().map(String));
    await page.evaluate((v) => {
      window.app.$.choice = v;
    }, initial);
    expect(await values()).toEqual(['1']);
  });
}
