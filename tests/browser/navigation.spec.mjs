import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/navigation-fixture.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  );
  await page.goto('/navigation-fixture.html');
  await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { applyElements } = await import('/dist/plugins/index.js');
    const app = createSigmx({ autoStart: false, plugins: [applyElements] });
    window.renderPage = (head, body, attrs = '') =>
      app.runtime.handle('sigmx-patch-elements', {
        elements: `<!doctype html><html ${attrs}><head>${head}</head><body>${body}</body></html>`,
      });
  });
});

test('navigation respects stylesheet order while keeping existing style nodes', async ({ page }) => {
  const result = await page.evaluate(() => {
    const red = '<style id="red">main{color:red}</style>';
    const blue = '<style id="blue">main{color:blue}</style>';
    window.renderPage(red + blue, '<main>one</main>');
    const nodes = [...document.head.children];
    const color = () => getComputedStyle(document.querySelector('main')).color;
    const before = color();
    window.renderPage(blue + red, '<main>two</main>');
    return [before, color(), nodes.every((node) => node.isConnected)];
  });
  expect(result).toEqual(['rgb(0, 0, 255)', 'rgb(255, 0, 0)', true]);
});

test('an explicit empty head clears the previous title and page styles', async ({ page }) => {
  const result = await page.evaluate(() => {
    window.renderPage('<title>Old</title><style>main{display:none}</style>', '<main>old</main>');
    window.renderPage('', '<main>new</main>');
    return [document.title, document.head.childElementCount, getComputedStyle(document.querySelector('main')).display];
  });
  expect(result).toEqual(['', 0, 'block']);
});

test('navigation away from an RTL page removes its obsolete direction and language', async ({ page }) => {
  const attrs = await page.evaluate(() => {
    window.renderPage('<title>One</title>', '<main>one</main>', 'dir="rtl" lang="ar"');
    window.renderPage('<title>Two</title>', '<main>two</main>');
    return [document.documentElement.dir, document.documentElement.lang];
  });
  expect(attrs).toEqual(['', '']);
});

test('repeated navigation runs an unchanged head script once and each changed body script once', async ({ page }) => {
  const result = await page.evaluate(() => {
    window.runs = [];
    for (const n of [1, 1, 2, 2, 3]) {
      window.renderPage(
        `<title>${n}</title><script>window.runs.push("head")</script>`,
        `<main>${n}</main><script>window.runs.push(${n})</script>`,
      );
    }
    return [document.title, document.querySelector('main').textContent, window.runs];
  });
  expect(result).toEqual(['3', '3', ['head', 1, 2, 3]]);
});

test('full document refresh preserves a live draft and updates surrounding content', async ({ page }) => {
  const state = await page.evaluate(() => {
    const body = (n) => `<main><h1>${n}</h1><input id="draft" value="original"></main>`;
    window.renderPage('<title>First</title>', body(1));
    const input = document.querySelector('input');
    input.focus();
    input.value = 'edited';
    input.setSelectionRange(1, 4);
    window.renderPage('<title>Second</title>', body(2));
    return [
      document.title,
      document.querySelector('h1').textContent,
      document.activeElement === input,
      input.value,
      input.selectionStart,
      input.selectionEnd,
    ];
  });
  expect(state).toEqual(['Second', '2', true, 'edited', 1, 4]);
});

test('a document refresh removes obsolete metadata and updates only the changed entry', async ({ page }) => {
  const state = await page.evaluate(() => {
    const shared = '<meta name="shared" content="same">';
    window.renderPage(`${shared}<meta name="old" content="stale"><meta name="description" content="old">`, '');
    const original = document.head.firstElementChild;
    window.renderPage(`${shared}<meta name="description" content="new">`, '');
    return [
      original === document.head.firstElementChild,
      ...[...document.head.children].map((node) => [node.name, node.content]),
    ];
  });
  expect(state).toEqual([true, ['shared', 'same'], ['description', 'new']]);
});

