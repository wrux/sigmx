import { sseStream } from '@sigmx/emdash/server';
import type { APIRoute } from 'astro';
import { loadPosts, renderDigestRow, words } from '../../lib/posts';

export const prerender = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// A long-lived event stream from an Astro endpoint: one row per post, appended as it is "read",
// with the progress bar and running total updated alongside. Plugin routes cannot do this
// (EmDash buffers their responses), which is why it lives in src/pages.
export const GET: APIRoute = () =>
  sseStream(async (s) => {
    const posts = await loadPosts();
    s.patchElements('<ul id="digest" class="list"></ul>');
    s.patchSignals({ reading: true, progress: 0, total: 0 });
    let total = 0;
    for (const [i, post] of posts.entries()) {
      await sleep(350);
      if (s.closed) return;
      total += words(post);
      s.patchElements(renderDigestRow(post), { selector: '#digest', mode: 'append' });
      s.patchSignals({ progress: Math.round(((i + 1) / posts.length) * 100), total });
    }
    s.patchSignals({ reading: false });
  });
