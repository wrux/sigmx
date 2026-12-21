import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/list.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }),
  );
  await page.goto('/list.html');
  await page.evaluate(async () => {
    const { morph } = await import('/dist/plugins/index.js');
    const list = document.querySelector('main');
    window.rows = (shift = 0) => {
      const next = document.createElement('main');
      next.innerHTML = Array.from({ length: 500 }, (_, i) => {
        const id = (i + shift) % 500;
        return `<div id="row-${id}"><span>Item ${id}</span></div>`;
      }).join('');
      return next;
    };
    window.patch = (next) => morph(list, next);
    window.patch(window.rows());
  });
});

test('replaying 500 rows writes nothing and one text change touches only its text node', async ({ page }) => {
  const result = await page.evaluate(() => {
    const observer = new MutationObserver(() => {});
    observer.observe(document.querySelector('main'), {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    const next = window.rows();
    window.patch(next);
    const replay = observer.takeRecords().length;
    next.querySelector('#row-249 span').textContent = 'New';
    window.patch(next);
    const writes = observer.takeRecords().map((r) => [r.type, r.target.textContent]);
    observer.disconnect();
    return { replay, writes };
  });
  expect(result).toEqual({ replay: 0, writes: [['characterData', 'New']] });
});

test('rotating a list reuses rows without forcing layout for every move', async ({ page, browserName }, info) => {
  // Chromium exposes layout counts. Check identity and order in every engine.
  const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  await session?.send('Performance.enable');
  const layouts = async () =>
    session ? (await session.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value : 0;
  const before = await layouts();
  const result = await page.evaluate(() => {
    const list = document.querySelector('main');
    const originals = [...list.children];
    const a = window.rows(50);
    const b = window.rows();
    const times = [];
    for (let i = 0; i < 8; i++) {
      const start = performance.now();
      window.patch(i % 2 ? b : a);
      times.push(performance.now() - start);
      if (![...list.children].every((row, j) => row === originals[(j + (i % 2 ? 0 : 50)) % 500]))
        throw Error('row identity or order changed');
    }
    return times.slice(1).sort((a, b) => a - b)[3];
  });
  const count = (await layouts()) - before;
  console.log(
    `500-row rotation (${browserName}): median ${result.toFixed(2)} ms${session ? `, ${count} layout passes in 8 rotations` : ''}`,
  );
  await info.attach('500-row rotation', {
    body: JSON.stringify({ medianMs: result, layouts: session ? count : null }),
    contentType: 'application/json',
  });
  if (session) expect(count, 'layout passes across eight rotations').toBeLessThan(32);
});

test('reordering unkeyed siblings preserves a scrolled panel', async ({ page }) => {
  const result = await page.evaluate(() => {
    const list = document.querySelector('main');
    const panel = '<section style="height:40px;overflow:auto"><div style="height:400px"></div></section>';
    list.innerHTML = `<aside></aside>${panel}`;
    const original = list.lastElementChild;
    original.scrollTop = 70;
    const next = document.createElement('main');
    next.innerHTML = `${panel}<aside></aside>`;
    window.patch(next);
    return [original === list.firstElementChild, original.scrollTop];
  });
  expect(result).toEqual([true, 70]);
});
