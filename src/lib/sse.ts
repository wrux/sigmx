import type { Runtime } from '../kernel/index.js';

export type ServerEvent = { event: string; data: string; id?: string; retry?: number };
export type StreamState = { id?: string; retry?: number };

/**
 * Parse one blank-line-delimited block of `field: value` lines (the SSE wire format) and pass it to
 * `onEvent` when it has data lines. `id` and `retry` persist in `state` across blocks; comments
 * start with `:` (an empty field name, so they match nothing).
 */
export const parseBlock = (block: string, state: StreamState, onEvent: (e: ServerEvent) => void) => {
  let event = '';
  const data: string[] = [];
  for (const l of block.split(/\r?\n/)) {
    // A line without a colon is all field name; one leading space of the value is dropped.
    const [, field, v] = /^([^:]*):? ?(.*)/s.exec(l) as RegExpExecArray;
    if (field === 'data') data.push(v);
    else if (field === 'event') event = v;
    else if (field === 'id' && !v.includes('\0')) state.id = v;
    else if (field === 'retry' && /^\d+$/.test(v)) state.retry = +v;
  }
  if (data.length) onEvent({ event: event || 'message', data: data.join('\n'), id: state.id, retry: state.retry });
};

export const readEvents = async (
  body: ReadableStream<BufferSource>,
  onEvent: (e: ServerEvent) => void,
  state: StreamState = {},
  signal?: AbortSignal,
): Promise<void> => {
  const reader = body.pipeThrough(new TextDecoderStream(), { signal }).getReader();
  const dispatch = (block: string) => {
    // A previous event in the same chunk may have cancelled this request.
    signal?.throwIfAborted();
    parseBlock(block, state, onEvent);
  };
  let trailingCR = false;
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return dispatch(buffer);
    // Normalise only the new chunk. CRLF can straddle reads.
    const start = buffer.length - 1;
    buffer += (trailingCR ? value.replace(/^\n/, '') : value).replace(/\r\n?/g, '\n');
    trailingCR = value.endsWith('\r');
    for (let i = buffer.indexOf('\n\n', start); i >= 0; i = buffer.indexOf('\n\n')) {
      dispatch(buffer.slice(0, i));
      buffer = buffer.slice(i + 2);
    }
  }
};

/** Event payloads: each data line is `key value`; repeated keys join with newlines. */
export const parseFields = (data: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const l of data.split('\n')) {
    const [, k, v] = /^([^ ]*) ?(.*)/s.exec(l) as RegExpExecArray;
    out[k] = Object.hasOwn(out, k) ? `${out[k]}\n${v}` : v; // own keys only: `toString` is a field like any other
  }
  return out;
};

/** Hand a server event to the page: announced as `server-event`, then run by its handler. */
export const route = (runtime: Runtime, el: Element, e: ServerEvent, active: () => boolean) => {
  const data = parseFields(e.data);
  runtime.emit('server-event', { el, event: e.event, data });
  if (active()) runtime.handle(e.event, data);
};
