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

// A move appears as a removal and an addition. Count affected rows, not records,
// since engines can combine several rows in a single mutation record.
for (const [operation, removed, added] of [
  ['remove first', 1, 0],
  ['filter even rows', 250, 0],
  ['rotate left', 1, 1],
  ['rotate right', 1, 1],
  ['rotate left by 50', 50, 50],
  ['rotate right by 50', 50, 50],
  ['promote to first', 1, 1],
  ['move down', 1, 1],
  ['move up', 1, 1],
  ['swap distant rows', 2, 2],
  ['prepend', 0, 100],
  ['append', 0, 100],
]) {
  test(`500 keyed rows: ${operation} leaves unaffected rows in place`, async ({ page }) => {
    const counts = await page.evaluate((operation) => {
      const list = document.querySelector('main');
      const original = new Map([...list.children].map((row) => [row.id, row]));
      const next = window.rows();
      const rows = [...next.children];
      if (operation === 'remove first') rows[0].remove();
      if (operation === 'filter even rows')
        rows.forEach((row, i) => {
          if (i % 2 === 0) row.remove();
        });
      if (operation === 'rotate left') next.append(rows[0]);
      if (operation === 'rotate right') next.prepend(rows.at(-1));
      if (operation === 'rotate left by 50') next.append(...rows.slice(0, 50));
      if (operation === 'rotate right by 50') next.prepend(...rows.slice(-50));
      if (operation === 'promote to first') next.prepend(rows[100]);
      if (operation === 'move down') rows[400].after(rows[100]);
      if (operation === 'move up') rows[100].before(rows[400]);
      if (operation === 'swap distant rows') {
        rows[100].before(rows[400]);
        rows[399].after(rows[100]);
      }
      if (operation === 'prepend' || operation === 'append') {
        const more = rows.slice(0, 100).map((row) => {
          const copy = row.cloneNode(true);
          copy.id = `new-${row.id}`;
          return copy;
        });
        next[operation](...more);
      }
      const expected = next.innerHTML;
      const observer = new MutationObserver(() => {});
      observer.observe(list, { childList: true });
      window.patch(next);
      const writes = observer.takeRecords();
      observer.disconnect();
      return {
        correct:
          list.innerHTML === expected &&
          [...list.children].every((row) => !original.has(row.id) || original.get(row.id) === row),
        removed: writes.reduce((n, r) => n + r.removedNodes.length, 0),
        added: writes.reduce((n, r) => n + r.addedNodes.length, 0),
      };
    }, operation);
    expect(counts).toEqual({ correct: true, removed, added });
  });
}

for (const count of [0, 100]) {
  test(`adding ${count} rows before 500 existing rows bounds key lookups`, async ({ page }) => {
    const reads = await page.evaluate((count) => {
      const next = window.rows();
      for (let i = 0; i < count; i++) {
        const row = document.createElement('div');
        row.id = `new-${i}`;
        next.prepend(row);
      }
      const original = Element.prototype.getAttribute;
      let reads = 0;
      Element.prototype.getAttribute = function (name) {
        if (name === 'id') reads++;
        return original.call(this, name);
      };
      try {
        window.patch(next);
      } finally {
        Element.prototype.getAttribute = original;
      }
      return reads;
    }, count);
    // Allow several passes over both trees. A per-insert scan alone takes 50,000 reads.
    console.log(`${count} new rows before 500 existing rows: ${reads} ID reads`);
    expect(reads).toBeLessThan(count ? 10000 : 10);
  });
}

