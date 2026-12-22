// Live content: pages that update when an editor changes something in the EmDash admin.
//
// Two halves meet on an in-process bus:
// - `createPlugin()`, the runtime of the native `sigmx-live` plugin (register it with `sigmxLive()`
//   from `@sigmx/emdash`), turns EmDash's content hooks into change notices;
// - `liveContent()` answers an Astro endpoint with a long-lived event stream that calls `render`
//   whenever a matching notice arrives.
//
// The bus is a process-wide singleton, so this works wherever the site runs as one process (Node).
// On Cloudflare Workers each isolate has its own bus and an edit reaches only the streams that
// happen to share its isolate; carrying notices between isolates would need a Durable Object.
import { definePlugin } from 'emdash';
import { getRequestContext, runWithContext } from 'emdash/request-context';
import {
  type EventOptions,
  type ExecuteScriptOptions,
  executeScript,
  formatEvent,
  type Markup,
  type PatchElementsOptions,
  type PatchSignalsOptions,
  patchElements,
  patchSignals,
  removeElements,
  removeSignals,
  type ServerEvent,
  SSE_HEADERS,
} from 'sigmx/server';

export const LIVE_PLUGIN_ID = 'sigmx-live';
export const LIVE_PLUGIN_VERSION = '0.3.0';

export type ContentChangeKind = 'save' | 'publish' | 'unpublish' | 'delete' | 'restore' | 'schedule' | 'unschedule';

/** One change to one entry, as the content hooks report it. */
export interface ContentChange {
  kind: ContentChangeKind;
  collection: string;
  id: string;
  /** The entry's slug when the hook reports it (not on delete). */
  slug?: string | null;
  at: number;
}

type Listener = (change: ContentChange) => void;

// One bus per process, even when the bundler loads this module twice (once through EmDash's
// plugin loader, once through an endpoint).
const BUS = Symbol.for('sigmx.emdash.live');
const g = globalThis as Record<symbol, unknown>;
if (!g[BUS]) g[BUS] = new Set<Listener>();
const listeners = g[BUS] as Set<Listener>;

/** Announce a change. The plugin calls this from its hooks; call it yourself for changes EmDash does not hook. */
export const emitContentChange = (change: Omit<ContentChange, 'at'> & { at?: number }): void => {
  const full = { at: Date.now(), ...change };
  for (const fn of listeners) {
    try {
      fn(full);
    } catch (e) {
      console.error('[sigmx-live] listener failed:', e);
    }
  }
};

