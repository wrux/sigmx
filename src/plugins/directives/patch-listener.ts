import { withTiming } from '../../kernel/index.js';
import { dir } from '../def.js';

/**
 * Runs after signals change, with the patch as `patch`. A key narrows it to one path:
 * `on-signal-patch:user.name="..."`.
 */
export const onSignalPatch = dir(
  'on-signal-patch',
  20,
  ({ key, cased, mods, evaluate, listen, cleanup }) => {
    const path = key && cased();
    let running = false;
    const run = withTiming(
      (patch: Record<string, any>) => {
        if (running) return;
        running = true;
        try {
          evaluate(undefined, patch);
        } finally {
          running = false;
        }
      },
      mods,
      cleanup,
    );
    listen(document, 'sigmx-signal-patch', ({ detail }: CustomEvent) => {
      // Does the patch touch `path`? A removed ancestor (null) counts: everything under it changed.
      let cur = detail;
      for (const k of path ? path.split('.') : []) {
        if (cur === null) break;
        if (typeof cur !== 'object' || !(k in cur)) return;
        cur = cur[k];
      }
      run(detail);
    });
  },
  ['patch'],
);
