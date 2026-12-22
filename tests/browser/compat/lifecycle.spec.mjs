import { expect, test } from './fixture.mjs';

for (const mode of ['html', 'inner', 'replace', 'remove', 'ignore']) {
  test(`${mode} disposes nested listeners and effects once`, async ({ page, mount }) => {
    const tree =
      '<section id="tree"><div><button data-init="$started++" data-ref:current data-on:ping__window="$pings++" data-text="$label"></button></div></section>';
    await mount(mode === 'html' ? '<main data-html="$content"></main>' : `<main>${tree}</main>`, {
      content: tree,
      started: 0,
      pings: 0,
      label: 'first',
    });
    const results = await page.evaluate(async (mode) => {
      const { app } = window;
      const { $ } = app;
      const first = $.current;
      const host = document.querySelector('main');
      const ping = () => window.dispatchEvent(new Event('ping'));
      ping();
      const next =
        '<section><button data-ref:current data-on:ping__window="$pings += 10" data-init="$started++" data-text="$label"></button></section>';
      if (mode === 'html') $.content = next;
      else if (mode === 'ignore') host.setAttribute('data-ignore', '');
      else
        app.runtime.handle('patch-elements', { mode, selector: mode === 'inner' ? 'main' : '#tree', elements: next });
      await Promise.resolve();
      $.label = 'second';
      ping();
      return [first.textContent, $.current?.textContent ?? null, $.started, $.pings];
    }, mode);
    expect(results).toEqual(['remove', 'ignore'].includes(mode) ? ['first', null, 1, 1] : ['first', 'second', 2, 11]);
  });
}

for (const prefix of ['data-', 's-', 'x-']) {
  test(`lazy subtree with ${prefix} prefix initializes once and responds to directive edits`, async ({
    page,
    mount,
  }) => {
    await mount(
      `<main ${prefix}ignore><p ${prefix}cloak ${prefix}init="$calls++" ${prefix}text="$n"></p></main>`,
      { calls: 0, n: 3 },
      { prefix },
    );
    const p = page.locator('p');
    await expect(p).toHaveAttribute(`${prefix}cloak`, '');
    await page.locator('main').evaluate((el, key) => el.removeAttribute(key), `${prefix}ignore`);
    await expect(p).toHaveText('3');
    await expect(p).not.toHaveAttribute(`${prefix}cloak`, '');
    await p.evaluate((el, key) => {
      el.setAttribute(key, '$n+1');
      el.setAttribute(key, '$n+2');
    }, `${prefix}text`);
    await expect(p).toHaveText('5');
    expect(await page.evaluate(() => window.app.$.calls)).toBe(1);
  });
}

for (const destination of ['#target', 'body']) {
  test(`teleport to ${destination} retains references, events and inserted descendants`, async ({ page, mount }) => {
    await mount(
      `<main><div data-teleport="${destination}" data-ref:panel><button data-on:click="$n++">Add</button></div></main><aside id="target"></aside>`,
      { n: 0 },
    );
    const panel = page.locator(`${destination} > div`);
    await panel.locator('button').click();
    await panel.evaluate((el) => el.insertAdjacentHTML('beforeend', '<output data-text="$n"></output>'));
    await expect(panel.locator('output')).toHaveText('1');
    expect(await panel.evaluate((el) => window.app.$.panel === el)).toBe(true);
    await panel.evaluate((el) => el.remove());
    expect(await page.evaluate(() => window.app.$.panel === undefined)).toBe(true);
  });
}

for (const [name, value] of Object.entries({
  number: 0,
  string: '東京',
  boolean: false,
  array: [1, 2],
  object: { value: 'hello' },
})) {
  test(`persist restores ${name} data, filters writes and releases the old effect`, async ({ page, mount }) => {
    const html = `<main data-persist:profile="{include:/^saved/}"></main>`;
    await mount(html, { saved: value, other: 1 });
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('profile')));
    expect(await read()).toEqual({ saved: value });
    await page.reload();
    await mount(html);
    expect(await page.evaluate(() => window.app.store.snapshot())).toEqual({ saved: value });
    await page.evaluate(() => {
      window.app.$.saved = 'written';
      document.querySelector('main').remove();
    });
    await page.evaluate(() => {
      window.app.$.saved = 'late';
    });
    expect(await read()).toEqual({ saved: 'written' });
  });
}

