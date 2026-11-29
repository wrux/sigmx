// Navigate the page from the server: after a save, send the reader to what they just made.
//
//   event: sigmx-location
//   data: path /listings/42
//   data: replace true        optional: replace the history entry instead of adding one
//   data: delay 900           optional: wait this many milliseconds first (to let a toast be read)
//
// Only same-origin destinations are followed. The path is resolved against the current page and
// anything that lands on another origin is ignored, including the tricky forms browsers treat as
// another host (`//evil.example`, `/\evil.example`). Validate the target on the server as well.
import { handler } from 'sigmx';

/** The URL to go to, or undefined if `path` would leave this origin. */
export const sameOrigin = (path: string): URL | undefined => {
  if (!path) return;
  try {
    const url = new URL(path, window.location.href);
    return url.origin === window.location.origin ? url : undefined;
  } catch {
    return;
  }
};

export const location = handler({
  name: 'location',
  handle: (_, { path = '', replace, delay }) => {
    const url = sameOrigin(path);
    if (!url) return;
    const go = () => (replace === 'true' ? window.location.replace(url) : window.location.assign(url));
    const ms = Number(delay) || 0;
    if (ms > 0) setTimeout(go, ms);
    else go();
  },
});