for (const next of ['click', 'back']) {
  test(`a later ${next} wins when a boosted page is slow`, async ({ page }) => {
    const state = await page.evaluate(async (next) => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { all } = await import('/dist/presets/all.js');
      const errors = [];
      const app = createSigmx({ autoStart: false, plugins: all, onError: (e) => errors.push(e.message) });
      history.replaceState(null, '', '/earlier');
      history.pushState(null, '', '/start');
      const before = history.length;
      document.body.innerHTML =
        '<main data-boost><a href="/slow">Slow</a><a href="/fast">Fast</a><output id="result">Start</output></main>';
      app.apply(document.body);
      const reads = [];
      let release;
      const slow = new Promise((resolve) => {
        release = resolve;
      });
      const reply = (label) =>
        new Response(`<output id="result">${label}</output>`, { headers: { 'Content-Type': 'text/html' } });
      window.fetch = async (url) => {
        const path = new URL(url).pathname;
        reads.push(path);
        return path === '/slow' ? slow : reply(path);
      };
      let finished = 0;
      const done = new Promise((resolve) =>
        document.addEventListener('sigmx-fetch', ({ detail }) => {
          if (detail.type === 'finished') {
            if (++finished === 1) release(reply('stale'));
            else resolve();
          }
        }),
      );
      const [a, b] = document.links;
      a.click();
      if (next === 'back') history.back();
      else b.click();
      await done;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const result = [
        reads,
        location.pathname,
        document.querySelector('output').textContent,
        history.length - before,
        errors,
      ];
      app.destroy();
      return result;
    }, next);
    const target = next === 'back' ? '/earlier' : '/fast';
    expect(state).toEqual([['/slow', target], target, target, Number(next === 'click'), []]);
  });
}

test('a boosted draft honours submitter overrides and fields named after form properties', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const errors = [];
    const app = createSigmx({ autoStart: false, plugins: all, onError: (e) => errors.push(e.message) });
    document.body.innerHTML = `<form data-boost method="post" action="/save">
      <input name="title" required><input name="reportValidity" value="kept"><input name="enctype" value="field">
      <button type="submit" name="step" value="draft" formaction="/draft" formnovalidate formenctype="multipart/form-data">Draft</button>
      <button name="step" value="publish">Publish</button></form>`;
    app.apply(document.body);
    const sent = [];
    window.fetch = async (url, { body }) => {
      sent.push([new URL(url).pathname, body instanceof FormData, body.get('step'), body.get('reportValidity')]);
      return new Response(null, { status: 204 });
    };
    const [draft, publish] = document.querySelectorAll('button');
    draft.click();
    await new Promise((r) => setTimeout(r, 0));
    document.querySelector('input').value = '東京';
    publish.click();
    await new Promise((r) => setTimeout(r, 0));
    app.destroy();
    return [sent, errors];
  });
  expect(result).toEqual([
    [
      ['/draft', true, 'draft', 'kept'],
      ['/save', false, 'publish', 'kept'],
    ],
    [],
  ]);
});

test('clean SSE reconnects resume by ID while broken bodies exhaust the retry budget', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const errors = [];
    const app = createSigmx({ autoStart: false, plugins: all, onError: (e) => errors.push(e.message) });
    const ids = [];
    const headers = { 'content-type': 'text/event-stream' };
    window.fetch = async (_, init) => {
      ids.push(init.headers.get('Last-Event-ID'));
      const n = ids.length;
      if (n <= 2)
        return new Response(`id: ${n}\nevent: sigmx-patch-signals\ndata: signals {"step":${n}}\n\n`, { headers });
      if (n > 4) return new Response(null, { status: 204 });
      return new Response(
        new ReadableStream({
          start(c) {
            c.error(new Error('dropped'));
          },
        }),
        { headers },
      );
    };
    document.body.innerHTML = `<button data-indicator:busy data-on:click="@get('/live',{reconnect:true,retry:{attempts:2,interval:1}})">Start</button>`;
    app.apply(document.body);
    const events = [];
    const done = new Promise((resolve) =>
      document.addEventListener('sigmx-fetch', ({ detail }) => {
        events.push(detail.type);
        if (detail.type === 'finished') resolve();
      }),
    );
    document.querySelector('button').click();
    await done;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const state = { ids, events, errors, step: app.$.step, busy: app.$.busy };
    app.destroy();
    return state;
  });
  expect(result).toEqual({
    ids: [null, '1', '2', '2'],
    events: ['started', 'error', 'finished'],
    errors: [expect.stringMatching(/: 10$/)],
    step: 2,
    busy: false,
  });
});

test('cancelling during SSE dispatch stops buffered events and releases the source', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { readEvents } = await import('/dist/lib/sse.js');
    const controller = new AbortController();
    const events = [];
    const state = {};
    let cancellations = 0;
    const source = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('id: 東京\ndata: first\n\nid: 2\ndata: stale\n\n'));
      },
      cancel() {
        cancellations++;
      },
    });
    let aborted = false;
    try {
      await readEvents(
        source,
        (e) => {
          events.push(e.data);
          controller.abort();
        },
        state,
        controller.signal,
      );
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
      aborted = true;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { events, state, aborted, cancellations, locked: source.locked };
  });
  expect(result).toEqual({ events: ['first'], state: { id: '東京' }, aborted: true, cancellations: 1, locked: false });
});
