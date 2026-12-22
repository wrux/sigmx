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
      <input name="getAttribute" value="first"><input name="hasAttribute" value="second">
      <button type="submit" name="step" value="draft" formaction="/draft" formnovalidate formenctype="multipart/form-data">Draft</button>
      <button name="step" value="publish">Publish</button></form>`;
    app.apply(document.body);
    const sent = [];
    window.fetch = async (url, { body }) => {
      sent.push([
        new URL(url).pathname,
        body instanceof FormData,
        body.get('step'),
        body.get('reportValidity'),
        body.get('getAttribute'),
        body.get('hasAttribute'),
      ]);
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
      ['/draft', true, 'draft', 'kept', 'first', 'second'],
      ['/save', false, 'publish', 'kept', 'first', 'second'],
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

test('boost restores query pages through Back and Forward without duplicating history or handlers', async ({
  page,
}) => {
  const reads = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/items?*', (route) => {
    const query = new URL(route.request().url()).searchParams.get('q');
    reads.push(query);
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><title>Items</title></head><body>
        <main data-boost><output id="result">${query}</output><button data-on:click="$count++">Add</button></main>
      </body></html>`,
    });
  });
  const initial = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    history.replaceState(null, '', '/items?q=one');
    document.body.innerHTML = '<main data-boost><a href="/items?q=two"><span>Next</span></a></main>';
    window.app = createSigmx({ plugins: all });
    window.app.$.count = 0;
    return history.length;
  });
  await page.locator('span').click();
  const result = page.locator('#result');
  await expect(result).toHaveText('two');
  await expect(page).toHaveURL(/items\?q=two$/);
  await page.goBack();
  await expect(result).toHaveText('one');
  await page.goForward();
  await expect(result).toHaveText('two');
  await page.getByRole('button').click();
  expect(await page.evaluate(() => [history.length, window.app.$.count])).toEqual([initial + 1, 1]);
  expect(reads).toEqual(['two', 'one', 'two']);
  expect(errors).toEqual([]);
});

for (const layout of ['replaced', 'sibling', 'nested']) {
  test(`boost history survives ${layout} navigation containers`, async ({ page }) => {
    const reads = [];
    const body = (name) => {
      const link = `<a href="/pages/next">${name}</a>`;
      if (layout === 'replaced') return `<nav id="${name}" data-boost>${link}</nav>`;
      const nav = `<nav data-boost>${link}</nav>`;
      return layout === 'sibling' ? `${nav}<footer data-boost>Footer</footer>` : `<main data-boost>${nav}</main>`;
    };
    await page.route('**/pages/**', (route) => {
      const name = new URL(route.request().url()).pathname.split('/').pop();
      reads.push(name);
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html><head><title>${name}</title></head><body>${body(name)}</body></html>`,
      });
    });
    await page.evaluate(async (markup) => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { all } = await import('/dist/presets/all.js');
      // Record calls before the network layer can coalesce or abort duplicate fetches.
      const fetch = window.fetch;
      window.visits = [];
      window.fetch = (url, init) => {
        window.visits.push(new URL(url).pathname);
        return fetch(url, init);
      };
      history.replaceState(null, '', '/pages/start');
      document.body.innerHTML = markup;
      window.app = createSigmx({ plugins: all });
    }, body('start'));
    await page.getByRole('link', { name: 'start' }).click();
    await expect(page).toHaveURL(/pages\/next$/);
    await page.goBack();
    await expect(page.getByRole('link')).toHaveText('start');
    await page.goForward();
    await expect(page.getByRole('link')).toHaveText('next');
    expect(reads).toEqual(['next', 'start', 'next']);
    expect(await page.evaluate(() => window.visits)).toEqual(['/pages/next', '/pages/start', '/pages/next']);
  });
}

for (const file of ['sigmx.standalone.js', 'sigmx.standalone.all.js']) {
  test(`${file} submits a replacement search form against the new base and drops stale filters`, async ({ page }) => {
    await page.evaluate(async (file) => {
      document.head.innerHTML = '<base href="/catalog/">';
      document.body.innerHTML = `<main data-boost>
        <form id="first" action="find?q=old"><input name="q"></form>
        <button form="first">Search</button>
      </main>`;
      await import(`/dist/${file}`);
    }, file);
    const visits = [];
    await page.route('**/find*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      visits.push([request.resourceType(), url.pathname + url.search]);
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><head><base href="/archive/"></head><body><main data-boost>
          <form id="next"><input name="q"></form>
          <button form="next" ${visits.length === 1 ? 'formaction="find?q=old"' : ''}>Search</button>
        </main></body>`,
      });
    });
    const before = await page.evaluate(() => history.length);
    const searches = [
      ['one', '/catalog/find?q=one'],
      ['two', '/archive/find?q=two', 'pointer'],
      ['three', '/archive/find?q=three'],
    ];
    for (const [term, path, activation] of searches) {
      await page.getByRole('textbox').fill(term);
      const submit = page.getByRole('button', { name: 'Search' });
      // Exercise the replacement submitter's formaction with a real pointer.
      if (activation === 'pointer') {
        await submit.hover();
        await submit.click();
      } else await submit.press('Enter');
      await expect(page).toHaveURL(path);
    }
    expect(visits).toEqual(searches.map(([, path]) => ['fetch', path]));
    expect(await page.evaluate(() => history.length)).toBe(before + searches.length);
  });

  test(`${file} ignores a late Back response after Forward replaces the navigation`, async ({ page }) => {
    const initial = await page.evaluate(async (file) => {
      const markup = (name) =>
        `<nav id="${name}" data-boost><button data-on:click="$clicks++">${name}</button></nav><footer data-boost></footer>`;
      history.replaceState(null, '', '/first');
      history.pushState(null, '', '/second');
      document.body.innerHTML = markup('original');
      await import(`/dist/${file}`);
      window.sigmx.$.clicks = 0;
      window.visits = [];
      window.finished = [];
      const started = new Map();
      document.addEventListener('sigmx-fetch', ({ detail }) => {
        if (detail.type === 'started') started.set(detail.rid, new URL(detail.url).pathname);
        if (detail.type === 'finished') window.finished.push(started.get(detail.rid));
      });
      window.fetch = async (url, { signal }) => {
        const path = new URL(url).pathname;
        window.visits.push(path);
        const name = path === '/first' ? 'stale' : 'current';
        const html = `<!doctype html><html><head><title>${name}</title></head><body>${markup(name)}</body></html>`;
        const headers = { 'Content-Type': 'text/html' };
        if (name === 'current') return new Response(html, { headers });
        // Keep the body readable after abort to exercise the guard after response.text().
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(html));
            window.release = () => controller.close();
          },
        });
        window.backSignal = signal;
        window.pendingBack = new Response(stream, { headers });
        return window.pendingBack;
      };
      return history.length;
    }, file);
    await page.goBack();
    await page.waitForFunction(() => window.pendingBack?.bodyUsed);
    await page.goForward();
    await expect(page).toHaveTitle('current');
    expect(await page.evaluate(() => window.backSignal.aborted)).toBe(true);
    await page.evaluate(() => window.release());
    await page.waitForFunction(() => window.finished.length >= 2);
    await expect(page).toHaveTitle('current');
    await expect(page).toHaveURL(/\/second$/);
    await page.getByRole('button', { name: 'current' }).click();
    expect(await page.evaluate(() => [window.visits, window.finished, history.length, window.sigmx.$.clicks])).toEqual([
      ['/first', '/second'],
      ['/second', '/first'],
      initial,
      1,
    ]);
  });
}

