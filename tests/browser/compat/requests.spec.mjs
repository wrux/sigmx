import { expect, test } from './fixture.mjs';

for (const shadow of [false, true]) {
  test.describe(shadow ? 'shadow trigger' : 'document trigger', () => {
    test.use({ shadow });
    // htmx core/ajax, verbs, headers, hx-{get,post,put,patch,delete,vals,params}.
    for (const verb of ['get', 'post', 'put', 'patch', 'delete']) {
      for (const form of [false, true]) {
        test(`${verb} sends ${form ? 'successful controls' : 'public signals'} and activates the response`, async ({
          page,
          mount,
        }) => {
          const path = '/record?keep=1';
          await page.route('**/record?*', (route) =>
            route.fulfill({
              contentType: 'text/html',
              body: '<section id="result"><button data-on:click="$clicks++">New</button></section>',
            }),
          );
          const action = `@${verb}('${path}', { headers: {'X-Test':'abc', 'accept':'text/html'}${form ? ", contentType:'form'" : ''} })`;
          await mount(
            `<form ${form ? `data-on:submit="${action}"` : ''}>
        <input name="user" value="Renée"><input name="omit" value="no" disabled>
        <input type="checkbox" name="absent"><input name="tag" value="one">
        <input type="checkbox" name="tag" checked value="two"><input value="unnamed">
        <button ${form ? 'name="save" value="yes"' : `type="button" data-on:click="${action}"`}><span>Send</span></button>
        </form><section id="result"></section>`,
            { clicks: 0, user: '東京', _local: 'omit' },
          );
          const sent = page.waitForRequest('**/record?*');
          await page.locator('span').click();
          const req = await sent;
          expect(req.method()).toBe(verb.toUpperCase());
          expect(req.headers()).toMatchObject({ 'x-test': 'abc', accept: 'text/html', 'sigmx-request': 'true' });
          const url = new URL(req.url());
          expect(url.searchParams.get('keep')).toBe('1');
          url.searchParams.delete('keep');
          const query = verb === 'get' || verb === 'delete';
          if (query) expect(req.postData()).toBeNull();
          else {
            expect(url.search).toBe('');
            expect(req.headers()['content-type']).toContain(
              form ? 'application/x-www-form-urlencoded' : 'application/json',
            );
          }
          if (form)
            expect([...(query ? url.searchParams : new URLSearchParams(req.postData()))]).toEqual([
              ['user', 'Renée'],
              ['tag', 'one'],
              ['tag', 'two'],
              ['save', 'yes'],
            ]);
          else
            expect(query ? JSON.parse(url.searchParams.get('sigmx')) : req.postDataJSON()).toEqual({
              user: '東京',
              clicks: 0,
            });
          await page.getByText('New').click();
          expect(await page.evaluate(() => window.app.$.clicks)).toBe(1);
        });
      }
    }

    for (const status of [200, 204, 304, 400, 404, 422, 500]) {
      test(`HTTP ${status} has the expected patch and fetch lifecycle`, async ({ page, mount }) => {
        // WebKit cannot fulfill a 304 through Playwright routing. Use its native Response constructor.
        if (status === 304)
          await page.evaluate(() => {
            window.fetch = async () => new Response(null, { status: 304 });
          });
        else
          await page.route('**/result?*', (route) =>
            route.fulfill({
              status,
              contentType: 'text/html',
              body: status === 204 ? '' : '<output id="out">new</output>',
            }),
          );
        await mount(
          `<button data-indicator:busy data-on:click="@get('/result')">Send</button><output id="out">old</output>`,
        );
        await page.evaluate(() => {
          window.events = [];
          document.addEventListener('sigmx-fetch', ({ detail }) =>
            window.events.push([detail.type, detail.status, window.app.$.busy]),
          );
        });
        await page.locator('button').click();
        await page.waitForFunction(() => window.events.at(-1)?.[0] === 'finished');
        const events = await page.evaluate(() => window.events);
        expect(events.map(([type]) => type)).toEqual(
          status >= 400 ? ['started', 'error', 'finished'] : ['started', 'finished'],
        );
        expect(events[0][2]).toBe(true);
        expect(events.at(-1).slice(1)).toEqual([status, false]);
        await expect(page.locator('output')).toHaveText(status === 200 ? 'new' : 'old');
      });
    }

    // htmx hx-swap, hx-target, hx-swap-oob.
    for (const [mode, expected] of [
      ['outer', 'ANZ'],
      ['replace', 'ANZ'],
      ['inner', 'ANZ'],
      ['before', 'ANBZ'],
      ['after', 'ABNZ'],
      ['prepend', 'ANBZ'],
      ['append', 'ABNZ'],
      ['remove', 'AZ'],
    ]) {
      for (const empty of [false, true]) {
        test(`${mode} patches two ${empty ? 'empty' : 'populated'} targets independently`, async ({ page, mount }) => {
          await page.route('**/swap?*', (route) =>
            route.fulfill({
              contentType: 'text/html',
              headers: { 'Sigmx-Mode': mode, 'Sigmx-Selector': '.slot' },
              body: '<b data-on:click="$n++">N</b>',
            }),
          );
          await mount(
            `<button data-on:click="@get('/swap')">Go</button>${`<article>A<div class="slot">${empty ? '' : 'B'}</div>Z</article>`.repeat(2)}`,
            { n: 0 },
          );
          await page.locator('button').click();
          const text = empty ? expected.replace('B', '') : expected;
          await expect(page.locator('article')).toHaveText([text, text]);
          const inside = ['inner', 'append', 'prepend'].includes(mode);
          await expect(page.locator('.slot b')).toHaveCount(inside ? 2 : 0);
          await expect(page.locator('.slot')).toHaveCount(['outer', 'replace', 'remove'].includes(mode) ? 0 : 2);
          if (mode !== 'remove') {
            await page.locator('b').first().click();
            await page.locator('b').last().click();
            expect(await page.evaluate(() => window.app.$.n)).toBe(2);
          }
        });
      }
    }

    for (const accepted of [false, true]) {
      test(`confirmation ${accepted ? 'allows' : 'cancels'} a delete`, async ({ page, mount }) => {
        await mount(`<button data-on:click="@confirm('Remove item?') && @delete('/item')">Delete</button>`);
        const messages = [];
        page.on('dialog', async (dialog) => {
          messages.push([dialog.type(), dialog.message()]);
          if (accepted) await dialog.accept();
          else await dialog.dismiss();
        });
        const calls = await page.locator('button').evaluate(async (button) => {
          const calls = [];
          window.fetch = async (url, init) => {
            calls.push([new URL(url).pathname, init.method]);
            return new Response(null, { status: 204 });
          };
          button.click();
          await Promise.resolve();
          return calls;
        });
        expect(messages).toEqual([['confirm', 'Remove item?']]);
        expect(calls).toEqual(accepted ? [['/item', 'DELETE']] : []);
      });
    }
  });
}
