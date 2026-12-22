import { type ActionCtx, type Filter, untracked } from '../../kernel/index.js';
import { camel } from '../../lib/casing.js';
import { dom } from '../../lib/dom.js';
import { readEvents, route, type StreamState } from '../../lib/sse.js';
import { act } from '../def.js';

export type RequestOptions = {
  headers?: Record<string, string>;
  /** 'json' (default) sends filtered signals; 'form' serialises the closest (or `selector`) form. */
  contentType?: 'json' | 'form';
  selector?: string;
  /** Which signals to send. Default: everything except paths starting with `_`. */
  filter?: Filter;
  /** Explicit body instead of signals. */
  payload?: unknown;
  /** 'replace' (default) aborts an earlier request with the same method and URL; 'none' lets them overlap. */
  abort?: 'replace' | 'none';
  /** Reconnect after a stream closes normally (long-lived event streams). */
  reconnect?: boolean;
  retry?: { attempts?: number; interval?: number; factor?: number; max?: number; onStatusError?: boolean };
};

/** What a request resolves with: the last response that was applied (undefined when cancelled or validation stopped it). */
export type RequestResult = { url: string; status: number; redirected: boolean } | undefined;

type RequestCtx = ActionCtx & { plugin?: string };
const requests = new WeakMap<ActionCtx['runtime'], Map<string, AbortController>>();
let seq = 0;

