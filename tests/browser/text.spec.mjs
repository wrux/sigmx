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

test('a server patch during IME composition preserves the candidate until commit', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The IME input protocol requires Chromium.');
  await page.route('**/compose.html', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><main><input id="name" data-bind:名前><output data-text="$名前"></output></main><script type="module" src="/dist/sigmx.standalone.all.js"></script>',
    }),
  );
  await page.goto('/compose.html');
  const field = page.locator('#name');
  await field.focus();
  await field.evaluate((el) => {
    window.commits = [];
    el.addEventListener('compositionend', (event) => window.commits.push(event.data));
  });
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: 'とうきょう', selectionStart: 5, selectionEnd: 5 });
  await expect(field).toHaveValue('とうきょう');
  await page.evaluate(() =>
    window.sigmx.runtime.handle('sigmx-patch-elements', {
      selector: 'main',
      mode: 'inner',
      elements:
        '<input id="name" data-bind:名前 aria-label="都市"><output data-text="$名前"></output><small>更新</small>',
    }),
  );
  await expect(page.getByLabel('都市')).toBeFocused();
  expect(await page.evaluate(() => window.commits)).toEqual([]);
  await session.send('Input.insertText', { text: '東京' });
  await expect(field).toHaveValue('東京');
  await expect(page.locator('output')).toHaveText('東京');
  expect(await page.evaluate(() => window.commits)).toEqual(['東京']);
});

test('file reads respect a reset and a newer selection even when the oldest read finishes last', async ({ page }) => {
  await page.goto('/tests/browser/standalone.html');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<form><input type="file" data-bind:uploads></form>');
    const read = FileReader.prototype.readAsDataURL;
    window.reads = [];
    FileReader.prototype.readAsDataURL = function (file) {
      window.reads.push(async () => {
        const finished = new Promise((resolve) => this.addEventListener('loadend', () => resolve(), { once: true }));
        read.call(this, file);
        await finished;
      });
    };
  });
  const choose = (name) =>
    page.locator('input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(name) });
  const finish = (i) =>
    page.evaluate(async (i) => {
      await window.reads[i]();
      return window.sigmx.$.uploads?.map((f) => [f.name, f.contents]);
    }, i);
  await choose('old.txt');
  await page.evaluate(() => document.querySelector('form').reset());
  expect(await finish(0)).toBeUndefined();
  await choose('pending.txt');
  await page.evaluate(() => {
    const replacement = new DataTransfer();
    replacement.items.add(new File(['new'], 'new.txt'));
    document.querySelector('input').files = replacement.files;
  });
  expect(await finish(1)).toBeUndefined();
  await choose('日本語.txt');
  const current = 'ไทย🚀.txt';
  await choose(current);
  const expected = [[current, Buffer.from(current).toString('base64')]];
  expect(await finish(3)).toEqual(expected);
  expect(await finish(2)).toEqual(expected);
});

test('a dynamic mask waits for compositionend across a server patch', async ({ page }) => {
  await page.goto('/tests/browser/standalone.html');
  const result = await page.evaluate(async () => {
    window.sigmx.$.pattern = '9999';
    const markup = '<input id="code" data-bind:code data-mask__dynamic="$pattern">';
    document.body.insertAdjacentHTML('beforeend', `<main>${markup}</main>`);
    await new Promise(requestAnimationFrame);
    const field = document.querySelector('#code');
    field.focus();
    field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    field.value = '１２３４';
    field.setSelectionRange(1, 3);
    field.dispatchEvent(
      new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText' }),
    );
    window.sigmx.$.pattern = '99-99';
    window.sigmx.runtime.handle('sigmx-patch-elements', {
      selector: 'main',
      mode: 'inner',
      elements: `${markup}<small>更新</small>`,
    });
    await new Promise(requestAnimationFrame);
    const candidate = [field === document.activeElement, field.value, field.selectionStart, field.selectionEnd];
    field.value = '1234';
    field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '1234' }));
    return { candidate, value: field.value, bound: window.sigmx.$.code };
  });
  expect(result).toEqual({ candidate: [true, '１２３４', 1, 3], value: '12-34', bound: '12-34' });
});

