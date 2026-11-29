import { parseBlock, route } from '../../lib/sse.js';
import { act } from '../def.js';

export type Socket = { send(data: unknown): void; close(): void; readonly socket: WebSocket };

/**
 * `@ws(url, { protocols })` opens a WebSocket whose messages use the server-event wire format
 * (`event <name>` and `data <key> <value>` lines, blank-line separated) and routes them to the
 * same handlers as fetched streams. Returns `{ send, close, socket }`; closed when the element unmounts.
 */
export const websocket = act(
  'ws',
  ({ el, runtime, cleanup }, url: string, o: { protocols?: string | string[] } = {}): Socket => {
    const socket = new WebSocket(new URL(url, location.href.replace(/^http/, 'ws')), o.protocols);
    const close = () => socket.close();
    socket.onmessage = (m) => {
      // Binary frames are not server events. Each block starts afresh: no id or retry carries over.
      if (typeof m.data === 'string')
        for (const block of m.data.split(/\r?\n\r?\n/)) parseBlock(block, {}, (e) => route(runtime, el, e));
    };
    cleanup(close);
    return { send: (d) => socket.send(typeof d === 'string' ? d : JSON.stringify(d)), close, socket };
  },
);
