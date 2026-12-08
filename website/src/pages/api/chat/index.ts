import { readSignals, sseStream } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { formatPlain, formatReply } from '../../../components/examples/chat/format';
import Message from '../../../components/examples/chat/Message.astro';
import sizes from '../../../data/sizes.json';

export const prerender = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Conversations whose Stop button was pressed, by chatId; the stream checks it between words. */
export const stopped = new Set<string>();

interface Tool {
  name: string;
  icon: string;
  /** The headline value and a line under it, for the card. */
  result: string;
  detail: string;
}

const kb = (prefix: string) => {
  const b = sizes.bundles.find((x) => x.name.startsWith(prefix));
  return b ? `${(b.brotli / 1024).toFixed(1)} KB` : '?';
};

// The "model": canned replies in plain text with light markdown, which format.ts renders.
const think = (prompt: string): { reply: string; tool?: Tool } => {
  const p = prompt.toLowerCase();
  if (p.includes('time') || p.includes('clock')) {
    const now = new Date();
    return {
      tool: {
        name: 'clock',
        icon: '🕒',
        result: now.toLocaleTimeString('en-GB', { timeZone: 'UTC' }),
        detail: `UTC · ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`,
      },
      reply:
        'It is **' +
        now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) +
        ' UTC** on the server.\n\nThe card above came from a custom `sigmx-tool` event: the server sent it twice, once as running and once with the result, before a single word of this reply.',
    };
  }
  if (p.includes('weather'))
    return {
      tool: { name: 'weather', icon: '🌦️', result: '17 °C', detail: 'Bristol · light rain · wind 12 km/h' },
      reply:
        'Light rain in Bristol, so take a coat. Everything you see arrived over **one event stream**:\n\n- the tool card, from a custom event and a handler on the page\n- this text, morphed in place word by word\n- the typing indicator, switched off by a signal patch at the end',
    };
  if (p.includes('bundle') || (p.includes('sigmx') && (p.includes('big') || p.includes('size'))))
    return {
      reply: `The compact standalone bundle is **${kb('compact standalone, shipped')}** brotli with 40 plugins. The full build with all 50 plugins is **${kb('full standalone, shipped')}**. The minimal preset is **${kb('minimal preset')}**, and there are no runtime dependencies.\n\nInstall it with:\n\n\`\`\`\nnpm install sigmx\n\`\`\`\n\nEvery number on the bundle-sizes page is measured from the real source.`,
    };
  if (p.includes('how') || p.includes('sigmx'))
    return {
      reply:
        'This chat is **one form and one endpoint**. When you send a message:\n\n1. The server appends your bubble and an empty reply bubble.\n2. Every word re-sends the whole reply as HTML, and the morph updates it by id.\n3. When the reply ends, the bubble is morphed once more to add its footer and the `Copy` button.\n\n**Stop** posts to `/api/chat/stop`, which flips a flag the stream checks between words. The formatting you are reading is rendered on the server, after escaping, so nothing you type can inject markup.',
    };
  return {
    reply: `You said “${prompt}”. I have no model behind me, only canned replies, but you can try:\n\n- **the time**, for a clock tool call\n- **the weather**, for another tool card\n- **how this works**, for a numbered list\n- **bundle size**, for a code block`,
  };
};

export const POST: APIRoute = async ({ request }) => {
  const { draft = '', chatId = '', turn = 0 } = await readSignals(request);
  const text = String(draft).trim().slice(0, 2000);
  const container = await AstroContainer.create();
  const render = (props: Record<string, unknown>) => container.renderToString(Message, { props });
  return sseStream(async (s) => {
    if (!text) return;
    stopped.delete(chatId);
    const n = Number(turn) * 2;
    const id = `m-${n + 1}`;
    s.patchElements(await render({ id: `m-${n}`, role: 'user', html: formatPlain(text) }), {
      selector: '#chat-log',
      mode: 'append',
    });
    s.patchSignals({ draft: '', thinking: true, words: 0, turn: Number(turn) + 1 });
    await sleep(300);
    const { reply, tool } = think(text);
    if (tool) {
      // The same event twice: the handler creates the card, then fills it in.
      const card = [`id tool-${id}`, `name ${tool.name}`, `icon ${tool.icon}`, `after m-${n}`];
      s.send({ event: 'sigmx-tool', lines: [...card, 'status running'] });
      const ms = 350 + Math.round(Math.random() * 400);
      await sleep(ms);
      s.send({
        event: 'sigmx-tool',
        lines: [...card, 'status done', `ms ${ms}`, `result ${tool.result}`, `detail ${tool.detail}`],
      });
      await sleep(250);
    }
    s.patchElements(await render({ id, role: 'assistant', html: '' }), { selector: '#chat-log', mode: 'append' });
    // Words and the whitespace between them, so line breaks survive for the formatter.
    const tokens = reply.split(/(\s+)/);
    let out = '';
    let words = 0;
    for (const t of tokens) {
      if (stopped.has(chatId) || s.closed) break;
      out += t;
      if (!t.trim()) continue;
      // Idempotent: the whole reply is re-sent and morphed, so a dropped event is harmless.
      s.patchElements(formatReply(out), { selector: `#${id}-text`, mode: 'inner' });
      s.patchSignals({ words: ++words });
      await sleep(35 + Math.random() * 55);
    }
    // The finished bubble: the full reply (or what was said before Stop) with its footer.
    s.patchElements(
      await render({ id, role: 'assistant', html: formatReply(out), done: true, stopped: stopped.has(chatId) }),
    );
    s.patchSignals({ thinking: false });
    stopped.delete(chatId);
  });
};