test('a shadow button prevents immediately and cancels pending work on removal and teardown', async ({ page }) => {
  await page.clock.install();
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 60000));
  const prevented = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { on } = await import('/dist/plugins/index.js');
    const root = document.body.attachShadow({ mode: 'open' });
    root.innerHTML =
      '<button data-on:click__prevent__debounce.100ms="$count++" data-on:ping__window="$pings++">Run</button>';
    const app = createSigmx({ plugins: [on], autoStart: false });
    window.app = app;
    app.$.count = app.$.pings = 0;
    app.apply(root);
    const button = root.firstChild;
    const click = () => !button.dispatchEvent(new MouseEvent('click', { cancelable: true }));
    const first = click();
    button.remove();
    await Promise.resolve();
    window.dispatchEvent(new Event('ping'));
    root.append(button);
    await Promise.resolve();
    window.dispatchEvent(new Event('ping'));
    return [first, app.$.pings];
  });
  expect(prevented).toEqual([true, 1]);
  await page.clock.runFor(110);
  expect(await page.evaluate(() => window.app.$.count)).toBe(0);
  await page.evaluate(() => document.body.shadowRoot.firstChild.click());
  await page.clock.runFor(110);
  expect(await page.evaluate(() => window.app.$.count)).toBe(1);
  await page.evaluate(() => {
    document.body.shadowRoot.firstChild.click();
    window.app.destroy();
    window.dispatchEvent(new Event('ping'));
  });
  await page.clock.runFor(110);
  expect(await page.evaluate(() => [window.app.$.count, window.app.$.pings])).toEqual([1, 1]);
});

test('an inside click in a shadow menu does not consume its once-only outside listener', async ({ page }) => {
  await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { on } = await import('/dist/plugins/index.js');
    document.body.innerHTML = '<div></div><button>Outside</button>';
    const root = document.querySelector('div').attachShadow({ mode: 'open' });
    root.innerHTML =
      '<section data-on:click__outside__once="$closed++"><button>Inside</button></section><button>Sibling</button>';
    window.app = createSigmx({ plugins: [on], autoStart: false });
    window.app.$.closed = 0;
    window.app.apply(root);
  });
  for (const [name, count] of [
    ['Inside', 0],
    ['Sibling', 1],
    ['Outside', 1],
  ]) {
    await page.getByRole('button', { name }).click();
    expect(await page.evaluate(() => window.app.$.closed)).toBe(count);
  }
});

