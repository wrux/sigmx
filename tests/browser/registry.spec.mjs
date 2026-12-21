import { expect, test } from '@playwright/test';
import { accessibleNodes, expectAnnouncement } from '../accessibility.mjs';

test.beforeEach(async ({ page }) => {
  await page.route('**/registry.html', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="en" style="--scroll-lock-gap: 7px">
        <title>Registry</title>
        <script type="importmap">{"imports":{"sigmx":"/dist/kernel/index.js"}}</script>
        <main>
          <button data-dialog-open="details">Details</button>
          <dialog id="details" data-dialog data-scroll-lock aria-labelledby="heading">
            <h2 id="heading">Details</h2>
            <button autofocus data-dialog-close>Close</button>
            <div data-dialog-body>Loading</div>
          </dialog>
          <div data-disclosure="arrows"><button aria-controls="panel" aria-expanded="false">Menu</button></div>
          <div id="panel"><button>First</button><button>Last</button></div>
        </main></html>`,
    }),
  );
  await page.goto('/registry.html');
  await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { dialog } = await import('/dist/registry/dialog.js');
    const { disclosure } = await import('/dist/registry/disclosure.js');
    const { scrollLock } = await import('/dist/registry/scroll-lock.js');
    window.app = createSigmx({ plugins: [dialog, disclosure, scrollLock] });
  });
});

test('morphing a modal closed releases the page and allows reopening', async ({ page }) => {
  const opener = page.locator('[data-dialog-open="details"]');
  const dialog = page.locator('#details');
  await opener.press('Enter');
  await expect(page.locator('#details:modal')).toBeVisible();
  await dialog.evaluate(async (el) => {
    const { morph } = await import('/dist/plugins/index.js');
    const closed = el.cloneNode(true);
    closed.removeAttribute('open');
    closed.querySelector('h2').textContent = 'Updated details';
    morph(el, closed);
  });
  await expect(dialog).toBeHidden();
  await expect(page.locator(':modal')).toHaveCount(0);
  await expect(opener).toBeFocused({ timeout: 1500 });
  await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
  await opener.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Updated details' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('Escape returns focus to the opener and restores the page scroll styles', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Details' });
  await opener.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Details' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('overflow', 'visible');
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--scroll-lock-gap'))).toBe('7px');
});

test('a queued close event cannot reset a reopened dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'Details' }).press('Enter');
  await page.evaluate(async () => {
    const dialog = document.querySelector('dialog');
    const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    dialog.close();
    document.querySelector('[data-dialog-open]').click();
    dialog.querySelector('[data-dialog-body]').textContent = '新しい内容';
    await closed;
  });
  await expect(page.getByRole('dialog')).toContainText('新しい内容');
  await page.getByRole('button', { name: 'Close' }).press('Enter');
  await expect(page.locator('[data-dialog-body]')).toHaveText('Loading');
});

for (const action of ['escape', 'unmount', 'new direction', 'manual focus']) {
  test(`an opening disclosure cannot steal focus after ${action}`, async ({ page }) => {
    const focused = await page.evaluate(async (action) => {
      const trigger = document.querySelector('[aria-controls]');
      trigger.focus();
      const press = (key) => trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      press('ArrowDown');
      if (action === 'unmount') window.app.destroy();
      else if (action === 'manual focus') document.querySelector('#panel button:last-child').focus();
      else press(action === 'escape' ? 'Escape' : 'ArrowUp');
      await new Promise(requestAnimationFrame);
      return document.activeElement.textContent;
    }, action);
    expect(focused).toBe(action === 'new direction' || action === 'manual focus' ? 'Last' : 'Menu');
  });
}

test('disclosure arrows skip unavailable items, including checked inputs hidden by CSS', async ({ page }) => {
  await page.locator('#panel').evaluate((panel) => {
    panel.innerHTML = `
      <div style="display:none"><input checked type="radio"></div>
      <button>First</button>
      <fieldset disabled><button tabindex="0">Unavailable</button></fieldset>
      <div style="visibility:hidden"><a href="/">Invisible</a></div>
      <button>Last</button>
      <details><summary>Extra</summary><button>Collapsed</button></details>`;
  });
  await page.getByRole('button', { name: 'Menu' }).press('ArrowDown');
  const first = page.getByRole('button', { name: 'First' });
  const last = page.getByRole('button', { name: 'Last' });
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(last).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(first).toBeFocused();
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
});

test('the focus option skips hidden headings and disabled controls', async ({ page }) => {
  await page.locator('[data-disclosure]').evaluate((root) => {
    root.setAttribute('data-disclosure', 'focus');
    document.getElementById('panel').innerHTML = `
      <h2 style="display:none">Hidden</h2>
      <input type="hidden"><button disabled>Unavailable</button>
      <input aria-label="Search">`;
  });
  await page.getByRole('button', { name: 'Menu' }).press('Enter');
  await expect(page.getByRole('textbox', { name: 'Search' })).toBeFocused();
});

test('an editable field keeps its own cursor keys inside an arrow menu', async ({ page }) => {
  await page.locator('#panel').evaluate((panel) => {
    panel.innerHTML = '<button>First</button><input aria-label="Filter" value="東京"><button>Last</button>';
  });
  // Home and End have platform-specific behaviour. Compare with the same native
  // input outside the disclosure in this browser, starting in the middle.
  await page.locator('main').evaluate((main) => {
    main.insertAdjacentHTML('beforeend', '<input aria-label="Reference" value="東京">');
  });
  const navigate = async (name) => {
    const field = page.getByRole('textbox', { name });
    const selections = [];
    for (const key of ['End', 'Home', 'ArrowUp', 'ArrowDown']) {
      await field.evaluate((input) => input.setSelectionRange(1, 1));
      await field.press(key);
      await expect(field).toBeFocused();
      selections.push(await field.evaluate((input) => [input.selectionStart, input.selectionEnd]));
    }
    return selections;
  };
  const native = await navigate('Reference');
  await page.getByRole('button', { name: 'Menu' }).press('Enter');
  expect(await navigate('Filter')).toEqual(native);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
});

test('closing a nested modal keeps the parent open, focused and scroll locked', async ({ page }) => {
  await page.getByRole('button', { name: 'Details' }).press('Enter');
  await page.locator('[data-dialog-body]').evaluate((body) => {
    body.innerHTML = `<button data-dialog-open="confirm">Delete</button>
      <dialog id="confirm" data-dialog data-scroll-lock aria-label="Confirm">
        <button data-dialog-close>Cancel</button>
      </dialog>`;
  });
  const opener = page.getByRole('button', { name: 'Delete' });
  await opener.press('Enter');
  await page.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(page.locator('#confirm')).toBeHidden();
  expect(await page.locator('#details').evaluate((el) => el.open)).toBe(true);
  await expect(opener).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
});

test('scroll lock restores independent overflow axes and inline priorities', async ({ page }) => {
  const styles = () =>
    page.evaluate(() => {
      const root = document.documentElement.style;
      return [
        root.overflowX,
        root.overflowY,
        root.getPropertyPriority('overflow-y'),
        document.body.style.paddingRight,
        document.body.style.getPropertyPriority('padding-right'),
      ];
    });
  await page.evaluate(() => {
    document.documentElement.style.cssText = 'overflow-x: clip; overflow-y: scroll !important';
    document.body.style.cssText = 'padding-right: 3px !important';
  });
  const before = await styles();
  await page.getByRole('button', { name: 'Details' }).press('Enter');
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
  await page.keyboard.press('Escape');
  await expect(page.locator('#details')).toBeHidden();
  expect(await styles()).toEqual(before);
});

test('focus moves to a non-editable error summary and preserves normal tab order', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { moveFocus } = await import('/dist/registry/focus.js');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<input aria-label="Name" id="previous"><h2 id="error" contenteditable="false">خطأ</h2><input aria-label="Email" id="next">',
    );
    const el = moveFocus('#error');
    return [el === document.activeElement, el.tabIndex];
  });
  expect(result).toEqual([true, -1]);
  await page.keyboard.press('Tab');
  await expect(page.locator('#next')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#previous')).toBeFocused();
});

for (const transition of ['stay open', 'open', 'close']) {
  test(`announcements reach the active live region while dialogs ${transition}`, async ({ page, browserName }) => {
    const message = 'تم الحفظ ✓';
    await page.evaluate(
      async ({ transition, message }) => {
        const { say } = await import('/dist/registry/announce.js');
        const dialog = document.querySelector('dialog');
        const status = '<div role="status" aria-live="polite" data-announce="polite"></div>';
        dialog.insertAdjacentHTML('beforeend', status);
        document.body.insertAdjacentHTML(transition === 'close' ? 'beforeend' : 'afterbegin', status);
        if (transition !== 'open') dialog.showModal();
        say(message);
        if (transition === 'open') dialog.showModal();
        if (transition === 'close') dialog.close();
      },
      { transition, message },
    );
    const modal = page.locator('dialog [role=status]');
    const layout = page.locator('body > [role=status]');
    await expect(transition === 'close' ? layout : modal).toHaveText(message);
    await expect(transition === 'close' ? modal : layout).toBeEmpty();
    if (browserName === 'chromium') expectAnnouncement(await accessibleNodes(page), 'status', 'polite', message);
  });
}

test('a nested modal gets its own live region and a newer message wins after close', async ({ page }) => {
  await page.evaluate(async () => {
    const { say } = await import('/dist/registry/announce.js');
    const parent = document.querySelector('dialog');
    parent.showModal();
    say('First', 'assertive');
    parent.insertAdjacentHTML('beforeend', '<dialog id="inner"><button>OK</button></dialog>');
    document.querySelector('#inner').showModal();
    say('保存済み');
    say('エラー', 'assertive');
  });
  await expect(page.locator('#inner > [role=alert]')).toHaveText('エラー');
  await expect(page.locator('#inner > [role=status]')).toHaveText('保存済み');
  await expect(page.locator('#details > [role=alert]')).toBeEmpty();
  await page.evaluate(async () => {
    const { say } = await import('/dist/registry/announce.js');
    say('stale', 'assertive');
    document.querySelector('#inner').close();
    say('แก้ไขแล้ว', 'assertive');
  });
  await expect(page.locator('#details > [role=alert]')).toHaveText('แก้ไขแล้ว');
  await expect(page.locator('#inner > [role=alert]')).toBeEmpty();
});

for (const direction of ['ltr', 'rtl']) {
  test(`scrollspy immediately centers the current link in a displaced ${direction} scroller with reduced motion`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const result = await page.evaluate(async (direction) => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { scrollspy } = await import('/dist/registry/scrollspy.js');
      const app = createSigmx({ autoStart: false, plugins: [scrollspy] });
      const root = document.createElement('div');
      document.body.append(root);
      const links = Array.from({ length: 7 }, (_, i) => `<a style="flex:none;width:100px" href="#s${i}">${i}</a>`).join(
        '',
      );
      const strip = 'display:flex;width:200px;overflow-x:auto;scroll-behavior:smooth;margin-left:125px';
      root.innerHTML = `<section style="position:absolute;top:0" id="s3"></section>
        <nav data-scrollspy dir="${direction}"><div style="${strip}">${links}</div></nav>
        <nav data-scrollspy dir="${direction}" style="${strip}">${links}</nav>`;
      app.apply(root);
      const offsets = () =>
        [...root.querySelectorAll('nav')].map((nav) => {
          const link = nav.querySelector('[aria-current]');
          const rect = link.getBoundingClientRect();
          const box = link.parentElement.getBoundingClientRect();
          return Math.round(rect.left + rect.width / 2 - box.left - box.width / 2);
        });
      const first = offsets();
      window.dispatchEvent(new Event('resize'));
      const second = offsets();
      app.destroy();
      return [first, second];
    }, direction);
    expect(result).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });
}

test('scrollspy follows server patches to sections and links without remounting the nav', async ({ page }) => {
  await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { scrollspy } = await import('/dist/registry/scrollspy.js');
    const { applyElements } = await import('/dist/plugins/index.js');
    const app = createSigmx({ autoStart: false, plugins: [scrollspy, applyElements] });
    const root = document.createElement('div');
    document.body.append(root);
    root.innerHTML = `<nav id="toc" data-scrollspy><a href="#first">A</a><a href="#第二">B</a></nav>
      <section id="first" style="position:absolute;top:0"></section>
      <section id="第二" style="position:absolute;top:100px"></section>`;
    window.nav = root.firstElementChild;
    app.apply(root);
    window.patch = (selector, mode, elements) => app.runtime.handle('patch-elements', { selector, mode, elements });
  });
  const current = page.locator('#toc [aria-current=location]');
  await expect(current).toHaveText(['A']);
  await page.evaluate(() => window.patch('#toc', 'inner', '<a href="#first">A</a><a href="#第二">B</a>'));
  await expect(current).toHaveText(['A']);
  await page.evaluate(() =>
    window.patch('#第二', 'replace', '<section id="第二" style="position:absolute;top:0"></section>'),
  );
  await expect(current).toHaveText(['B']);
  await page.evaluate(() => window.patch('#toc', 'inner', '<span><a href="#first">New</a></span>'));
  await expect(current).toHaveText(['New']);
  await page.evaluate(() => window.patch('#toc', 'inner', '<span><a href="#later">Later</a></span>'));
  await expect(current).toHaveCount(0);
  await page.evaluate(() => window.patch('#toc', 'after', '<section id="later"></section>'));
  await expect(current).toHaveText(['Later']);
  expect(await page.evaluate(() => window.nav === document.querySelector('#toc'))).toBe(true);
});

test('Escape dismisses an open disclosure before its containing modal', async ({ page }) => {
  await page.locator('[data-dialog-body]').evaluate((body) => {
    body.append(document.querySelector('[data-disclosure]'), document.querySelector('#panel'));
  });
  const opener = page.getByRole('button', { name: 'Details' });
  await opener.press('Enter');
  const menu = page.getByRole('button', { name: 'Menu' });
  await menu.press('ArrowDown');
  await expect(page.getByRole('button', { name: 'First' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('a control inside a disclosure can handle its own navigation and Escape', async ({ page }) => {
  const menu = page.getByRole('button', { name: 'Menu' });
  await menu.press('ArrowDown');
  const first = page.getByRole('button', { name: 'First' });
  await expect(first).toBeFocused();
  await first.evaluate((control) => control.addEventListener('keydown', (e) => e.preventDefault()));
  await page.keyboard.press('ArrowDown');
  await expect(first).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(first).toBeFocused();
});

test('removing an open dialog returns focus and allows a fresh modal opening after reinsertion', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Details' });
  await opener.press('Enter');
  const removed = await page.evaluate(async () => {
    const dialog = document.querySelector('dialog');
    dialog.querySelector('[data-dialog-body]').textContent = 'Previous result';
    dialog.remove();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const state = [dialog.open, document.activeElement.textContent.trim(), document.documentElement.style.overflow];
    document.querySelector('main').append(dialog);
    return state;
  });
  expect.soft(removed).toEqual([false, 'Details', '']);
  await opener.press('Enter');
  await expect(page.locator('dialog:modal')).toHaveCount(1, { timeout: 1000 });
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(page.locator('[data-dialog-body]')).toHaveText('Loading');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('destroying the app releases its modal and restores keyboard access', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Details' });
  await opener.press('Enter');
  await page.evaluate(() => {
    document.querySelector('dialog').after(document.createElement('input'));
    window.app.destroy();
  });
  await expect(page.locator('dialog')).toHaveJSProperty('open', false);
  await expect(opener).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('overflow', 'visible');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox')).toBeFocused();
});

test('removing a modal respects focus chosen by the update and leaves unrelated dialogs alone', async ({ page }) => {
  await page.getByRole('button', { name: 'Details' }).press('Enter');
  await page.evaluate(() => {
    document.querySelector('dialog').remove();
    document.querySelector('[aria-controls="panel"]').focus();
  });
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
  await page.evaluate(async () => {
    const external = document.createElement('dialog');
    external.setAttribute('data-dialog', '');
    external.textContent = 'External content';
    document.body.append(external);
    await Promise.resolve();
    external.showModal();
    window.app.destroy();
  });
  await expect(page.locator('dialog:modal')).toHaveText('External content');
});

test('dialog cleanup leaves a new external opening alone before the queued close event', async ({ page }) => {
  await page.getByRole('button', { name: 'Details' }).press('Enter');
  await page.evaluate(() => {
    const dialog = document.querySelector('dialog');
    dialog.close();
    dialog.showModal();
    dialog.querySelector('[data-dialog-body]').textContent = 'External result';
    window.app.destroy();
  });
  await expect(page.locator('dialog:modal')).toContainText('External result', { timeout: 1000 });
});

for (const event of ['beforetoggle', 'focusin']) {
  test(`dialog teardown during ${event} cannot leave an orphaned modal`, async ({ page }) => {
    const state = await page.evaluate((event) => {
      const dialog = document.querySelector('dialog');
      const opener = document.querySelector('[data-dialog-open]');
      opener.focus();
      let called = false;
      dialog.addEventListener(
        event,
        () => {
          called = true;
          window.app.destroy();
        },
        { once: true },
      );
      opener.click();
      return [called, dialog.open, document.activeElement === opener, document.documentElement.style.overflow];
    }, event);
    expect(state).toEqual([true, false, true, '']);
  });
}

test('dialog teardown preserves a new modal opened by the returning focus handler', async ({ page }) => {
  await page.getByRole('button', { name: 'Details' }).press('Enter');
  const result = await page.evaluate(() => {
    const dialog = document.querySelector('dialog');
    const body = dialog.querySelector('[data-dialog-body]');
    document.querySelector('[data-dialog-open]').addEventListener(
      'focus',
      () => {
        dialog.showModal();
        body.textContent = 'New owner';
      },
      { once: true },
    );
    window.app.destroy();
    return [dialog.matches(':modal'), body.textContent];
  });
  expect(result).toEqual([true, 'New owner']);
});

test('announcements follow the visible region when the layout changes mid-message', async ({ page }) => {
  const selection = await page.evaluate(async () => {
    const { say } = await import('/dist/registry/announce.js');
    document.body.insertAdjacentHTML(
      'beforeend',
      `
      <aside style="display:none"><div role="status" data-announce="polite">Desktop</div></aside>
      <div style="visibility:hidden" role="status" data-announce="polite">Hidden</div>
      <div aria-hidden="TRUE" role="status" data-announce="polite">Excluded</div>
      <div id="mobile" role="status" data-announce="polite">Mobile</div>
    `,
    );
    const chosen = say('บันทึกแล้ว');
    document.querySelector('#mobile').style.display = 'none';
    document.querySelector('aside').style.display = '';
    return chosen.id;
  });
  expect(selection).toBe('mobile');
  await expect(page.getByRole('status')).toHaveText('บันทึกแล้ว');
  await expect(page.locator('aside div')).toHaveText('บันทึกแล้ว');
  await expect(page.locator('#mobile')).toBeEmpty();
  await expect(page.locator('[data-announce]')).toHaveText(['บันทึกแล้ว', 'Hidden', 'Excluded', '']);
});

test('empty-region CSS does not multiply generated live regions during a burst', async ({ page }) => {
  await page.addStyleTag({ content: '[data-announce]:empty { display: none }' });
  await page.evaluate(async () => {
    const { say } = await import('/dist/registry/announce.js');
    for (let i = 0; i < 100; i++) say(`Saved ${i}`);
  });
  await expect(page.getByRole('status')).toHaveText('Saved 99');
  await expect(page.locator('[data-announce]')).toHaveCount(1);
});

test('a modal inside an inert page reuses one live region per priority', async ({ page, browserName }) => {
  const count = await page.evaluate(async () => {
    const { say } = await import('/dist/registry/announce.js');
    document.querySelector('main').inert = true;
    const dialog = document.querySelector('dialog');
    dialog.showModal();
    dialog.insertAdjacentHTML('beforeend', '<div inert><div role="status" data-announce="polite">Inactive</div></div>');
    for (let i = 1; i <= 50; i++) {
      say(`Saved ${i}`);
      say(`注意 ${i}`, 'assertive');
    }
    return dialog.querySelectorAll('[data-announce]').length;
  });
  expect(count).toBe(3);
  await expect(page.locator('dialog > [role=status]')).toHaveText('Saved 50');
  await expect(page.locator('dialog > [role=alert]')).toHaveText('注意 50');
  await expect(page.locator('dialog [inert] [role=status]')).toHaveText('Inactive');
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(page.locator('dialog [data-announce]')).toHaveCount(3);
  if (browserName === 'chromium') {
    const nodes = await accessibleNodes(page);
    expect(nodes.some((node) => node.name.value === 'Inactive')).toBe(false);
    expectAnnouncement(nodes, 'status', 'polite', 'Saved 50');
    expectAnnouncement(nodes, 'alert', 'assertive', '注意 50');
  }
});

for (const option of ['arrows', 'focus']) {
  test(`disclosure ${option} respects the modal boundary on an inert page`, async ({ page }) => {
    await page.evaluate((option) => {
      const dialog = document.querySelector('dialog');
      document.querySelector('main').inert = true;
      const menu = document.querySelector('[data-disclosure]');
      menu.setAttribute('data-disclosure', option);
      const panel = document.querySelector('#panel');
      panel.insertAdjacentHTML('afterbegin', '<div inert><button>Unavailable</button></div>');
      dialog.append(menu, panel);
      dialog.showModal();
    }, option);
    const trigger = page.getByRole('button', { name: 'Menu' });
    await trigger.press(option === 'arrows' ? 'ArrowDown' : 'Enter');
    await expect(page.getByRole('button', { name: 'First' })).toBeFocused({ timeout: 1000 });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}

for (const option of ['focus', 'arrows']) {
  for (const action of ['focus', 'destroy']) {
    test(`disclosure ${option} respects ${action} during the opening event`, async ({ page }) => {
      await page
        .locator('[data-disclosure]')
        .evaluate((root, option) => root.setAttribute('data-disclosure', option), option);
      const result = await page.evaluate(
        async ({ option, action }) => {
          const trigger = document.querySelector('[aria-controls]');
          trigger.focus();
          document.addEventListener(
            'disclosure-open',
            () => {
              if (action === 'destroy') window.app.destroy();
              else document.querySelector('#panel button:last-child').focus();
            },
            { once: true },
          );
          if (option === 'focus') trigger.click();
          else
            trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
          await new Promise(requestAnimationFrame);
          return document.activeElement.textContent;
        },
        { option, action },
      );
      expect(result).toBe(action === 'focus' ? 'Last' : 'Menu');
    });
  }
}

for (const mode of ['outer', 'replace', 'remove']) {
  test(`a server ${mode} during disclosure opening cancels focus when the panel closes`, async ({ page }) => {
    const result = await page.evaluate(async (mode) => {
      const { applyElements } = await import('/dist/plugins/index.js');
      window.app.use(applyElements);
      const trigger = document.querySelector('[aria-controls]');
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      window.app.runtime.handle('patch-elements', {
        mode,
        selector: '#panel',
        elements: mode === 'remove' ? '' : '<div id="panel"><button>Replacement</button></div>',
      });
      await new Promise(requestAnimationFrame);
      return [
        document.activeElement.textContent,
        trigger.getAttribute('aria-expanded'),
        trigger.parentNode.hasAttribute('data-open'),
      ];
    }, mode);
    expect(result).toEqual(['Menu', 'false', false]);
    if (mode === 'remove')
      await page
        .locator('main')
        .evaluate((main) => main.insertAdjacentHTML('beforeend', '<div id="panel"><button>Replacement</button></div>'));
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Replacement' })).toBeFocused();
    await expect(page.locator('#panel')).toHaveAttribute('data-open', '');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
  });
}

for (const transition of ['stay open', 'open', 'close']) {
  test(`live updates follow a modal inside open shadow roots as dialogs ${transition}`, async ({
    page,
    browserName,
  }) => {
    const message = 'บันทึกแล้ว ✓';
    await page.evaluate(
      async ({ transition, message }) => {
        const { say } = await import('/dist/registry/announce.js');
        const parent = document.querySelector('#details');
        parent.insertAdjacentHTML(
          'beforeend',
          '<div role="status" data-announce="polite"></div><section id="host"></section>',
        );
        const shadow = document.querySelector('#host').attachShadow({ mode: 'open' });
        shadow.innerHTML = '<section></section>';
        const inner = shadow.firstChild.attachShadow({ mode: 'open' });
        inner.innerHTML =
          '<dialog id="editor"><section></section><div role="status" data-announce="polite"></div></dialog>';
        const modal = inner.firstChild;
        modal.firstChild.attachShadow({ mode: 'open' }).innerHTML = '<input aria-label="Name">';
        const open = () => {
          modal.showModal();
          // Browsers differ on whether showModal focuses a nested shadow input.
          modal.firstChild.shadowRoot.firstChild.focus();
        };
        parent.showModal();
        if (transition !== 'open') open();
        say(message);
        if (transition === 'open') open();
        if (transition === 'close') modal.close();
      },
      { transition, message },
    );
    const parent = page.locator('#details > [role=status]');
    const inner = page.locator('#editor > [role=status]');
    await expect(transition === 'close' ? parent : inner).toHaveText(message, { timeout: 1000 });
    await expect(transition === 'close' ? inner : parent).toBeEmpty();
    if (transition !== 'close') await expect(page.getByLabel('Name')).toBeFocused();
    if (browserName === 'chromium') expectAnnouncement(await accessibleNodes(page), 'status', 'polite', message);
  });
}

for (const transfer of [false, true]) {
  test(`a pointer-opened dialog ${transfer ? 'respects an explicit focus transfer' : 'restores its opener'} on close`, async ({
    page,
  }) => {
    const opener = page.getByRole('button', { name: 'Details' });
    await opener.click();
    await expect(page.locator('dialog')).toBeVisible();
    await page.evaluate(async (transfer) => {
      const dialog = document.querySelector('dialog');
      const closed = new Promise((resolve) => dialog.addEventListener('close', () => resolve(), { once: true }));
      dialog.close();
      if (transfer) document.querySelector('[aria-controls="panel"]').focus();
      await closed;
    }, transfer);
    await expect(transfer ? page.getByRole('button', { name: 'Menu' }) : opener).toBeFocused();
  });
}
