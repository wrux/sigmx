// sigmx's runtime error codes as data. The browser build throws bare numbers to stay small; this is
// the lookup for them, generated from the table on /docs/guides/errors/.
import type { APIRoute } from 'astro';
import { errorCodes, SITE, VERSION } from '../lib/llms';

export const prerender = true;
export const GET: APIRoute = async () => {
  const codes = await errorCodes();
  const body = {
    name: 'sigmx',
    version: VERSION,
    docs: `${SITE}/docs/guides/errors.md`,
    format:
      'Errors raised by the sigmx browser runtime carry a numeric code as their message. Thrown inside a directive the message is "<prefix><plugin>: <code>" (for example "data-on: 5"), and onError receives info { plugin, el, attr } naming the element and attribute. Thrown by the kernel, store or expression compiler the message is the bare code ("1"). A request that failed for good rejects its promise with "<prefix><attribute>: 10" ("data-on: 10"); code 9 is never thrown, it is the message of the sigmx-fetch error event before it. Errors thrown by user expressions are ordinary JavaScript errors and have no code. Server and build tools (sigmx/server, sigmx/vite, the precompiler, the CLI) use plain-language messages.',
    codes: Object.fromEntries(codes.map((c) => [String(c.code), c.meaning])),
  };
  return new Response(`${JSON.stringify(body, null, 2)}\n`, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
