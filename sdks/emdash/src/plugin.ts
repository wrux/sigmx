// Helpers for EmDash plugin routes (`/_emdash/api/plugins/<id>/<route>`), native or sandboxed.
//
// EmDash routes do not hand back a WHATWG Response. A JSON route's result is wrapped in
// `{ success, data }`, and a raw route returns `pluginResponse()`, which the host buffers (8 MiB),
// strips of every header outside a short allowlist (so no `sigmx-selector` / `sigmx-mode`), and
// refuses when its type is HTML. `text/event-stream` is allowed, so these helpers answer with one
// buffered batch of sigmx events: HTML travels inside a patch-elements event and signals inside a
// patch-signals event. What cannot work through a plugin route is a long-lived stream; serve that
// from an Astro endpoint in the site instead (see `@sigmx/emdash/server`).
//
// This entry imports only `sigmx/server` and `emdash/plugin`, so it bundles into a sandboxed plugin.
import { type PluginResponse, pluginResponse, type RouteEntry } from 'emdash/plugin';
import {
  type EventOptions,
  type ExecuteScriptOptions,
  fieldsToObject,
  formatEvent,
  type Markup,
  type PatchElementsOptions,
  type PatchSignalsOptions,
  patchElements,
  patchSignals,
  type SchemaIssue,
  type ServerEvent,
  SIGNALS_KEY,
  SignalsError,
  type StandardSchema,
  validateSignals,
} from 'sigmx/server';

export {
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
  SignalsError,
  type StandardSchema,
} from 'sigmx/server';

/** Where EmDash mounts plugin routes. */
export const PLUGIN_API_BASE = '/_emdash/api/plugins';

/**
 * The URL of a plugin route, for `@get` / `@post` in a template.
 * `pluginRouteUrl('guestbook', 'sign')` is `/_emdash/api/plugins/guestbook/sign`.
 */
export const pluginRouteUrl = (pluginId: string, route: string): string =>
  `${PLUGIN_API_BASE}/${encodeURIComponent(pluginId)}/${route.replace(/^\/+/, '')}`;

/**
 * The CSRF header EmDash requires on a private (authenticated) plugin route, for every method:
 * `@post(url, { headers: { 'X-EmDash-Request': '1' } })`. Public routes accept a same-origin
 * request without it; sending it anyway does no harm.
 */
export const CSRF_HEADERS = { 'X-EmDash-Request': '1' } as const;

/** Any number of sigmx events as a raw plugin response, sent as one buffered event stream. */
export const pluginEvents = (...events: ServerEvent[]): PluginResponse =>
  pluginResponse({
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    body: { kind: 'text', value: events.map(formatEvent).join('') },
  });

/**
 * HTML for the client to morph in. EmDash refuses `text/html` from a plugin route and drops the
 * `sigmx-selector` / `sigmx-mode` headers, so the HTML goes out as a patch-elements event instead;
 * `selector` and `mode` travel inside it.
 */
export const pluginHtml = (html: Markup, o?: PatchElementsOptions): PluginResponse =>
  pluginEvents(patchElements(html, o));

/** Signals for the client to merge. Sent as a patch-signals event, so EmDash's JSON envelope never reaches the page. */
export const pluginSignals = (signals: Record<string, unknown>, o?: PatchSignalsOptions): PluginResponse =>
  pluginEvents(patchSignals(signals, o));

/** A JSON error a raw route can send with a real status, which a thrown error cannot do from the sandbox. */
export const pluginError = (status: number, message: string, issues: ReadonlyArray<SchemaIssue> = []): PluginResponse =>
  pluginResponse({
    status,
    headers: { 'content-type': 'application/json' },
    body: { kind: 'text', value: JSON.stringify({ error: message, issues }) },
  });

interface FormDataLike {
  entries: Array<{ name: string; kind: 'text'; value: string } | { name: string; kind: 'file'; [k: string]: unknown }>;
}
const isFormData = (v: unknown): v is FormDataLike =>
  typeof v === 'object' && v !== null && Array.isArray((v as FormDataLike).entries);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The signals a plugin route's `input` carries, whatever its body mode:
 *
 * - an undeclared route or `body: 'none'` on GET and DELETE: the `sigmx` query parameter (or the
 *   plain query of a `contentType: 'form'` GET);
 * - an undeclared route on POST, PUT and PATCH, or `body: 'json'`: the parsed JSON body;
 * - `body: 'text'`: JSON text;
 * - `body: 'form-data'`: the form's fields, a repeated name as an array, a file as EmDash's entry.
 *
 * Throws `SignalsError` (400 when the payload cannot be read, 422 when `schema` rejects it).
 */
