import { appendFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('repeated mount, replacement and teardown release handlers and detached nodes', async ({
  page,
  browserName,
}, info) => {
  const cycles = Number(process.env.SIGMX_BROWSER_CYCLES ?? 500);
  expect(Number.isSafeInteger(cycles) && cycles > 0).toBe(true);
  const seconds = Number(process.env.SIGMX_SOAK_SECONDS ?? 0);
  expect(Number.isSafeInteger(seconds) && seconds >= 0).toBe(true);
  test.setTimeout(60000 + cycles * 10 + seconds * 1100);
  const bundles = ['sigmx.standalone.js', 'sigmx.standalone.all.js'];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route('**/endurance.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }),
  );
  await page.goto('/endurance.html');
  // Standalones auto-mount on the document. Keep each in its own browsing context.
  for (const file of bundles) {
    await page.evaluate((file) => {
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.name = file;
      frame.srcdoc = `<!doctype html><main></main><script type="module" src="/dist/${file}"></script>`;
      const loaded = new Promise((resolve) => frame.addEventListener('load', () => resolve(), { once: true }));
      document.body.append(frame);
      return loaded;
    }, file);
  }
  await page.evaluate(async () => {
    const { createSigmx, createStore } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const { morph } = await import('/dist/plugins/index.js');
    const root = document.querySelector('main');
    const store = createStore();
    const $ = store.$;
    $.count = 0;
    // All three callbacks are scheduled and cancelled within the same task.
    // Preserve the native scheduler so a missed cancellation still fires.
    const delay = window.setTimeout.bind(window);
    const pending = [
      ['setTimeout', 'clearTimeout'],
      ['setInterval', 'clearInterval'],
      ['requestAnimationFrame', 'cancelAnimationFrame'],
    ].map(([schedule, cancel]) => {
      const ids = new Set();
      const start = window[schedule].bind(window);
      const stop = window[cancel].bind(window);
      window[schedule] = (...args) => {
        const id = start(...args);
        ids.add(id);
        return id;
      };
      window[cancel] = (id) => {
        ids.delete(id);
        stop(id);
      };
      return ids;
    });
    // Keep a second runtime mounted across all batches. Destroying it on every pass
    // would hide references retained by a long-lived page between server updates.
    const persistent = createSigmx({
      plugins: all,
      autoStart: false,
      onError: (e) => {
        throw e;
      },
    });
    const panel = document.createElement('aside');
    document.body.append(panel);
    persistent.apply(panel);
    const state = persistent.$;
    let patches = 0;
    persistent.store.onPatch(() => patches++);
    window.bundleBatches = {};
    const shipped = [...document.querySelectorAll('iframe')].map(({ contentWindow: win, name }) => {
      const { $, runtime } = win.sigmx;
      let batches = 0;
      let previous;
      $.count = 0;
      const patch = (elements) => runtime.handle('patch-elements', { selector: 'main', mode: 'inner', elements });
      return async () => {
        if ($.code !== previous) throw new Error(`${name} published a stale reset after batch ${batches}`);
        batches++;
        const markup =
          '<form data-boost><input data-bind:code data-mask="99-99"><button type="button" data-on:click="$count++">Add</button><output data-text="$count"></output></form><dialog>Confirm</dialog>';
        patch(markup);
        await Promise.resolve();
        const field = win.document.querySelector('input');
        const button = win.document.querySelector('button');
        const output = win.document.querySelector('output');
        field.value = String(batches % 10000).padStart(4, '0');
        const formatted = `${field.value.slice(0, 2)}-${field.value.slice(2)}`;
        field.dispatchEvent(new win.Event('input', { bubbles: true }));
        const dialog = win.document.querySelector('dialog');
        dialog.showModal();
        patch(markup.replace('<input ', '<input required '));
        if (!dialog.isConnected || dialog.open || dialog.matches(':modal'))
          throw new Error(`${name} left a modal blocking the page in batch ${batches}`);
        button.click();
        if (
          !field.isConnected ||
          !field.required ||
          field.value !== formatted ||
          $.code !== formatted ||
          output.value !== String(batches)
        )
          throw new Error(`${name} lost the field or its binding in batch ${batches}`);
        field.form.reset();
        patch('');
        await Promise.resolve();
        button.click();
        if (field.isConnected || $.count !== batches || $.code !== formatted)
          throw new Error(`${name} retained a detached handler in batch ${batches}`);
        previous = formatted;
        window.bundleBatches[name] = batches;
      };
    });
    window.cycle = async (n) => {
      for (const exercise of shipped) await exercise();
      const start = performance.now();
      for (let i = 0; i < n; i++) {
        const previous = state.rows;
        const value = $.count;
        state.rows = [{ value }];
        panel.innerHTML = '<output data-text="$rows[0].value"></output>';
        await Promise.resolve();
        const output = panel.firstChild;
        const baseline = patches;
        if (previous) previous[0].value++;
        state.rows[0].value++;
        if (patches !== baseline + 1 || output.textContent !== String(value + 1))
          throw new Error('stale array published a patch or live row failed to render');
        panel.replaceChildren();
        await Promise.resolve();
        state.rows[0].value++;
        if (output.textContent !== String(value + 1)) throw new Error('retired row kept rendering');

        const app = createSigmx({
          store,
          plugins: all,
          autoStart: false,
          onError: (e) => {
            throw e;
          },
        });
        const item = document.createElement('section');
        item.innerHTML =
          '<button data-on:click__document="$count++" data-on:click__debounce.1s="$count++" data-on-interval="$count++" data-on-raf="$count++">Add</button><form data-boost><input data-bind:draft><input data-bind:note></form><output data-text="$count"></output>';
        root.append(item);
        app.apply(root);
        const before = $.count;
        item.firstChild.click();
        if (pending.some((ids) => ids.size !== 1)) throw new Error('missing or duplicate scheduled callback');
        if ($.count !== before + 1 || item.lastChild.textContent !== String($.count))
          throw new Error('duplicate or stale handler');
        // Reset schedules one batch for the whole form. Replacement must cancel
        // it before the browser gets another task, even during a long burst.
        item.querySelector('form').reset();
        if (pending[0].size !== 2) throw new Error('expected one additional reset timer');
        const next = document.createElement('main');
        next.innerHTML = '<article><output data-text="$count"></output></article>';
        morph(root, next);
        await Promise.resolve();
        if (pending.some((ids) => ids.size)) throw new Error('scheduled callback survived removal');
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
    // Run batches back to back, yielding to browser tasks after each one.
    // Cap the time credited to a batch so sleep cannot satisfy the stress target.
    window.sample = async (ms) => {
      const times = [];
      while (ms > 0) {
        const start = performance.now();
        times.push(await window.cycle(100));
        await new Promise((resolve) => delay(resolve, 0));
        ms -= Math.min(1000, performance.now() - start);
      }
      return times;
    };
    await window.cycle(50);
  });
  const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
  const counters = async () => {
    await session.send('HeapProfiler.collectGarbage');
    const dom = await session.send('Memory.getDOMCounters');
    const { usedSize } = await session.send('Runtime.getHeapUsage');
    return { ...dom, heapBytes: usedSize };
  };
  const before = session && (await counters());
  const times = [];
  for (let i = 0; i < cycles; i += 100)
    times.push(await page.evaluate((n) => window.cycle(n), Math.min(100, cycles - i)));
  const samples = [];
  const burst = times.length;
  const start = performance.now();
  let completed = cycles;
  let stressSeconds = 0;
  do {
    const count = Math.min(10, seconds - stressSeconds);
    if (count) {
      const batch = await page.evaluate((n) => window.sample(n), count * 1000);
      expect(batch.length).toBeGreaterThanOrEqual(count);
      times.push(...batch);
      completed += batch.length * 100;
      stressSeconds += count;
    }
    const elapsed = Math.round(performance.now() - start);
    const overrunMs = elapsed - (samples.at(-1)?.elapsed ?? 0) - count * 1000;
    const after = session && (await counters());
    const bundleBatches = await page.evaluate(() => window.bundleBatches);
    // Include the warm-up batch in each standalone's count.
    for (const file of bundles) expect(bundleBatches[file]).toBe(1 + times.length);
    samples.push({ elapsed, completed, overrunMs, after, bundleBatches });
    if (seconds) console.log(browserName, samples.at(-1));
    if (session) {
      expect(after.documents).toBeLessThanOrEqual(before.documents);
      expect(after.jsEventListeners).toBeLessThanOrEqual(before.jsEventListeners);
      expect(after.nodes).toBeLessThanOrEqual(before.nodes + 5);
    }
    expect(errors).toEqual([]);
  } while (stressSeconds < seconds);
  expect(completed).toBe(cycles + (times.length - burst) * 100);
  // Keep the burst out of stress measurements. Sort only copies so the attachment
  // retains the original time series, including stalls inside a quarter.
  const comparable = seconds ? times.slice(burst) : times;
  const quarters = (values) => {
    const count = Math.min(4, values.length);
    return Array.from({ length: count }, (_, i) => {
      const part = values.slice((i * values.length) / count, ((i + 1) * values.length) / count).sort((a, b) => a - b);
      const middle = Math.floor(part.length / 2);
      return (part[middle] + part[Math.floor((part.length - 1) / 2)]) / 2;
    });
  };
  const cycleMs = quarters(comparable);
  const heapBytes = session ? quarters(samples.map((s) => s.after.heapBytes)) : null;
  const first = cycleMs[0];
  const last = cycleMs.at(-1);
  const elapsedMs = samples.at(-1).elapsed;
  const totalOverrunMs = elapsedMs - stressSeconds * 1000;
  const maxOverrunMs = Math.max(...samples.map((s) => s.overrunMs));
  const summary = {
    completed,
    stressSeconds,
    elapsedMs,
    totalOverrunMs,
    maxOverrunMs,
    before,
    after: samples.at(-1).after,
    first,
    last,
    burst,
    cycleMs,
    heapBytes,
  };
  console.log(browserName, summary);
  if (process.env.GITHUB_STEP_SUMMARY && seconds >= 120) {
    const row = (label, values) =>
      `| ${label} | ${values.map((v) => v.toFixed(3)).join(' | ')} | ${values[0] ? `${((values[3] / values[0] - 1) * 100).toFixed(1)}%` : 'n/a'} |\n`;
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### ${browserName} endurance\n\n${completed} cycles. After the initial burst, ` +
        `the ${stressSeconds} s stress phase took ${(elapsedMs / 1000).toFixed(3)} s. ` +
        `Sampling overrun totaled ${totalOverrunMs} ms, with a maximum of ${maxOverrunMs} ms.\n\n` +
        '| Stress median | Q1 | Q2 | Q3 | Q4 | Change from Q1 to Q4 |\n|---|---:|---:|---:|---:|---:|\n' +
        row('ms per cycle', cycleMs) +
        (heapBytes
          ? row(
              'Post-GC heap (MiB)',
              heapBytes.map((bytes) => bytes / 1048576),
            )
          : '') +
        '\n',
    );
  }
  await info.attach('mount cycles', {
    contentType: 'application/json',
    body: JSON.stringify({ ...summary, samples, msPerCycle: times }),
  });
});

test('observer batches initialize only the final live directives', async ({ page }) => {
  await page.route('**/batch.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }),
  );
  await page.goto('/batch.html');
  const result = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const app = createSigmx({ autoStart: false, plugins: all });
    const root = document.querySelector('main');
    app.$.calls = 0;
    app.$.body = '<p data-init="$calls++"></p>';
    root.innerHTML = '<div data-html="$body"><i data-init="$calls+=1000"></i></div>';
    app.apply(root);
    const temporary = document.createElement('p');
    temporary.setAttribute('data-init', '$calls+=100');
    root.append(temporary);
    temporary.remove();
    const live = document.createElement('p');
    root.append(live);
    live.setAttribute('data-init', '$calls+=100');
    live.setAttribute('data-init', '$calls+=10');
    await Promise.resolve();
    const first = app.$.calls;
    live.setAttribute('data-init', '$calls+=10');
    await Promise.resolve();
    const second = app.$.calls;
    app.destroy();
    return [first, second];
  });
  expect(result).toEqual([11, 11]);
});
