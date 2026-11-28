import type { Runtime } from '../kernel/index.js';

export type ServerEvent = { event: string; data: string; id?: string; retry?: number };
type StreamState = { id?: string; retry?: number };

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
    else if (field === 'id') state.id = v;
    else if (field === 'retry' && /^\d+$/.test(v)) state.retry = +v;
  }
  if (data.length) onEvent({ event: event || 'message', data: data.join('\n'), id: state.id, retry: state.retry });
};

export const readEvents = async (
  body: ReadableStream<BufferSource>,
  onEvent: (e: ServerEvent) => void,
): Promise<void> => {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  const state: StreamState = {};
  const sep = /\r?\n\r?\n/g;
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    // Resume the separator search just before the new text: no rescanning of a large partial
    // event. A negative lastIndex counts as 0.
    sep.lastIndex = buffer.length - 3;
    if (done) return parseBlock(buffer, state, onEvent);
    buffer += value;
    // biome-ignore lint/suspicious/noAssignInExpressions: the smallest form of an exec loop that resets lastIndex
    for (let m: RegExpExecArray | null; (m = sep.exec(buffer)); sep.lastIndex = 0) {
      parseBlock(buffer.slice(0, m.index), state, onEvent);
      buffer = buffer.slice(m.index + m[0].length);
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
export const route = (runtime: Runtime, el: Element, e: ServerEvent) => {
  const data = parseFields(e.data);
  runtime.emit('server-event', { el, event: e.event, data });
  runtime.handle(e.event, data);
};
