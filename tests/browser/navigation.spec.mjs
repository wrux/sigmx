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
