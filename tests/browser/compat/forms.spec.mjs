import { expect, test } from './fixture.mjs';

// htmx validation, parameters, hx-include, hx-boost, hx-params. Use real successful controls.
for (const [name, field] of [
  ['required', '<input required>'],
  ['pattern', '<input pattern="[0-9]+" value="bad">'],
  ['type', '<input type="email" value="bad">'],
  ['minimum', '<input type="number" min="2" value="1">'],
  ['checkbox', '<input type="checkbox" required>'],
  ['radio', '<input type="radio" name="choice" required>'],
  ['selection', '<select required><option value="">choose</option></select>'],
  ['custom', '<input data-custom-validity="$problem">'],
]) {
  test(`form ${name} validation focuses the invalid field and honours the draft override`, async ({ page, mount }) => {
    await mount(
      `<form data-on:submit="@post('/save',{contentType:'form'})">${field}
    <button name="task" value="publish">Publish</button>
    <button name="task" value="draft" formnovalidate>Draft</button></form>`,
      { problem: 'Review' },
    );
    const result = await page.evaluate(() => {
      const bodies = [];
      window.fetch = async (_, init) => {
        bodies.push(init.body.get('task'));
        return new Response(null, { status: 204 });
      };
      const form = document.querySelector('form');
      const [publish, draft] = form.querySelectorAll('button');
      // Dispatch a submit event as well as using the browser's own validation path.
      publish.click();
      form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, submitter: publish }));
      const focused = document.activeElement === form.firstElementChild;
      draft.click();
      form.noValidate = true;
      publish.click();
      return [focused, bodies];
    });
    expect(result).toEqual([true, ['draft', 'publish']]);
  });
}

for (const [name, html, expected] of [
  ['duplicate empty values', '<input name="q"><input name="q">', ['', '']],
  [
    'multiple lists',
    '<select name="q" multiple><option selected>A</option><option selected>B</option></select><select name="q" multiple><option selected>C</option></select>',
    ['A', 'B', 'C'],
  ],
  [
    'disabled fieldset',
    '<fieldset disabled><legend><input name="q" value="legend"></legend><input name="q" value="no"></fieldset>',
    ['legend'],
  ],
  [
    'disabled options',
    '<select multiple name="q"><option selected disabled>A</option><option selected>B</option></select>',
    ['B'],
  ],
  ['multiple email', '<input type="email" name="q" multiple value="a@b.co, c@d.co">', ['a@b.co,c@d.co']],
  ['external fields', '<input form="other" name="q" value="no"><input name="q" value="in">', ['in']],
  [
    'radio choice',
    '<input type="radio" name="q" value="no"><input type="radio" name="q" value="yes" checked>',
    ['yes'],
  ],
  [
    'check boxes',
    '<input type="checkbox" name="q" checked><input type="checkbox" name="q" value="a" checked>',
    ['on', 'a'],
  ],
  ['read only', '<input readonly name="q" value="readable">', ['readable']],
  ['unicode and delimiters', '<input name="q" value="東京 &amp; +?/#">', ['東京 & +?/#']],
]) {
  test(`successful form controls include ${name} in document order`, async ({ page, mount }) => {
    await mount(`<form id="other"></form><form id="send" data-on:submit="@get('/search?fixed=a',{contentType:'form'})">${html}</form>
   <input form="send" name="q" value="external"><button form="send" name="q" value="save"><b>Go</b></button>`);
    const url = await page.evaluate(() => {
      let url;
      window.fetch = async (path) => {
        url = path;
        return new Response(null, { status: 204 });
      };
      document.querySelector('b').click();
      return url;
    });
    expect([...new URL(url).searchParams]).toEqual([
      ['fixed', 'a'],
      ...[...expected, 'external', 'save'].map((value) => ['q', value]),
    ]);
  });
}