test('a mask preserves the native IME candidate until commit', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The IME input protocol requires Chromium.');
  await page.goto('/tests/browser/standalone.html');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<input data-bind:code data-mask="99-99">');
  });
  const field = page.locator('input');
  await field.focus();
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: '１２３４', selectionStart: 4, selectionEnd: 4 });
  expect(await field.inputValue()).toBe('１２３４');
  await session.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  expect(await field.inputValue()).toBe('');
  expect(await page.evaluate(() => window.sigmx.$.code)).toBe('');
  await session.send('Input.imeSetComposition', { text: '１２３４', selectionStart: 4, selectionEnd: 4 });
  await session.send('Input.insertText', { text: '1234' });
  await expect(field).toHaveValue('12-34');
  expect(await page.evaluate(() => window.sigmx.$.code)).toBe('12-34');
});

for (const [type, pattern] of [
  ['text', '9\n9'],
  ['email', ' 99'],
  ['url', ' 99'],
]) {
  test(`${type} fields that strip mask literals do not redispatch unchanged input`, async ({ page }) => {
    await page.goto('/tests/browser/standalone.html');
    const result = await page.evaluate(
      async ({ type, pattern }) => {
        const field = document.createElement('input');
        field.type = type;
        field.setAttribute('data-bind:code', '');
        field.setAttribute('data-mask', pattern);
        let events = 0;
        field.addEventListener('input', (event) => {
          // Bound a regression before it can recurse to the browser's stack limit.
          if (++events > 3) event.stopImmediatePropagation();
        });
        document.body.append(field);
        await new Promise(requestAnimationFrame);
        field.value = '12';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        return [events, field.value, window.sigmx.$.code];
      },
      { type, pattern },
    );
    expect(result).toEqual([1, '12', '12']);
  });
}

test('a partially accepted mask formats each edit only once', async ({ page }) => {
  await page.goto('/tests/browser/standalone.html');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<input type="email" data-bind:code data-mask=" 199">');
  });
  const field = page.locator('input');
  await field.fill('23');
  expect(await field.inputValue()).toBe('123');
  expect(await page.evaluate(() => window.sigmx.$.code)).toBe('123');
});

for (const failure of ['abort', 'throw', 'error']) {
  test(`a file read that ends in ${failure} reports once, clears stale files and permits retry`, async ({ page }) => {
    const unhandled = [];
    page.on('pageerror', (error) => unhandled.push(error.message));
    await page.route('**/picker.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><input multiple type="file" data-bind:uploads>',
      }),
    );
    await page.goto('/picker.html');
    await page.evaluate(async (failure) => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { bind } = await import('/dist/plugins/index.js');
      window.errors = [];
      window.app = createSigmx({ plugins: [bind], onError: (err, info) => window.errors.push([err.name, info.attr]) });
      const read = FileReader.prototype.readAsDataURL;
      FileReader.prototype.readAsDataURL = function (file) {
        if (file.name !== 'bad.txt') return read.call(this, file);
        if (failure === 'throw') throw new DOMException('Denied', 'SecurityError');
        if (failure === 'abort') {
          read.call(this, file);
          this.abort();
        } else {
          Object.defineProperty(this, 'error', { value: new DOMException('Unreadable', 'NotReadableError') });
          this.dispatchEvent(new ProgressEvent('error'));
          this.dispatchEvent(new ProgressEvent('loadend'));
        }
      };
    }, failure);
    const field = page.locator('input');
    const file = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    const names = () => page.evaluate(() => window.app.$.uploads?.map((f) => f.name));
    await field.setInputFiles(file('old.txt', 'old'));
    await expect.poll(names).toEqual(['old.txt']);
    await field.setInputFiles([file('good.txt', 'a'), file('bad.txt', 'b')]);
    await expect.poll(names, { timeout: 1000 }).toEqual([]);
    const expected = { abort: 'AbortError', throw: 'SecurityError', error: 'NotReadableError' };
    expect(await page.evaluate(() => window.errors)).toEqual([[expected[failure], 'data-bind:uploads']]);
    await field.setInputFiles(file('empty.txt', ''));
    await expect.poll(names).toEqual(['empty.txt']);
    expect(await page.evaluate(() => window.app.$.uploads[0].contents)).toBe('');
    expect(unhandled).toEqual([]);
  });
}
