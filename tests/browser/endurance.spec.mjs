import { expect, test } from '@playwright/test';

test('repeated mount, replacement and teardown release handlers and detached nodes', async ({
  page,
  browserName,
}, info) => {
  const cycles = Number(process.env.SIGMX_BROWSER_CYCLES ?? 500);
  expect(Number.isSafeInteger(cycles) && cycles > 0).toBe(true);
  test.setTimeout(60000 + cycles * 10);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/endurance.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }),
  );
  await page.goto('/endurance.html');
  await page.evaluate(async () => {
    const { createSigmx, createStore } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const { morph } = await import('/dist/plugins/index.js');
    const root = document.querySelector('main');
    const store = createStore();
    const $ = store.$;
    $.count = 0;
    window.cycle = async (n) => {
      const start = performance.now();
      for (let i = 0; i < n; i++) {
        const app = createSigmx({
          store,
          plugins: all,
          autoStart: false,
          onError: (e) => {
            throw e;
          },
        });
        const item = document.createElement('section');
        item.innerHTML = '<button data-on:click__document="$count++">Add</button><output data-text="$count"></output>';
        root.append(item);
        app.apply(root);
        const before = $.count;
        item.firstChild.click();
        if ($.count !== before + 1 || item.lastChild.textContent !== String($.count))
          throw new Error('duplicate or stale handler');
        const next = document.createElement('main');
        next.innerHTML = '<article><output data-text="$count"></output></article>';
        morph(root, next);
        await Promise.resolve();
        document.dispatchEvent(new MouseEvent('click'));
        if ($.count !== before + 1) throw new Error('detached handler ran');
        $.count++;
        if (root.textContent !== String($.count) || item.lastChild.textContent !== String(before + 1))
          throw new Error('stale subscription');
        app.destroy();
        root.replaceChildren();
        await Promise.resolve();
      }
      return (performance.now() - start) / n;
    };
    await window.cycle(50);
  });
  const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  const counters = async () => {
    await session.send('HeapProfiler.collectGarbage');
    return session.send('Memory.getDOMCounters');
  };
  const before = session && (await counters());
  const times = [];
  for (let i = 0; i < cycles; i += 100)
    times.push(await page.evaluate((n) => window.cycle(n), Math.min(100, cycles - i)));
  const after = session && (await counters());
  await info.attach('mount cycles', {
    contentType: 'application/json',
    body: JSON.stringify({ cycles, before, after, msPerCycle: times }),
  });
  console.log(browserName, cycles, before, after);
  if (session) {
    expect(after.jsEventListeners).toBeLessThanOrEqual(before.jsEventListeners);
    expect(after.nodes).toBeLessThanOrEqual(before.nodes + 5);
  }
  expect(errors).toEqual([]);
});