for (const [key, fallback, value] of [
  ['page', '1', 7],
  ['code', "'start'", '007'],
  ['active', 'false', true],
  ['tags', '[]', ['a', '東京']],
]) {
  test(`query history restores typed ${key} and leaves unrelated URL data intact`, async ({ page, mount }) => {
    await page.evaluate(() => history.replaceState(null, '', '?keep=a#frag'));
    await mount(`<main data-query-string:${key}__history="${fallback}"></main>`);
    const state = () => page.evaluate((key) => window.app.store.snapshot()[key], key);
    const initial = await state();
    await page.evaluate(
      ([k, v]) => {
        window.app.$[k] = v;
      },
      [key, value],
    );
    const url = new URL(page.url());
    expect(url.searchParams.get('keep')).toBe('a');
    expect(url.hash).toBe('#frag');
    expect(url.searchParams.get(key)).toBe(typeof value === 'string' ? value : JSON.stringify(value));
    await page.goBack();
    await expect.poll(state).toEqual(initial);
    await page.goForward();
    await expect.poll(state).toEqual(value);
  });
}

for (const [mask, raw, expected] of [
  ['99/99', '1234', '12/34'],
  ['(999) 999', '(123) 456', '(123) 456'],
  ['aa-99', '1ab23', 'ab-23'],
  ['**:**', '!a1@B2', 'a1:B2'],
  ['999', '0000', '000'],
  ['99-99', 'a', ''],
]) {
  test(`mask ${mask} formats ${raw} and updates a nested model`, async ({ page, mount }) => {
    await mount(`<input data-mask="${mask}" data-bind:person.code><output data-text="$person?.code"></output>`);
    await page.locator('input').fill(raw);
    await expect(page.locator('input')).toHaveValue(expected);
    await expect(page.locator('output')).toHaveText(expected);
  });
}

for (const directive of ['collapse', 'transition']) {
  test(`${directive} reverses before completion, then releases the animation`, async ({ page, mount }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await mount(`<section data-${directive}__duration.1s="$open"><button>Inside</button></section>`, { open: true });
    const states = await page.evaluate(async () => {
      const el = document.querySelector('section');
      const { $ } = window.app;
      $.open = false;
      const closing = el.getAnimations()[0];
      const blocked = el.inert;
      $.open = true;
      const opening = el.getAnimations()[0];
      opening.finish();
      await opening.finished;
      const restored = el.getBoundingClientRect().height > 0 && !el.inert;
      $.open = false;
      const pending = el.getAnimations()[0];
      el.remove();
      await Promise.resolve();
      return [blocked, closing.playState, restored, pending.playState, el.inert];
    });
    expect(states).toEqual([true, 'idle', true, 'idle', false]);
  });
}

test('a resized element stops reporting when removed', async ({ page, mount }) => {
  // Give the observer a visible box and resize in a fresh rendering frame.
  await mount('<aside style="width:10px;height:10px" data-on-resize="$width=el.clientWidth"></aside>');
  const width = () => page.evaluate(() => window.app.$.width);
  await expect.poll(width).toBe(10);
  const actual = await page.locator('aside').evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    el.style.width = '80px';
    return el.clientWidth;
  });
  expect(actual).toBe(80);
  await expect.poll(width).toBe(80);
  await page.locator('aside').evaluate((el) => {
    el.remove();
    el.style.width = '40px';
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await width()).toBe(80);
});

for (const once of [false, true]) {
  test(`viewport enter, leave and reentry with once=${once}`, async ({ page, mount }) => {
    await mount(
      `<div style="height:200vh"></div><aside data-on-intersect${once ? '__once' : ''}="$enter++" data-on-intersect__exit="$leave++">Target</aside>`,
      { enter: 0, leave: 0 },
    );
    const counts = () => page.evaluate(() => [window.app.$.enter, window.app.$.leave]);
    await expect.poll(counts).toEqual([0, 1]);
    await page.locator('aside').scrollIntoViewIfNeeded();
    await expect.poll(counts).toEqual([1, 1]);
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(counts).toEqual([1, 2]);
    await page.locator('aside').scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect.poll(counts).toEqual([once ? 1 : 2, 2]);
  });
}
