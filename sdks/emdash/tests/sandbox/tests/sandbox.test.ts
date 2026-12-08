// sigmxRoute() inside EmDash's real sandbox: the plugin is bundled by EmDash's CLI, loaded into a
// Worker Loader isolate by the production Cloudflare sandbox runner, and called through
// `dispatchPluginApiRequest`, the same policy boundary (auth, CSRF, raw-response checks) a site uses.
import { createPluginRuntimeTestHost, type PluginRuntimeTestHost } from '@emdash-cms/plugin-test';
import { afterEach, describe, expect, it } from 'vitest';

let host: PluginRuntimeTestHost | undefined;

afterEach(async () => {
  await host?.dispose();
  host = undefined;
});

const signals = (s: Record<string, unknown>) => `?sigmx=${encodeURIComponent(JSON.stringify(s))}`;
const url = (route: string, query = '') =>
  `https://plugin.test/_emdash/api/plugins/sigmx-sandbox-test/${route}${query}`;

describe('sigmxRoute in the sandbox', () => {
  it('answers a GET with one event stream that survives the raw-response checks', async () => {
    host = await createPluginRuntimeTestHost();
    const res = await host.actions.routes.request('search', {
      method: 'GET',
      url: url('search', signals({ q: '<tide>' })),
      headers: { 'sigmx-request': 'true' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    // EmDash adds its sandbox headers to every raw response.
    expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const text = await res.text();
    expect(text).toContain(
      'event: sigmx-patch-elements\ndata: elements <ul id="hits"><li>&#60;tide&#62;</li></ul>\n\n',
    );
    expect(text).toContain('event: sigmx-patch-signals\ndata: signals {"searched":true,"isRequest":true}');
  });

  it('reads a JSON body, writes plugin storage, and replies with signals', async () => {
    host = await createPluginRuntimeTestHost();
    const res = await host.actions.routes.request('sign', { method: 'POST', body: { name: '  Ada ' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('event: sigmx-patch-signals\ndata: signals {"saved":"Ada"}\n\n');
    await expect(host.inspect.storage.get('entries', 'e1')).resolves.toMatchObject({ name: 'Ada' });
  });

  it('turns a schema failure into a 422 with the issues, which a thrown error cannot do from the sandbox', async () => {
    host = await createPluginRuntimeTestHost();
    const res = await host.actions.routes.request('sign', { method: 'POST', body: { name: '' } });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toMatch(/name: name is required/);
    expect(body.issues).toHaveLength(1);
  });

  it('answers an unreadable payload with a 400', async () => {
    host = await createPluginRuntimeTestHost();
    const res = await host.actions.routes.request('search', { method: 'GET', url: url('search', '?sigmx=%7Bnope') });
    expect(res.status).toBe(400);
  });

  it('carries selector and mode inside the event, since EmDash strips sigmx-* headers', async () => {
    host = await createPluginRuntimeTestHost();
    const res = await host.actions.routes.request('targeted', { method: 'POST', body: {} });
    expect(res.headers.get('sigmx-selector')).toBeNull();
    expect(await res.text()).toBe(
      'event: sigmx-patch-elements\ndata: selector #rows\ndata: mode append\ndata: elements <li>row</li>\n\n',
    );
    const merged = await host.actions.routes.request('merged', { method: 'POST', body: {} });
    expect(await merged.text()).toBe('event: sigmx-patch-signals\ndata: signals {"count":3}\n\n');
  });

  it('leaves method checks to EmDash', async () => {
    host = await createPluginRuntimeTestHost();
    const res = await host.actions.routes.request('search', { method: 'POST', body: {} });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET');
  });

  it('keeps a private route behind sign-in and the CSRF header', async () => {
    host = await createPluginRuntimeTestHost();
    const anonymous = await host.actions.routes.request('secret', { method: 'POST', body: {} });
    expect(anonymous.status).toBe(401);
    const admin = { id: 'u1', email: 'a@example.com', name: 'A', role: 50, createdAt: '2026-01-01T00:00:00Z' };
    const noHeader = await host.actions.routes.request('secret', { method: 'POST', body: {}, user: admin });
    expect(noHeader.status).toBe(403);
    const ok = await host.actions.routes.request('secret', {
      method: 'POST',
      body: {},
      user: admin,
      headers: { 'X-EmDash-Request': '1' },
    });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('event: sigmx-patch-signals\ndata: signals {"secret":"ok"}\n\n');
  });
});
