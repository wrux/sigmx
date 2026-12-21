import { expect, test } from './fixture.mjs';

// htmx hx-boost, hx-replace-url, redirects, titles, fragments and independent partial updates.
for (const [name, attrs, button, base = ''] of [
  ['dialog', 'method="dialog"', ''],
  ['dialog override', 'method="post"', 'formmethod="dialog"'],
  ['target', 'target="_blank"', ''],
  ['target override', '', 'formtarget="_blank"'],
  ['external action', 'action="https://example.invalid/"', ''],
  ['malformed action', 'action="http://["', ''],
  ['external override', '', 'formaction="https://example.invalid/"'],
  ['external base', 'action="save"', '', '<base href="https://example.invalid/">'],
  ['base target', 'action="/save"', '', '<base target="report">'],
]) {
  test(`boost skips a form with ${name}`, async ({ page, mount }) => {
    await mount(`${base}<section data-boost><form ${attrs}><button ${button}>Submit</button></form></section>`);
    expect(
      await page.evaluate(() => {
        let canceled;
        let sent = 0;
        window.fetch = async () => {
          sent++;
          return new Response(null, { status: 204 });
        };
        document.addEventListener(
          'submit',
          (e) => {
            canceled = e.defaultPrevented;
            e.preventDefault();
          },
          { once: true },
        );
        document.querySelector('button').click();
        return [sent, canceled];
      }),
    ).toEqual([0, false]);
  });
}

for (const href of ['?q=1', '/relative/path#details', '../items?q=one%20two', '/über#章']) {
  test(`reactive URL replacement preserves history state for ${href}`, async ({ page, mount }) => {
    const before = await page.evaluate(() => {
      history.replaceState({ n: 5 }, '');
      return [history.length, location.href];
    });
    await mount('<main data-replace-url="$url"></main>', { url: href });
    expect(await page.evaluate(() => [history.length, history.state, location.href])).toEqual([
      before[0],
      { n: 5 },
      new URL(href, before[1]).href,
    ]);
  });
}

for (const fragment of ['#a.b', '#章:1', '#missing', '#%FF']) {
  test(`boost navigates to ${fragment} after the new document is applied`, async ({ page, mount }) => {
    await page.route('**/chapter*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><head><title>One &amp; two</title></head><body><svg><title>Icon</title></svg><div style="height:200vh"></div><h1 id="a.b">First</h1><h2 id="章:1">Next</h2><div style="height:200vh"></div></body>`,
      }),
    );
    await mount(`<main data-boost><a href="/chapter${fragment}">Open</a></main>`);
    await page.locator('a').click();
    await expect(page).toHaveTitle('One & two');
    await expect(page).toHaveURL(new URL(`/chapter${fragment}`, page.url()).href);
    if (fragment === '#a.b' || fragment === '#章:1')
      await expect(page.locator(fragment === '#a.b' ? 'h1' : 'h2')).toBeInViewport();
    else expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}

test('an external script in a partial initializes once when identical HTML is replayed', async ({ page, mount }) => {
  await page.route('**/widget.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: 'window.runs=(window.runs||0)+1' }),
  );
  await mount('<aside></aside>');
  const patch = () =>
    page.evaluate(() =>
      window.app.runtime.handle('patch-elements', {
        mode: 'inner',
        selector: 'aside',
        elements: '<div><script src="/widget.js"></script></div>',
      }),
    );
  await patch();
  await page.waitForFunction(() => window.runs === 1);
  await page.evaluate(() => {
    window.loaded = document.querySelector('aside script');
  });
  await patch();
  expect(await page.evaluate(() => [window.runs, window.loaded === document.querySelector('aside script')])).toEqual([
    1,
    true,
  ]);
});

// Alpine x-data, x-model, $refs, persist and x-teleport.
for (const event of ['change', 'blur']) {
  test(`a real ${event} commits the draft before a pointer submit`, async ({ page, mount }) => {
    await mount(
      `<form data-on:submit="$saved=$draft"><input data-bind:draft__event.${event}><button>Save</button></form>`,
      { draft: 'old' },
    );
    await page.locator('input').fill('new');
    expect(await page.evaluate(() => window.app.$.draft)).toBe('old');
    await page.locator('button').click();
    expect(await page.evaluate(() => window.app.$.saved)).toBe('new');
  });
}

test('changing a declaration repeatedly keeps readers alive and uses the final value', async ({ page, mount }) => {
  await mount('<div data-signals:score="1"><output data-text="$score"></output></div>');
  await page.locator('div').evaluate((el) => {
    el.setAttribute('data-signals:score', '2');
    el.setAttribute('data-signals:score', '3');
  });
  await expect(page.locator('output')).toHaveText('3');
  await page.evaluate(() => {
    window.app.$.score = 4;
  });
  await expect(page.locator('output')).toHaveText('4');
});

test('two storage keys restore independent filtered values and drop deleted leaves', async ({ page, mount }) => {
  const html = `<div data-persist:first="{include:/^a$/}" data-persist:second="{include:/^b$/}"></div>`;
  await mount(html, { a: 2, b: 3, other: 4 });
  await page.reload();
  await mount(html);
  expect(await page.evaluate(() => window.app.store.snapshot())).toEqual({ a: 2, b: 3 });
  await page.evaluate(() => {
    delete window.app.$.a;
    window.app.$.b = 0;
  });
  expect(await page.evaluate(() => [JSON.parse(localStorage.first), JSON.parse(localStorage.second)])).toEqual([
    {},
    { b: 0 },
  ]);
});

test('a removed ref cannot erase a replacement that already owns its path', async ({ page, mount }) => {
  await mount('<aside><button data-ref:save>Old</button></aside><div></div>');
  await page.evaluate(() => {
    document.querySelector('div').innerHTML = '<button data-ref:save>New</button>';
    document.querySelector('aside').remove();
  });
  await page.evaluate(() => window.app.$.save.focus());
  await expect(page.getByRole('button', { name: 'New' })).toBeFocused();
});

test('multiple teleports retain document order and bind independently', async ({ page, mount }) => {
  await mount(
    '<aside></aside><main><button data-teleport="aside" data-on:click="$n++">One</button><button data-teleport="aside" data-on:click="$n+=2">Two</button></main>',
    { n: 0 },
  );
  const buttons = page.locator('aside button');
  await expect(buttons).toHaveText(['One', 'Two']);
  await buttons.first().click();
  await buttons.last().click();
  expect(await page.evaluate(() => window.app.$.n)).toBe(3);
});
