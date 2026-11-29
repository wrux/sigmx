import { readSignals, sseStream } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import Welcome from '../../../components/examples/chat/Welcome.astro';
import { stopped } from './index';

export const prerender = false;

// New chat: stop anything still streaming, empty the log back to the welcome message (whose
// suggestions reappear because `turn` goes back to 0) and clear the counters.
export const POST: APIRoute = async ({ request }) => {
  const { chatId = '' } = await readSignals(request);
  stopped.add(String(chatId));
  const welcome = await (await AstroContainer.create()).renderToString(Welcome);
  return sseStream((s) => {
    s.patchElements(welcome, { selector: '#chat-log', mode: 'inner' });
    s.patchSignals({ turn: 0, words: 0, thinking: false, draft: '' });
  });
};