test('an external submitter uses the replacement form even inside another form', async ({ page, mount }) => {
  await mount(`<main data-boost>
    <form id="editor" action="/old" method="post"><input name="q" value="old"></form>
    <form action="/other"><input name="q" value="other" required>
      <button form="editor" name="q" value="publish"><span>Go</span></button>
    </form>
  </main>`);
  await page.evaluate(() => {
    window.app.runtime.handle('patch-elements', {
      selector: '#editor',
      mode: 'replace',
      elements: '<form id="editor" action="/new" method="post"><input name="q" value="new"></form>',
    });
  });
  await page.route('**/*', (route) => route.fulfill({ status: 204 }));
  const pending = page.waitForRequest((request) => request.resourceType() === 'fetch');
  await page.locator('span').click();
  const sent = await pending;
  expect([new URL(sent.url()).pathname, sent.method(), sent.postData()]).toEqual(['/new', 'POST', 'q=new&q=publish']);
  await expect(page).toHaveURL('/new');
});

for (const [options, expected] of [
  ["payload:{id:7, note:'a+b'}", { id: 7, note: 'a+b' }],
  ['payload:[1,2]', [1, 2]],
  ['payload:false', false],
  ['payload:0', 0],
  ['filter:{include:/^user/}', { user: { name: 'A', id: 1 } }],
  ['filter:{include:/^user/,exclude:/name$/}', { user: { id: 1 } }],
  ["filter:(key)=>key==='q'", { q: 'abc' }],
]) {
  test(`request data follows explicit ${options}`, async ({ page, mount }) => {
    await mount(`<button data-on:click="@post('/save',{${options}})">Save</button>`, {
      q: 'abc',
      user: { name: 'A', id: 1 },
    });
    const body = await page.evaluate(() => {
      let sent;
      window.fetch = async (_, init) => {
        sent = init.body;
        return new Response(null, { status: 204 });
      };
      document.querySelector('button').click();
      return sent;
    });
    expect(JSON.parse(body)).toEqual(expected);
  });
}

for (const [name, href, attrs, init, base = ''] of [
  ['focus fragment', '#details', '', {}],
  ['another origin', 'https://example.invalid/', '', {}],
  ['download', '/file', 'download', {}],
  ['explicit target', '/open', 'target="_blank"', {}],
  ['base target', '/open', '', {}, '<base target="_blank">'],
  ['meta click', '/open', '', { metaKey: true }],
  ['ctrl click', '/open', '', { ctrlKey: true }],
  ['shift click', '/open', '', { shiftKey: true }],
  ['middle click', '/open', '', { button: 1 }],
]) {
  test(`boost leaves ${name} to the browser`, async ({ page, mount }) => {
    await mount(`${base}<main data-boost><a href="${href}" ${attrs}><span>Go</span></a></main>`);
    expect(
      await page.evaluate((init) => {
        let prevented;
        let requests = 0;
        window.fetch = async () => {
          requests++;
          return new Response(null, { status: 204 });
        };
        document.addEventListener(
          'click',
          (e) => {
            prevented = e.defaultPrevented;
            e.preventDefault();
          },
          { once: true },
        );
        document
          .querySelector('span')
          .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
        return [prevented, requests];
      }, init),
    ).toEqual([false, 0]);
  });
}

for (const [name, attrs, button, method, path] of [
  ['implicit method', 'action="/items"', '', 'GET', '/items'],
  ['override', 'action="/items"', 'formmethod="post" formaction="/save"', 'POST', '/save'],
  ['post with query', 'action="/items?mode=edit" method="post"', '', 'POST', '/items?mode=edit'],
  ['empty action', 'action=""', '', 'GET', '/compat.html'],
  ['absent action', '', '', 'GET', '/compat.html'],
  ['relative action', 'action="find"', '', 'GET', '/catalog/find'],
  ['relative override', 'action="/other" method="post"', 'formaction="save"', 'POST', '/catalog/save'],
]) {
  test(`boosted form with ${name} uses the final request URL`, async ({ page, mount }) => {
    await mount(`<form data-boost ${attrs}><input name="q" value="a b"><button ${button}>Go</button></form>`);
    await page.evaluate(() => document.head.insertAdjacentHTML('beforeend', '<base href="/catalog/">'));
    await page.route('**/*', (route) =>
      route.request().resourceType() === 'fetch' ? route.fulfill({ status: 204 }) : route.fallback(),
    );
    const sent = page.waitForRequest((req) => req.resourceType() === 'fetch');
    await page.locator('button').click();
    const request = await sent;
    expect([request.method(), request.postData()]).toEqual([method, method === 'GET' ? null : 'q=a+b']);
    await expect(page).toHaveURL(method === 'GET' ? `${path}?q=a+b` : path);
  });
}
