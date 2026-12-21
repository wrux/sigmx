import { expect, test } from './fixture.mjs';

// Alpine x-ignore, deferred trees and mutation processing. Releasing data-ignore starts a fresh scan.
for (const change of ['append', 'edit', 'move', 'remove', 'nested']) {
  test(`ignored subtree handles ${change} while another subtree stays live`, async ({ page, mount }) => {
    await mount(
      '<aside data-ignore><div><i data-init="$n++"></i></div></aside><button data-on:click="$clicks++"></button>',
      { n: 0, clicks: 0 },
    );
    const states = await page.evaluate(async (change) => {
      const aside = document.querySelector('aside');
      const child = aside.querySelector('i');
      const div = aside.querySelector('div');
      if (change === 'append') div.append(child.cloneNode(true));
      if (change === 'edit') child.setAttribute('data-init', '$n+=3');
      if (change === 'move') aside.append(child);
      if (change === 'remove') child.remove();
      if (change === 'nested') div.setAttribute('data-ignore', '');
      await Promise.resolve();
      document.querySelector('button').click();
      const before = window.app.$.n;
      aside.removeAttribute('data-ignore');
      await Promise.resolve();
      const after = window.app.$.n;
      div.removeAttribute('data-ignore');
      await Promise.resolve();
      window.app.apply();
      return [before, after, window.app.$.n, window.app.$.clicks];
    }, change);
    const total = { append: 2, edit: 3, move: 1, remove: 0, nested: 1 }[change];
    expect(states).toEqual([0, change === 'nested' ? 0 : total, total, 1]);
  });
}

for (const [directive, expr, fire] of [
  ['text', 'missingIdentifier', false],
  ['html', 'notDefined.value', false],
  ['class', '{active:missingFlag}', false],
  ['init', 'if (', false],
  ['effect', 'bad +', false],
  ['on:click', 'throw new Error("oops")', true],
  ['on:click', 'Promise.reject(new Error("late"))', true],
  ['on:click', '@notRegistered()', true],
  ['init', 'Promise.reject(new Error("async"))', false],
]) {
  test(`an error in ${directive} (${expr}) is reported once without disabling siblings`, async ({ page, mount }) => {
    const attr = `data-${directive}`;
    await mount(`<button ${attr}='${expr}'>Bad</button><button data-on:click="$ok++">Good</button>`, { ok: 0 });
    if (fire) await page.locator('button').first().click();
    await page.locator('button').last().click();
    const state = await page.evaluate(() => [window.failures.splice(0).map(([key]) => key), window.app.$.ok]);
    expect(state).toEqual([[attr], 1]);
  });
}

for (const end of ['delete', 'ignore', 'replace', 'destroy']) {
  test(`late plugin registration and ${end} release a listener and its reactive dependencies`, async ({
    page,
    mount,
  }) => {
    await mount('<div data-observe="$n"></div>', { n: 1 });
    const result = await page.evaluate(async (end) => {
      const { attribute, action, handler } = await import('/dist/kernel/index.js');
      const { app } = window;
      const node = document.querySelector('div');
      const calls = [];
      app.use(
        action({ name: 'sum', call: ({ store }, v) => store.set('n', store.get('n') + v) }),
        handler({ name: 'result', handle: (runtime, { value }) => runtime.store.set('n', value) }),
        attribute({
          name: 'observe',
          mount(ctx) {
            ctx.effect(() => calls.push(ctx.evaluate()));
            ctx.listen(document, 'ping', () => calls.push('ping'));
            return () => calls.push('off');
          },
        }),
      );
      app.apply();
      app.runtime.handle('sigmx-result', { value: 2 });
      node.setAttribute('data-on:click', '@sum(3)');
      await Promise.resolve();
      node.click();
      document.dispatchEvent(new Event('ping'));
      if (end === 'delete') node.removeAttribute('data-observe');
      if (end === 'ignore') node.setAttribute('data-ignore', '');
      if (end === 'replace') node.replaceWith(document.createElement('p'));
      if (end === 'destroy') app.destroy();
      await Promise.resolve();
      app.$.n++;
      document.dispatchEvent(new Event('ping'));
      return calls;
    }, end);
    expect(result).toEqual([1, 2, 5, 'ping', 'off']);
  });
}

for (const [path, expected] of [
  ['profile', 2],
  ['profile.name', 1],
  ['profile.items', 1],
  ['other', 0],
]) {
  test(`a watcher for ${path} receives only matching batches and stops on removal`, async ({ page, mount }) => {
    await mount(`<p data-on-signal-patch:${path}="$calls++"></p>`, { calls: 0, profile: { name: 'a', items: [1] } });
    const count = await page.evaluate(async () => {
      const { batch } = await import('/dist/kernel/index.js');
      const { $ } = window.app;
      batch(() => {
        $.profile.name = 'b';
        $.profile.name = 'c';
      });
      $.profile.items.push(2);
      document.querySelector('p').remove();
      await Promise.resolve();
      $.profile.name = 'late';
      return $.calls;
    });
    expect(count).toBe(expected);
  });
}

for (const value of [false, 0, '', '你好']) {
  test(`a signal default does not replace ${JSON.stringify(value)} during reinsertion`, async ({ page, mount }) => {
    await mount('<div data-signals:user.name__ifmissing="42"><span data-text="$user.name"></span></div>', {
      user: { name: value },
    });
    const result = await page.evaluate(async () => {
      const el = document.querySelector('div');
      el.remove();
      await Promise.resolve();
      document.body.append(el);
      await Promise.resolve();
      return [window.app.$.user.name, el.textContent];
    });
    expect(result).toEqual([value, String(value)]);
  });
}