/** Listen for changes; returns the function that stops listening. */
export const onContentChange = (fn: Listener): (() => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** Which changes a stream cares about. Every given field must match; an array matches any of its values. */
export interface ChangeFilter {
  collection?: string | string[];
  id?: string | string[];
  slug?: string | string[];
  kind?: ContentChangeKind | ContentChangeKind[];
}

const has = (want: string | string[] | undefined, value: string | null | undefined) =>
  want === undefined || (value != null && ([] as string[]).concat(want).includes(value));

export const matchesChange = (filter: ChangeFilter | ((c: ContentChange) => boolean), c: ContentChange): boolean =>
  typeof filter === 'function'
    ? filter(c)
    : has(filter.collection, c.collection) &&
      has(filter.id, c.id) &&
      has(filter.slug, c.slug) &&
      has(filter.kind, c.kind);

const str = (v: unknown): string | undefined =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : undefined;

/** A hook event as a change notice, or nothing when it names no entry. */
export const changeFromHook = (kind: ContentChangeKind, event: any): ContentChange | undefined => {
  const content = event?.content ?? {};
  const id = str(event?.id) ?? str(content.id);
  if (!id || typeof event?.collection !== 'string') return undefined;
  return { kind, collection: event.collection, id, slug: str(content.slug) ?? null, at: Date.now() };
};

const HOOKS: Record<string, ContentChangeKind> = {
  'content:afterSave': 'save',
  'content:afterPublish': 'publish',
  'content:afterUnpublish': 'unpublish',
  'content:afterDelete': 'delete',
  'content:afterRestore': 'restore',
  'content:afterSchedule': 'schedule',
  'content:afterUnschedule': 'unschedule',
};

/** The plugin's runtime: one hook per kind of change, each announcing it on the bus. */
export function createPlugin() {
  const hooks: Record<string, (event: unknown) => Promise<void>> = {};
  for (const [hook, kind] of Object.entries(HOOKS))
    hooks[hook] = async (event) => {
      const change = changeFromHook(kind, event);
      if (change) emitContentChange(change);
    };
  return definePlugin({
    id: LIVE_PLUGIN_ID,
    version: LIVE_PLUGIN_VERSION,
    capabilities: ['content:read'],
    hooks: hooks as any,
  });
}

/** The writer `render` gets: the sigmx event builders, bound to one open stream. */
export interface LiveStream {
  readonly closed: boolean;
  send(event: ServerEvent): void;
  patchElements(html: Markup, o?: PatchElementsOptions): void;
  removeElements(selector: string, o?: EventOptions): void;
  patchSignals(signals: Record<string, unknown> | string, o?: PatchSignalsOptions): void;
  removeSignals(paths: string[], o?: EventOptions): void;
  executeScript(script: string, o?: ExecuteScriptOptions): void;
}

export interface LiveContentOptions {
  /** The endpoint's request. Its abort signal ends the stream when the visitor leaves. */
  request: Request;
  /** The changes to react to. Default: every change. */
  filter?: ChangeFilter | ((change: ContentChange) => boolean);
  /**
   * Send what changed. `changes` holds the notices gathered since the last call (several hooks fire
   * for one edit, so they are batched); it is empty for the first call when `initial` is set.
   * Read content here as you would in a page: each call runs in a fresh EmDash request context, so
   * it sees the published state now, not what the stream's request cached when it opened.
   */
  render: (args: { changes: ContentChange[]; stream: LiveStream }) => void | Promise<void>;
  /** Call `render` once as soon as the stream opens, to catch up on edits made since the page rendered. Default false. */
  initial?: boolean;
  /** Milliseconds to gather notices before rendering. Default 150. */
  debounce?: number;
  /** Milliseconds between keep-alive comments, so proxies do not close an idle stream. Default 20000. */
  heartbeat?: number;
}

/**
 * A long-lived event stream that re-renders when matching content changes. Answer an Astro
 * endpoint with it and open it from the page with `@get(url, { reconnect: true })`.
 *
 * ```ts
 * export const GET: APIRoute = ({ request, params }) =>
 *   liveContent({
 *     request,
 *     filter: { collection: 'posts', slug: params.slug },
 *     render: async ({ stream }) => {
 *       const { entry } = await getEmDashEntry('posts', params.slug!);
 *       stream.send(await componentPatch(PostBody, { props: { post: entry } }));
 *     },
 *   });
 * ```
 */
export const liveContent = (o: LiveContentOptions): Response => {
  const encoder = new TextEncoder();
  const debounce = o.debounce ?? 150;
  // The request context this stream opened in, minus what goes stale or must not leak: each
  // render gets a copy, so EmDash's per-request query cache starts empty every time.
  const base = getRequestContext();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let open = true;
  let pending: ContentChange[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  const { signal } = o.request;

  const write = (text: string) => {
    if (!open) return;
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      close();
    }
  };
  const stream: LiveStream = {
    get closed() {
      return !open;
    },
    send: (e) => write(formatEvent(e)),
    patchElements: (h, po) => write(formatEvent(patchElements(h, po))),
    removeElements: (s, eo) => write(formatEvent(removeElements(s, eo))),
    patchSignals: (s, so) => write(formatEvent(patchSignals(s, so))),
    removeSignals: (p, eo) => write(formatEvent(removeSignals(p, eo))),
    executeScript: (s, xo) => write(formatEvent(executeScript(s, xo))),
  };

  const fresh = () => ({ ...(base ?? {}), editMode: false, preview: undefined, siteSettings: undefined });
  const run = async (changes: ContentChange[]) => {
    running = true;
    try {
      await Promise.resolve(); // Allow immediate cancellation before starting the producer.
      if (open) await runWithContext(fresh() as any, () => o.render({ changes, stream }));
    } catch (e) {
      console.error('[sigmx-live] render failed:', e);
    } finally {
      running = false;
      if (pending.length && timer === undefined) flush();
    }
  };
  const flush = () => {
    timer = undefined;
    if (running) return; // Keep accumulating one batch until the current render settles.
    const changes = pending;
    pending = [];
    run(changes);
  };
  function close() {
    if (!open) return;
    open = false;
    signal?.removeEventListener('abort', close);
    stop();
    pending = [];
    if (timer !== undefined) clearTimeout(timer);
    clearInterval(beat);
    try {
      controller.close();
    } catch {}
  }

  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
    cancel: () => close(),
  });
  const beat = setInterval(() => {
    if (Number(controller.desiredSize) > 0) write(': keep-alive\n\n');
  }, o.heartbeat ?? 20_000);
  const stop = onContentChange((change) => {
    if ((o.filter && !matchesChange(o.filter, change)) || !open) return;
    if (pending.push(change) === 1) timer = setTimeout(flush, debounce);
  });
  if (signal?.aborted) close();
  else signal?.addEventListener('abort', close, { once: true });
  // A first comment flushes the headers, so the client sees the stream open at once.
  write(': open\n\n');
  if (o.initial) run([]);
  return new Response(body, { headers: { ...SSE_HEADERS, 'x-accel-buffering': 'no' } });
};