/** One verb: `name` is the lower-case method; post, put and patch carry a body. */
const make = (name: string) =>
  act(name, async (ctx: RequestCtx, url: string, o: RequestOptions = {}): Promise<RequestResult> => {
    const { el, evt, store, runtime, error } = ctx;
    if (!url) throw error('11'); // the request needs a URL
    const method = name.toUpperCase();
    const u = new URL(url, location.href);
    const query = u.searchParams;
    // Navigations replace each other even across URLs. Ordinary requests only compete within a runtime.
    const key = ctx.plugin === 'boost' ? '' : method + u.href;
    const hasBody = name[0] === 'p'; // post, put and patch carry a body; get and delete carry a query
    const headers = new Headers({ Accept: 'text/event-stream, text/html, application/json', 'Sigmx-Request': 'true' });
    let body: BodyInit | undefined;
    if (o.contentType !== 'form') {
      const json = JSON.stringify(o.payload ?? untracked(() => store.snapshot(o.filter ?? { exclude: /(^|\.)_/ })));
      if (hasBody) {
        body = json;
        headers.set('Content-Type', 'application/json');
      } else query.set('sigmx', json);
    } else {
      const form = (
        o.selector ? document.querySelector(o.selector) : el instanceof HTMLFormElement ? el : el.closest('form')
      ) as HTMLFormElement | null;
      if (!form) throw error('12', { selector: o.selector }); // no form found
      // A selector can point at a different form. Its submitter alone may override validation and encoding.
      const button = (evt as SubmitEvent | undefined)?.submitter ?? el;
      const submitter =
        (button instanceof HTMLButtonElement || button instanceof HTMLInputElement) &&
        button.form === form &&
        (button.type === 'submit' || button.type === 'image')
          ? button
          : null;
      // A named control can shadow form.reportValidity, form.noValidate or form.enctype.
      if (
        !dom(form, 'hasAttribute', 'novalidate') &&
        !submitter?.hasAttribute('formnovalidate') &&
        !HTMLFormElement.prototype.reportValidity.call(form)
      )
        return;
      const fd = new FormData(form, submitter);
      const encoding = submitter?.getAttribute('formenctype') ?? dom(form, 'getAttribute', 'enctype');
      if (hasBody && encoding?.toLowerCase() === 'multipart/form-data') body = fd;
      else {
        // Native URL-encoded forms send file names and CRLF-normalized fields.
        const field = (v: FormDataEntryValue) => (typeof v === 'string' ? v : v.name).replace(/\r\n?|\n/g, '\r\n');
        const params = hasBody ? new URLSearchParams() : query;
        for (const [k, v] of fd) params.append(field(k), field(v));
        if (hasBody) body = params;
      }
    }
    // The caller's headers go on last, so they replace a default whatever case they are written in.
    for (const [k, v] of new Headers(o.headers)) headers.set(k, v);

    const ac = new AbortController();
    const signal = ac.signal;
    const active = () => !signal.aborted;
    const inflight = requests.get(runtime) ?? new Map<string, AbortController>();
    requests.set(runtime, inflight);
    if (o.abort !== 'none') {
      const previous = inflight.get(key);
      inflight.set(key, ac);
      previous?.abort();
    }
    const forget = ctx.cleanup(() => ac.abort());
    const rid = ++seq;
    const emit = (type: string, extra?: object) => runtime.emit('fetch', { el, type, method, url, rid, ...extra });
    const retry = { attempts: 5, interval: 1000, factor: 2, max: 30_000, ...o.retry };
    const stream: StreamState = {};
    let attempt = 0;
    let wait = retry.interval;
    let last: RequestResult;
    // Set while a response is being applied: what throws then is the page's problem, not the network's.
    let applying = 0;

    emit('started');
    try {
      while (active()) {
        try {
          const res = await fetch(u.href, { method, headers, body, signal });
          if (!res.ok || signal.aborted) void res.body?.cancel().catch(() => {});
          if (signal.aborted) break;
          last = { url: res.url, status: res.status, redirected: res.redirected };
          if (res.status === 304) break;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok) {
            emit('error', { status: res.status });
            if (!retry.onStatusError || signal.aborted) break;
          } else if (!res.body) break;
          else if (ct.includes('text/event-stream')) {
            await readEvents(
              res.body,
              (e) => {
                applying = 1;
                route(runtime, el, e, active);
                applying = 0;
              },
              stream,
              signal,
            );
            if (!o.reconnect || signal.aborted) break;
            // Only a clean end resets backoff. Successful headers can precede a broken body.
            attempt = 0;
            wait = retry.interval;
          } else {
            const text = await res.text();
            if (signal.aborted) break;
            // Response headers `sigmx-<name>` become camel-cased fields of the event: selector, mode, onlyIfMissing.
            const data: Record<string, string> = {};
            for (const [k, v] of res.headers) if (k.startsWith('sigmx-')) data[camel(k.slice(6))] = v;
            applying = 1;
            if (ct.includes('text/html')) runtime.handle('patch-elements', { ...data, elements: text });
            // patch-signals parses the reply as JSON and never runs it as code; a reply that is not JSON fails there.
            else if (ct.includes('application/json')) runtime.handle('patch-signals', { ...data, signals: text });
            break;
          }
        } catch (e) {
          if (signal.aborted) break;
          if (applying) throw e;
        }
        // A network error, a status error with `onStatusError`, or a stream that closed with `reconnect`.
        if (attempt++ >= retry.attempts) throw new Error('9'); // retries exhausted
        // Encode the resume header only on reconnect, including id-only blocks.
        if (stream.id === '') headers.delete('Last-Event-ID');
        else if (stream.id)
          headers.set(
            'Last-Event-ID',
            Array.from(new TextEncoder().encode(stream.id), (b) => String.fromCharCode(b)).join(''),
          );
        if (stream.retry !== undefined) {
          wait = retry.interval = stream.retry;
          delete stream.retry;
        }
        // Cancellation releases the timer immediately, even on long backoffs.
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, wait);
          signal.onabort = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wait = Math.min(wait * retry.factor, retry.max);
      }
    } catch (e: any) {
      emit('error', { message: e?.message }); // the reason travels on the event, not in the error
      throw error('10'); // the request failed
    } finally {
      if (signal.aborted) last = undefined;
      ac.abort(); // releases a still-open body and any pending backoff
      forget();
      emit('finished', last);
      if (inflight.get(key) === ac) inflight.delete(key);
    }
    return last;
  });

// Marked pure so a bundle that imports one verb does not keep the other four.
/** `@get(url, options)`: signals travel in the `sigmx` query parameter. */
export const httpGet = /* @__PURE__ */ make('get');
export const httpPost = /* @__PURE__ */ make('post');
export const httpPut = /* @__PURE__ */ make('put');
export const httpPatch = /* @__PURE__ */ make('patch');
export const httpDelete = /* @__PURE__ */ make('delete');
