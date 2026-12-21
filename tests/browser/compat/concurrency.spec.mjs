import { expect, test } from './fixture.mjs';

// htmx hx-sync, hx-indicator, hx-disabled-elt and request events. A late body is
// completed even for an aborted fetch so a stale result cannot pass unnoticed.
for (const shadow of [false, true]) {
  test.describe(shadow ? 'shadow requests' : 'document requests', () => {
    test.use({ shadow });
    for (const mode of ['replace', 'overlap', 'different URL', 'remove', 'destroy']) {
      test(`${mode} keeps a shared indicator and cancels only the intended work`, async ({ page, mount }) => {
        const options = mode === 'overlap' ? ",{abort:'none'}" : '';
        await mount(
          `<main data-indicator:busy><button data-on:click="@get('/one'${options})">A</button>
       <button data-on:click="@get('/${mode === 'different URL' ? 'two' : 'one'}'${options})">B</button>
       <input data-attr:disabled="$busy"></main>`,
          { result: 'initial' },
        );
        const actual = await page.locator('main').evaluate(async (main, mode) => {
          const { app } = window;
          const calls = [];
          const ids = [];
          const done = [];
          document.addEventListener('sigmx-fetch', ({ detail }) => {
            if (detail.type === 'started') ids.push(detail.rid);
            if (detail.type === 'finished') done.push(detail.rid);
          });
          window.fetch = async (_, init) => new Promise((resolve) => calls.push({ resolve, signal: init.signal }));
          const finish = async (i, result) => {
            calls[i].resolve(
              new Response(JSON.stringify({ result }), { headers: { 'Content-Type': 'application/json' } }),
            );
            await new Promise((resolve) => document.addEventListener('sigmx-fetch', resolve, { once: true }));
          };
          const [a, b] = main.querySelectorAll('button');
          const state = () => [app.$.busy, main.querySelector('input').disabled, app.$.result];
          a.click();
          b.click();
          if (mode === 'remove') a.remove();
          if (mode === 'destroy') app.destroy();
          await Promise.resolve();
          const aborted = calls.map((c) => c.signal.aborted);
          const initial = state();
          await finish(0, 'older');
          const midway = state();
          await finish(1, 'newer');
          return [aborted, initial, midway, state(), ids.length, new Set(ids).size, done.map((id) => ids.indexOf(id))];
        }, mode);
        const destroyed = mode === 'destroy';
        const cancel = destroyed || mode === 'replace' || mode === 'remove';
        // A removed binding stops reacting, so its last disabled state remains on destroy.
        expect(actual).toEqual([
          [cancel, destroyed],
          [!destroyed, true, 'initial'],
          [!destroyed, true, cancel ? 'initial' : 'older'],
          [false, destroyed, destroyed ? 'initial' : 'newer'],
          2,
          2,
          [0, 1],
        ]);
      });
    }
  });
}

for (const type of ['click', 'change', 'load', 'custom']) {
  test(`${type} trigger starts one request, even after reprocessing`, async ({ page, mount }) => {
    const attribute = type === 'load' ? 'data-init' : `data-on:${type}`;
    const requests = [];
    await page.route('**/trigger?*', (route) => {
      requests.push(route.request().method());
      return route.fulfill({
        contentType: 'application/json',
        headers: { 'Sigmx-Only-If-Missing': 'true' },
        body: '{"kept":0,"added":2}',
      });
    });
    await mount(`<input ${attribute}="@get('/trigger')"><output data-text="$added"></output>`, { kept: 1 });
    await page.evaluate(() => window.app.apply());
    if (type !== 'load') await page.locator('input').dispatchEvent(type);
    await expect(page.locator('output')).toHaveText('2');
    expect(await page.evaluate(() => window.app.$.kept)).toBe(1);
    expect(requests).toEqual(['GET']);
  });
}

for (const [name, selector] of [
  ['adjacent', 'button + p'],
  ['nested', 'main > section p'],
  ['multiple', 'section p, main > p'],
  ['missing', '#absent'],
]) {
  test(`CSS response selector resolves ${name} targets`, async ({ page, mount }) => {
    await mount('<main><button>Send</button><p>one</p><section><p>two</p></section></main>');
    const actual = await page.evaluate((selector) => {
      window.app.runtime.handle('patch-elements', { selector, mode: 'inner', elements: '<b>updated</b>' });
      return [...document.querySelectorAll('p')].map((p) => p.textContent);
    }, selector);
    expect(actual).toEqual([
      ['adjacent', 'multiple'].includes(name) ? 'updated' : 'one',
      ['nested', 'multiple'].includes(name) ? 'updated' : 'two',
    ]);
  });
}