for (const method of ['get', 'post']) {
  test(`boosted ${method} encodes file names, repeated keys and line breaks like a native submission`, async ({
    page,
  }) => {
    await page.route('**/encode*', (route) => route.fulfill({ status: 204 }));
    await page.evaluate((method) => {
      document.body.innerHTML = `<iframe name="sink"></iframe>
        <form id="entry" accept-charset="UTF-8" action="/encode?tag=stale" target="sink" method="${method}" data-boost>
          <textarea name="note"></textarea><input name="tag" value="a+b"><input type="file" name="attachment" multiple>
          <input type="file" name="empty"><input name="tag" value="a b">
        </form><button form="entry" name="action" value="draft">Save</button>`;
    }, method);
    await page.locator('textarea').fill('東京\nنص\n🙂');
    await page
      .locator('[name=attachment]')
      .setInputFiles(
        ['one & two.txt', '三.txt'].map((name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('private') })),
      );
    const send = async (kind) => {
      const request = page.waitForRequest((r) => new URL(r.url()).pathname === '/encode' && r.resourceType() === kind);
      await page.getByRole('button', { name: 'Save' }).click();
      const sent = await request;
      expect(sent.method()).toBe(method.toUpperCase());
      if (method === 'post') expect(new URL(sent.url()).search).toBe('?tag=stale');
      return method === 'get' ? new URL(sent.url()).search.slice(1) : sent.postData();
    };
    const native = await send('document');
    expect(new URLSearchParams(native).getAll('tag')).toEqual(['a+b', 'a b']);
    expect(new URLSearchParams(native).getAll('attachment')).toEqual(['one & two.txt', '三.txt']);
    await page.evaluate(async () => {
      const { createSigmx } = await import('/dist/kernel/index.js');
      const { all } = await import('/dist/presets/all.js');
      document.querySelector('form').removeAttribute('target');
      createSigmx({ plugins: all });
    });
    expect(await send('fetch')).toBe(native);
  });
}

test('an explicit form selector uses only the selected form’s fields, validation and encoding', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    document.body.innerHTML = `<form id="profile"><input required name="name"></form>
      <form data-on:submit="@post('/save',{contentType:'form',selector:'#profile'})">
        <button name="intent" value="other" formnovalidate formenctype="multipart/form-data">Save profile</button>
      </form>`;
    const sent = [];
    const errors = [];
    const app = createSigmx({ plugins: all, onError: (e) => errors.push(e.name) });
    window.fetch = async (_, { body }) => {
      sent.push(body.toString());
      return new Response(null, { status: 204 });
    };
    const input = document.querySelector('input');
    let invalid = 0;
    input.addEventListener('invalid', () => invalid++);
    const save = document.querySelector('button');
    save.click();
    input.value = 'اليوم';
    save.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    app.destroy();
    return { sent, invalid, errors };
  });
  expect(result).toEqual({ sent: [new URLSearchParams({ name: 'اليوم' }).toString()], invalid: 1, errors: [] });
});

test('form field names do not break directive discovery, updates or disposal', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const result = await page.evaluate(async () => {
    const { createSigmx } = await import('/dist/kernel/index.js');
    const { all } = await import('/dist/presets/all.js');
    const failures = [];
    for (const name of [
      'closest',
      'getAttributeNames',
      'getAttribute',
      'querySelectorAll',
      'contains',
      'addEventListener',
      'removeEventListener',
    ]) {
      const form = document.createElement('form');
      form.innerHTML = `<input name="${name}" data-bind:draft value="東京"><output data-text="$draft"></output>`;
      form.setAttribute('data-on:submit', '$count++');
      document.body.append(form);
      const app = createSigmx({ autoStart: false, plugins: all, onError: (e) => failures.push([name, e.message]) });
      app.$.count = 0;
      const submit = () => form.dispatchEvent(new SubmitEvent('submit', { cancelable: true }));
      const output = form.lastChild;
      try {
        app.apply(form);
        submit();
        form.setAttribute('data-on:submit', '$count += 2');
        output.remove();
        await Promise.resolve();
        submit();
        app.$.draft = 'changed';
        app.destroy();
        submit();
        if (app.$.count !== 3 || output.textContent !== '東京') failures.push([name, app.$.count, output.textContent]);
      } catch (e) {
        failures.push([name, e.message]);
      } finally {
        app.destroy();
        form.remove();
      }
    }
    return failures;
  });
  expect(result).toEqual([]);
  expect(errors).toEqual([]);
});
