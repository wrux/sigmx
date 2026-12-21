import astro from '@sigmx/astro';
import { signal } from '@sigmx/astro/client';
import * as astroServer from '@sigmx/astro/server';
import emdash, { sigmxLive } from '@sigmx/emdash';
import { signal as emdashSignal } from '@sigmx/emdash/client';
import { LIVE_PLUGIN_ID } from '@sigmx/emdash/live';
import { pluginSignals } from '@sigmx/emdash/plugin';
import * as emdashServer from '@sigmx/emdash/server';
import * as hono from '@sigmx/hono';
import { serveClient } from '@sigmx/hono/node';
import { Hono } from 'hono';
import { signal as coreSignal } from 'sigmx';

if (signal !== coreSignal || emdashSignal !== coreSignal) throw new Error('SDKs loaded different reactive runtimes');
if (astro().name !== '@sigmx/astro' || emdash().name !== '@sigmx/emdash' || sigmxLive().id !== LIVE_PLUGIN_ID)
  throw new Error('SDK integration mismatch');

const data = { city: '東京 🚀' };
const expected = 'event: sigmx-patch-signals\ndata: signals {"city":"東京 🚀"}\n\n';
for (const sdk of [astroServer, emdashServer, hono]) {
  if (sdk.formatEvent(sdk.patchSignals(data)) !== expected) throw new Error('SDK wire format mismatch');
}
const { body } = pluginSignals(data);
if (body?.kind !== 'text' || body.value !== expected) throw new Error('Plugin wire format mismatch');

const app = new Hono().get('/client.js', serveClient());
const client = await app.request('/client.js');
const etag = client.headers.get('etag');
if (!client.ok || !etag || !(await client.text()).length) throw new Error('Missing installed client');
const cached = await app.request('/client.js', { headers: { 'if-none-match': etag } });
if (cached.status !== 304 || cached.headers.get('etag') !== etag) throw new Error('Missing client cache validator');