export async function readRouteSignals(input: unknown): Promise<Record<string, any>>;
export async function readRouteSignals<T>(input: unknown, schema: StandardSchema<T>): Promise<T>;
export async function readRouteSignals(input: unknown, schema?: StandardSchema<any>): Promise<any> {
  let raw: unknown = input ?? {};
  try {
    if (typeof raw === 'string') raw = raw ? JSON.parse(raw) : {};
    else if (isFormData(raw))
      raw = fieldsToObject(raw.entries.map((e) => [e.name, e.kind === 'text' ? e.value : e] as [string, unknown]));
    else if (isObject(raw) && typeof raw[SIGNALS_KEY] === 'string') raw = JSON.parse(raw[SIGNALS_KEY] as string);
  } catch (e) {
    throw new SignalsError(`could not parse signals: ${(e as Error).message}`, [], 400);
  }
  if (!isObject(raw)) throw new SignalsError('signals must be an object', [], 400);
  return validateSignals(raw, schema);
}

/** A header from either request shape: the native `Request` or the sandbox's plain record. */
const header = (request: unknown, name: string): string | undefined => {
  const h = (request as { headers?: unknown } | undefined)?.headers;
  if (!h) return undefined;
  if (typeof (h as Headers).get === 'function') return (h as Headers).get(name) ?? undefined;
  return (h as Record<string, string>)[name];
};

/** What a sigmx route handler may return. */
export type SigmxReply = ServerEvent | ServerEvent[] | PluginResponse | undefined;

export interface SigmxRouteArgs<S, Ctx> {
  /** The request's signals, validated by `schema` when the route has one. */
  signals: S;
  /** The plugin context: `content`, `storage`, `kv`, `settings`, `log`… */
  ctx: Ctx;
  /** EmDash's route context: `input`, `request`, `requestMeta`, `user`. */
  route: { input: unknown; request: unknown; user?: unknown; [k: string]: unknown };
  /**
   * True when the sigmx client made the request. A route that declares `request` only sees the
   * headers listed in `request.headers`, so add `sigmx-request` there if you rely on this.
   */
  isRequest: boolean;
}

/** EmDash's route options, taken from its own types so they track its permissions and methods. */
type RouteConfig = Extract<RouteEntry, { handler: unknown }>;

export interface SigmxRouteOptions<S, Ctx> {
  methods?: RouteConfig['methods'];
  public?: boolean;
  permission?: RouteConfig['permission'];
  cacheControl?: string;
  /**
   * EmDash's bounded request declaration. Leave it out to take signals from the query on GET and
   * DELETE and from the JSON body otherwise, which is what the sigmx client sends.
   */
  request?: RouteConfig['request'];
  /** A Standard Schema validator (Zod, Valibot, ArkType…); invalid signals get a 422 JSON response. */
  schema?: StandardSchema<S>;
  handler: (args: SigmxRouteArgs<S, Ctx>) => SigmxReply | Promise<SigmxReply>;
}

/**
 * A plugin route that speaks sigmx. It reads and validates the signals, runs `handler`, and sends
 * what it returns (an event, a list of events, or a `pluginResponse()`) as a raw response. The
 * handler is called the same way in a native plugin (one context) and a sandboxed one (route
 * context, then plugin context), so the same code runs in both.
 *
 * ```ts
 * routes: {
 *   search: sigmxRoute({
 *     public: true,
 *     handler: async ({ signals, ctx }) => {
 *       const hits = await find(ctx, String(signals.q ?? ''));
 *       return [patchElements(renderHits(hits)), patchSignals({ searching: false })];
 *     },
 *   }),
 * }
 * ```
 */
export function sigmxRoute<S = Record<string, any>, Ctx = any>(o: SigmxRouteOptions<S, Ctx>) {
  const { handler, schema, ...options } = o;
  return {
    ...options,
    response: 'raw' as const,
    handler: async (first: any, second?: any): Promise<PluginResponse> => {
      // Native: handler(ctx) where ctx carries input and request. Sandboxed: handler(routeCtx, ctx).
      const route = first;
      const ctx = (second ?? first) as Ctx;
      let signals: S;
      try {
        signals = (await readRouteSignals(route.input, schema as StandardSchema<any>)) as S;
      } catch (e) {
        if (e instanceof SignalsError) return pluginError(e.status, e.message, e.issues);
        throw e;
      }
      const reply = await handler({
        signals,
        ctx,
        route,
        isRequest: header(route.request, 'sigmx-request') === 'true',
      });
      if (reply && (reply as PluginResponse).__emdashPluginResponse) return reply as PluginResponse;
      return pluginEvents(...(reply ? ([] as ServerEvent[]).concat(reply as ServerEvent | ServerEvent[]) : []));
    },
  };
}

// Re-exported so plugin code needs one import for its event builders' option types.
export type { EventOptions, ExecuteScriptOptions };
