import { expect, test } from './fixture.mjs';

// Alpine x-on/$dispatch, htmx triggers and event filters. Sigmx filters are expressions.
for (const [key, type] of [
  ['item-ready', 'item-ready'],
  ['item-ready__case.camel', 'itemReady'],
  ['item-ready__case.snake', 'item_ready'],
  ['item.ready', 'item.ready'],
  ['item-ready__case.pascal', 'ItemReady'],
]) {
  test(`dispatch reaches a parent using ${key} and carries detail`, async ({ page, mount }) => {
    await mount(
      `<div data-on:${key}="$value = evt.detail.label + evt.target.id"><button id="source" data-on:click="@dispatch('${type}', {label:'新'})">Send</button></div>`,
    );
    await page.locator('button').click();
    expect(await page.evaluate(() => window.app.$.value)).toBe('新source');
  });
}

for (const [event, condition, yes, no] of [
  ['keydown', "evt.key === 'Enter' && !evt.shiftKey", { key: 'Enter' }, { key: 'Enter', shiftKey: true }],
  ['keyup', "evt.key === ' '", { key: ' ' }, { key: '-' }],
  ['keydown', "evt.ctrlKey && evt.key === 'k'", { ctrlKey: true, key: 'k' }, { key: 'k' }],
  ['click', 'evt.altKey && !evt.metaKey', { altKey: true }, { altKey: true, metaKey: true }],
  ['mousedown', 'evt.button === 2', { button: 2 }, { button: 0 }],
  ['custom', 'evt.detail[0] === 42', { detail: [42] }, { detail: [41] }],
]) {
  test(`${event} checks ${condition} with the original event`, async ({ page, mount }) => {
    await mount(`<main data-on:${event}="${condition} && $user.total++"><button></button></main>`, {
      user: { total: 0 },
    });
    const target = page.locator('button');
    const fire = (init) =>
      event === 'custom'
        ? target.evaluate((el, init) => el.dispatchEvent(new CustomEvent('custom', { bubbles: true, ...init })), init)
        : target.dispatchEvent(event, init);
    await fire(no);
    expect(await page.evaluate(() => window.app.$.user.total)).toBe(0);
    await fire(yes);
    expect(await page.evaluate(() => window.app.$.user.total)).toBe(1);
  });
}

for (const [mod, target] of [
  ['document', 'document'],
  ['window', 'window'],
  ['outside', 'document'],
]) {
  test(`${mod} can be retired and rebound without duplicate global listeners`, async ({ page, mount }) => {
    await mount(`<div data-on:ping__${mod}="$n++"></div>`, { n: 0 });
    const counts = await page.evaluate(async (target) => {
      const node = document.querySelector('div');
      const fire = () => {
        window[target].dispatchEvent(new Event('ping'));
        return window.app.$.n;
      };
      const start = fire();
      node.remove();
      await Promise.resolve();
      const removed = fire();
      document.body.append(node);
      await Promise.resolve();
      const added = fire();
      window.app.destroy();
      return [start, removed, added, fire()];
    }, target);
    expect(counts).toEqual([1, 1, 2, 2]);
  });
}

for (const [mod, immediate, settled] of [
  ['once', [1], [1]],
  ['debounce.100ms', [], [3]],
  ['debounce.100ms.leading', [1], [1, 3]],
  ['debounce.100ms.leading.notrailing', [1], [1]],
  ['throttle.100ms', [1], [1]],
  ['throttle.100ms.trailing', [1], [1, 3]],
  ['throttle.100ms.noleading.trailing', [], [3]],
]) {
  test(`${mod} preserves event payloads and immediate stop/prevent semantics`, async ({ page, mount }) => {
    await page.clock.install();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 60000)));
    await mount(
      `<div data-on:ping="$parent++"><button data-on:ping__prevent__stop__${mod}="$seen.push(evt.detail)"></button></div>`,
      { parent: 0, seen: [] },
    );
    const state = () => page.evaluate(() => [window.app.$.parent, [...window.app.$.seen]]);
    const results = await page.evaluate(() =>
      [1, 2, 3].map((detail) =>
        document
          .querySelector('button')
          .dispatchEvent(new CustomEvent('ping', { bubbles: true, cancelable: true, detail })),
      ),
    );
    const once = mod === 'once';
    expect(results).toEqual([false, once, once]);
    expect(await state()).toEqual([once ? 2 : 0, immediate]);
    await page.clock.runFor(101);
    expect(await state()).toEqual([once ? 2 : 0, settled]);
  });
}

test('polling stops on attribute removal and starts exactly once on reinsertion', async ({ page, mount }) => {
  await page.clock.install();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 60000)));
  const attr = 'data-on-interval__duration.50ms';
  await mount(`<div ${attr}="$n++"></div>`, { n: 0 });
  for (const [action, count] of [
    ['initial', 3],
    ['remove', 3],
    ['restore', 6],
    ['destroy', 6],
  ]) {
    await page.evaluate(
      ({ action, attr }) => {
        const div = document.querySelector('div');
        if (action === 'remove') div.removeAttribute(attr);
        if (action === 'restore') div.setAttribute(attr, '$n++');
        if (action === 'destroy') window.app.destroy();
      },
      { action, attr },
    );
    await page.clock.runFor(150);
    expect(await page.evaluate(() => window.app.$.n)).toBe(count);
  }
});
