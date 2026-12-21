import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/standalone.html');
  await page.evaluate(async () => {
    window.sigmx.$.tags = [];
    document.body.insertAdjacentHTML(
      'beforeend',
      `
      <form id="prefs">
        <input name="city" data-bind:city value="東京">
        <input name="qty" data-bind:qty type="number" value="2">
        <input name="tags" data-bind:tags type="checkbox" value="a" checked>
        <input name="tags" data-bind:tags type="checkbox" value="b" checked>
        <input name="tags" data-bind:tags type="checkbox" value="c">
        <input name="size" data-bind:size type="radio" value="s">
        <input name="size" data-bind:size type="radio" value="m" checked>
        <input name="colour" data-bind:colour type="radio" value="red">
        <select name="lang" data-bind:lang multiple><option selected>ไทย</option><option>中文</option></select>
        <input type="file" name="upload" data-bind:upload>
        <button type="reset">Reset</button>
      </form>
      <textarea form="prefs" name="note" data-bind:note>🚀</textarea>
      <form id="other"><input data-bind:other value="unchanged"></form>`,
    );
    await new Promise(requestAnimationFrame);
    Object.assign(window.sigmx.$, {
      city: 'دبي',
      qty: 7,
      tags: ['c'],
      size: 's',
      colour: 'red',
      lang: ['中文'],
      note: 'edit',
      other: 'edited',
    });
  });
});

for (const mode of ['button', 'script', 'cancel']) {
  test(`a form reset via ${mode} keeps signals in sync with submitted fields`, async ({ page }) => {
    if (mode === 'button') await page.getByRole('button', { name: 'Reset' }).click();
    else
      await page.evaluate((mode) => {
        const form = document.querySelector('#prefs');
        if (mode === 'cancel') form.addEventListener('reset', (e) => e.preventDefault());
        form.reset();
      }, mode);
    const result = await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const data = new FormData(document.querySelector('#prefs'));
      const { city, qty, tags, size, colour, lang, note, other } = window.sigmx.$;
      return {
        submitted: [
          data.get('city'),
          Number(data.get('qty')),
          data.getAll('tags'),
          data.get('size'),
          data.get('colour') ?? '',
          data.getAll('lang'),
          data.get('note'),
        ],
        signals: [city, qty, [...tags], size, colour, [...lang], note],
        other,
      };
    });
    expect(result.submitted).toEqual(
      mode === 'cancel'
        ? ['دبي', 7, ['c'], 's', 'red', ['中文'], 'edit']
        : ['東京', 2, ['a', 'b'], 'm', '', ['ไทย'], '🚀'],
    );
    expect(result.signals).toEqual(result.submitted);
    expect(result.other).toBe('edited');
  });
}

test('reset clears an already published file selection', async ({ page }) => {
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') });
  await page.waitForFunction(() => window.sigmx.$.upload?.length === 1);
  await page.getByRole('button', { name: 'Reset' }).click();
  expect(
    await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      return window.sigmx.$.upload.length;
    }),
  ).toBe(0);
});

test('a reset cannot publish a deferred edit from a field that joins the form later', async ({ page }) => {
  const pending = await page.evaluate(async () => {
    const field = document.createElement('input');
    field.setAttribute('data-bind:late__event.change', '');
    field.value = 'initial';
    document.querySelector('#other').append(field);
    await new Promise(requestAnimationFrame);
    field.value = 'pending';
    document.querySelector('#prefs').reset();
    field.setAttribute('form', 'prefs');
    await new Promise((resolve) => setTimeout(resolve, 0));
    return window.sigmx.$.late;
  });
  expect(pending).toBe('initial');
});

test('a form inside a shadow root resets its own bindings', async ({ page }) => {
  const city = await page.evaluate(async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<form><input data-bind:shadowcity value="東京"></form>';
    window.sigmx.apply(root.querySelector('form'));
    window.sigmx.$.shadowcity = 'edited';
    root.querySelector('form').reset();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return window.sigmx.$.shadowcity;
  });
  expect(city).toBe('東京');
});

test('a later checked radio retains a numeric signal during reset', async ({ page }) => {
  const selected = await page.evaluate(async () => {
    window.sigmx.$.plan = 1;
    const form = document.querySelector('#prefs');
    form.insertAdjacentHTML(
      'beforeend',
      '<input type="radio" data-bind:plan value="1"><input type="radio" data-bind:plan value="2" checked>',
    );
    await new Promise(requestAnimationFrame);
    form.reset();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return window.sigmx.$.plan;
  });
  expect(selected).toBe(2);
});
