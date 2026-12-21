import { expect, test } from './fixture.mjs';

// Alpine UI radio, switch, listbox, disclosure and focus. Native inputs supply keyboard behaviour.
for (const [initial, disabled, key] of [
  [0, 1, 'ArrowRight'],
  [2, 0, 'ArrowRight'],
  [1, 0, 'ArrowLeft'],
  [0, 2, 'ArrowLeft'],
]) {
  test(`radio group matches native navigation with disabled option ${disabled} on ${key} from ${initial}`, async ({
    page,
    mount,
  }) => {
    const fields = [0, 1, 2]
      .map(
        (i) =>
          `<label>Option ${i}<input type="radio" name="size" value="${i}" data-bind:size ${disabled === i ? 'disabled' : ''}></label>`,
      )
      .join('');
    // WebKit stops at a group boundary where other engines wrap. Compare the same
    // interaction against an unbound group in a separate form.
    const plain = fields.replaceAll('data-bind:size', '');
    await mount(`<form><fieldset><legend>Size</legend>${fields}</fieldset></form><form id="native">${plain}</form>`, {
      size: initial,
    });
    const native = page.locator('#native input');
    await native.nth(initial).check();
    await native.nth(initial).press(key);
    const next = await page.locator('#native :checked').evaluate((el) => Number(el.value));
    expect(next).not.toBe(disabled);
    await expect(native.nth(next)).toBeFocused();
    const radio = page.getByRole('radio');
    await expect(radio.nth(disabled)).toBeDisabled();
    await radio.nth(initial).press(key);
    await expect(radio.nth(next)).toBeFocused();
    await expect(radio.nth(next)).toBeChecked();
    expect(
      await page.evaluate(() => [window.app.$.size, new FormData(document.querySelector('form')).get('size')]),
    ).toEqual([next, String(next)]);
  });
}

for (const checked of [false, true]) {
  test(`switch with checked=${checked} toggles by Space, submits and follows the signal`, async ({ page, mount }) => {
    await mount(
      `<form><label>Alerts<input type="checkbox" role="switch" name="alerts" data-bind:alerts ${checked ? 'checked' : ''}></label></form>`,
    );
    const control = page.getByRole('switch', { name: 'Alerts' });
    await expect(control).toBeChecked({ checked });
    await control.press('Space');
    expect(
      await page.evaluate(() => [window.app.$.alerts, new FormData(document.querySelector('form')).get('alerts')]),
    ).toEqual([!checked, checked ? null : 'on']);
    await page.evaluate((v) => {
      window.app.$.alerts = v;
    }, checked);
    await expect(control).toBeChecked({ checked });
  });
}

for (const keyed of [true, false]) {
  for (const multiple of [false, true]) {
    test(`server options with keyed=${keyed} and multiple=${multiple} update the model without a synthetic change`, async ({
      page,
      mount,
    }) => {
      await mount(
        `<label>Choice<select id="choices" data-bind:selection data-on:change="$changes++" ${multiple ? 'multiple' : ''}><option selected>A</option><option>B</option></select></label>`,
        { changes: 0 },
      );
      const field = page.getByLabel('Choice');
      await field.selectOption('B');
      await page.evaluate(
        (keyed) =>
          window.app.runtime.handle('patch-elements', {
            mode: 'inner',
            selector: '#choices',
            elements: keyed
              ? '<option id="c" selected>C</option><option id="d">D</option>'
              : '<option selected>C</option><option>D</option>',
          }),
        keyed,
      );
      // New keys create fresh options. Positional reuse preserves the live choice when defaults are unchanged.
      const selected = keyed ? 'C' : 'D';
      expect(await page.evaluate(() => [window.app.store.snapshot().selection, window.app.$.changes])).toEqual([
        multiple ? [selected] : selected,
        1,
      ]);
      await field.selectOption(keyed ? 'D' : 'C');
      expect(await page.evaluate(() => window.app.$.changes)).toBe(2);
    });
  }
}
for (const position of ['start', 'center', 'end']) {
  test(`scroll to ${position} with focus retains the requested alignment`, async ({ page, mount }) => {
    await mount(
      `<main style="height:300px;overflow:auto"><div style="height:800px"></div><button style="display:block;height:30px" data-scroll-into-view__instant__v${position}__focus>Target</button><div style="height:800px"></div></main>`,
    );
    await expect(page.locator('button')).toBeFocused();
    expect(await page.locator('main').evaluate((el) => el.scrollTop)).toBe(
      { start: 800, center: 665, end: 530 }[position],
    );
  });
}

for (const ms of ['250ms', '0.25s', '250']) {
  test(`delayed removal honours ${ms} and releases listeners`, async ({ page, mount }) => {
    await page.clock.install();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 60000)));
    await mount(`<section data-remove-me="${ms}"><i data-on:ping__window="$hits++"></i></section>`, { hits: 0 });
    const ping = () =>
      page.evaluate(() => {
        window.dispatchEvent(new Event('ping'));
        return window.app.$.hits;
      });
    await page.clock.runFor(249);
    expect(await ping()).toBe(1);
    await page.clock.runFor(1);
    await expect(page.locator('section')).toHaveCount(0);
    expect(await ping()).toBe(1);
  });
}

for (const [directive, closed] of [
  ['show', 'none'],
  ['collapse', '0px'],
]) {
  test(`outside click closes ${directive} without consuming the opening click`, async ({ page, mount }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mount(
      `<section data-on:click__outside="$open=false"><button data-on:click="$open=!$open">Toggle</button><div data-${directive}="$open"><button>Inside</button></div></section><button>Outside</button>`,
      { open: false },
    );
    await page.getByText('Toggle').click();
    await page.getByText('Inside').click();
    expect(await page.evaluate(() => window.app.$.open)).toBe(true);
    await page.getByText('Outside').click();
    await expect(page.locator('div')).toHaveCSS(directive === 'show' ? 'display' : 'height', closed);
  });
}