for (const directive of ['text', 'html', 'attr:title', 'attr', 'class:active']) {
  test(`data-${directive}: changing the selected row only writes the old and new selection`, async ({ page }) => {
    const counts = await page.evaluate(async (directive) => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { all } = await import('/dist/presets/all.js');
      const app = createSigmx({ autoStart: false, plugins: all });
      const list = document.querySelector('main');
      app.$.active = 0;
      for (const [i, row] of [...list.children].entries())
        row.setAttribute(
          `data-${directive}`,
          directive === 'class:active'
            ? `$active === ${i}`
            : directive === 'attr'
              ? `{title: $active === ${i} ? 'selected' : 'available'}`
              : `$active === ${i} ? 'selected' : 'available'`,
        );
      app.apply(list);
      const observer = new MutationObserver(() => {});
      observer.observe(list, { attributes: true, childList: true, characterData: true, subtree: true });
      app.$.active = 40;
      const records = observer.takeRecords();
      observer.disconnect();
      const changed = [
        ...new Set(records.map((r) => (r.target.parentElement === list ? r.target : r.target.parentElement).id)),
      ].sort();
      const selected = [...list.children]
        .filter((row) =>
          directive === 'text' || directive === 'html'
            ? row.textContent === 'selected'
            : directive.startsWith('attr')
              ? row.title === 'selected'
              : row.classList.contains('active'),
        )
        .map((row) => row.id);
      app.destroy();
      return { changed, selected };
    }, directive);
    expect(counts).toEqual({ changed: ['row-0', 'row-40'], selected: ['row-40'] });
  });
}

for (const directive of ['text', 'html']) {
  test(`replaying a server template does not rebuild 500 unchanged data-${directive} outputs`, async ({ page }) => {
    const result = await page.evaluate(async (directive) => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { all } = await import('/dist/presets/all.js');
      const app = createSigmx({ autoStart: false, plugins: all });
      const list = document.querySelector('main');
      app.$.label = directive === 'text' ? 'Current' : '<b>Current</b>';
      for (const row of list.children) row.setAttribute(`data-${directive}`, '$label');
      const next = list.cloneNode(true);
      app.apply(list);
      const observer = new MutationObserver(() => {});
      observer.observe(list, { childList: true, characterData: true, subtree: true });
      window.patch(next);
      const writes = observer.takeRecords().length;
      observer.disconnect();
      const correct = [...list.children].every((row) => row.innerHTML === app.$.label);
      app.destroy();
      return { writes, correct };
    }, directive);
    expect(result).toEqual({ writes: 0, correct: true });
  });
}

test('deleting a keyed wrapper keeps the focused field connected throughout the move', async ({ page }) => {
  const result = await page.evaluate(() => {
    const list = document.querySelector('main');
    list.innerHTML = '<section id="old"><input id="draft"></section>';
    const field = list.querySelector('input');
    field.focus();
    field.value = 'unfinished';
    let blurs = 0;
    field.addEventListener('blur', () => blurs++);
    const next = document.createElement('main');
    next.innerHTML = '<input id="draft">';
    window.patch(next);
    return [document.activeElement === field, field.value, blurs];
  });
  expect(result).toEqual([true, 'unfinished', 0]);
});

test('server rerenders preserve edits inside data-html and release the children when it is removed', async ({
  page,
}) => {
  const state = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const app = createSigmx({ autoStart: false, plugins: all });
    const list = document.querySelector('main');
    list.innerHTML = '<section data-html="$markup"></section>';
    const next = list.cloneNode(true);
    app.$.markup = '<input value="initial">';
    app.apply(list);
    const field = list.querySelector('input');
    field.value = 'edit';
    window.patch(next);
    const same = list.querySelector('input') === field;
    next.innerHTML = '<section>server</section>';
    window.patch(next);
    const text = list.textContent;
    app.destroy();
    return [same, field.value, text];
  });
  expect(state).toEqual([true, 'edit', 'server']);
});

for (const [directive, value] of [
  ['class', '{ ready: $n > 0 }'],
  ['style', "{ fontSize: $n > 0 ? '16px' : '12px' }"],
]) {
  test(`500 unchanged data-${directive} maps avoid redundant attribute writes`, async ({ page }) => {
    const counts = await page.evaluate(
      async ([name, expr]) => {
        const { createSigmx } = await import('/dist/kernel/index.js');
        const { all } = await import('/dist/presets/all.js');
        const app = createSigmx({ autoStart: false, plugins: all });
        const list = document.querySelector('main');
        app.$.n = 1;
        for (const row of list.children) row.setAttribute(`data-${name}`, expr);
        app.apply(list);
        const observer = new MutationObserver(() => {});
        observer.observe(list, { attributes: true, subtree: true });
        app.$.n = 2;
        const same = observer.takeRecords().length;
        app.$.n = 0;
        const changed = new Set(observer.takeRecords().map((r) => r.target)).size;
        observer.disconnect();
        app.destroy();
        return { same, changed };
      },
      [directive, value],
    );
    expect(counts).toEqual({ same: 0, changed: 500 });
  });
}

test('writing DOM from onSettled cannot trigger another flush through the observer', async ({ page }) => {
  const counts = await page.evaluate(async () => {
    const { createSigmx, onSettled } = await import('/dist/kernel/index.js');
    const { text } = await import('/dist/plugins/index.js');
    const list = document.querySelector('main');
    const app = createSigmx({ autoStart: false, plugins: [text] });
    app.$.value = 'ready';
    app.apply(list);
    let calls = 0;
    const off = onSettled(() => {
      // Bound a broken implementation, which would otherwise starve the browser.
      if (++calls < 10) list.setAttribute('aria-label', String(calls));
    });
    const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
    try {
      for (const row of list.children) row.setAttribute('data-text', '$value');
      await nextTask();
      const mounted = calls;
      app.$.value = 'updated';
      await nextTask();
      return {
        mounted,
        updated: calls,
        rows: [...list.children].filter((row) => row.textContent === 'updated').length,
      };
    } finally {
      off();
      app.destroy();
    }
  });
  expect(counts).toEqual({ mounted: 0, updated: 1, rows: 500 });
});

test('multi-select converts each selected value once and only writes changed options', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const app = createSigmx({ autoStart: false, plugins: all });
    const main = document.querySelector('main');
    main.innerHTML = '<select multiple data-bind:chosen></select>';
    const field = main.firstElementChild;
    for (let i = 0; i < 500; i++) field.add(new Option(String(i), String(i)));
    app.$.chosen = Array.from({ length: 250 }, (_, i) => i);
    app.apply(main);
    let conversions = 0;
    const writes = [];
    const selected = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype, 'selected');
    for (const option of field.options) {
      Object.defineProperty(option, 'selected', {
        get: selected.get,
        set(value) {
          writes.push([this.value, value]);
          selected.set.call(this, value);
        },
      });
    }
    const next = Array.from({ length: 250 }, (_, i) => ({
      toString() {
        conversions++;
        return String(i + 1);
      },
    }));
    app.$.chosen = next;
    const values = [...field.selectedOptions].map((o) => o.value);
    const changed = writes.splice(0);
    field.dispatchEvent(new Event('change'));
    const replay = writes.length;
    app.destroy();
    return { conversions, changed, values, replay };
  });
  expect(result.values).toEqual(Array.from({ length: 250 }, (_, i) => String(i + 1)));
  expect(result.conversions).toBe(250);
  expect(result.changed).toEqual([
    ['0', false],
    ['250', true],
  ]);
  expect(result.replay).toBe(0);
});

test('moving 250 options compares each affected field only before and after the patch', async ({ page }) => {
  const result = await page.evaluate(() => {
    const rows = Array.from({ length: 250 }, (_, i) => `<option id="o${i}" selected>${i}</option>`).join('');
    const tree = (left) => {
      const main = document.createElement('main');
      main.innerHTML = `<select id="a" multiple>${left ? rows : ''}</select><select id="b" multiple>${left ? '' : rows}</select>`;
      return main;
    };
    window.patch(tree(true));
    const fields = [...document.querySelectorAll('select')];
    const reads = [0, 0];
    const selected = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedOptions');
    fields.forEach((field, i) => {
      Object.defineProperty(field, 'selectedOptions', {
        get() {
          reads[i]++;
          return selected.get.call(this);
        },
      });
    });
    window.patch(tree(false));
    return { reads, counts: fields.map((s) => s.options.length) };
  });
  expect(result).toEqual({ reads: [2, 2], counts: [0, 250] });
});
