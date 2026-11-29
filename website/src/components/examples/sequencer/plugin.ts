// The sequencer's plugins. They are small on purpose: auto mode puts them in the site's main bundle,
// so the synthesiser and the visuals live in engine.ts, fetched with import() only on a page that
// has a sequencer, once it comes near the screen or someone reaches for it.
//
//   data-sequencer                    on the root. Plays the signals while `playing` is true (see
//                                     engine.ts for what it reads, writes and draws). Space plays
//                                     and stops while focus is inside it.
//   @sequencerEdit(track, i, shift)   switches one step of the pattern on screen on or off (a ghost
//                                     note with Shift), and plays it while stopped
import type { Store } from 'sigmx';
import { action, attribute } from 'sigmx';
import type { Engine } from './engine';
import { BASS_CYCLE, plain, type Steps, TRACKS, type Track } from './shared';

let engineModule: Promise<typeof import('./engine')> | undefined;
/** Starts fetching the engine; every later call gets the same promise. */
const load = () => {
  engineModule ??= import('./engine');
  return engineModule;
};

/**
 * Fetches the engine and reports it in `_engine`, a browser-only signal the page shows:
 * `{ state: 'idle' | 'loading' | 'ready' | 'failed', why, kb }`. `why` is what set it off.
 */
const warm = (store: Store, why: string) => {
  if (store.get('_engine.state') === 'idle') store.set('_engine', { state: 'loading', why, kb: 0 });
  return load().then(
    (m) => {
      if (store.get('_engine.state') !== 'ready')
        store.set('_engine', { state: 'ready', why: store.get('_engine.why') || why, kb: m.transferKb() });
      return m;
    },
    (err) => {
      store.set('_engine.state', 'failed');
      throw err;
    },
  );
};

/** One sequencer on the page: its root, its audio context once a gesture allowed one, its engine once loaded. */
interface Session {
  el: HTMLElement;
  ac?: AudioContext;
  engine?: Promise<Engine>;
}
const sessions = new WeakMap<Store, Session>();

/**
 * Browsers only start audio inside a user gesture, and the engine may still be downloading when the
 * first click lands. So the plugin makes and resumes the AudioContext itself, synchronously in that
 * gesture, and hands it to the engine when it arrives.
 */
const unlock = (s: Session) => {
  s.ac ??= new AudioContext({ latencyHint: 'interactive' });
  if (s.ac.state === 'suspended') s.ac.resume();
  return s.ac;
};
const engineOf = (store: Store, s: Session) => {
  s.engine ??= warm(store, 'a click').then((m) => new m.Engine(store, s.el, unlock(s)));
  return s.engine;
};

export const sequencerEdit = action({
  name: 'sequencerEdit',
  call({ store, report }, track: Track, i: number, shift = false) {
    if (!TRACKS.includes(track) || !(i >= 0 && i < 16)) return;
    const path = `patterns.${store.get('edit') ?? 'A'}.${track}`;
    const steps: Steps = plain(store.get(path)) ?? Array(16).fill(track === 'bass' ? null : 0);
    if (track === 'bass') {
      // Bass steps walk through the scale: rest, root, ♭3, 4, 5, ♭7, octave; Shift walks back.
      const k = BASS_CYCLE.indexOf(steps[i] ?? null);
      steps[i] = BASS_CYCLE[(k + (shift ? BASS_CYCLE.length - 1 : 1)) % BASS_CYCLE.length];
    } else {
      const level = (steps[i] ?? 0) % 10;
      steps[i] = shift ? (level === 1 ? 0 : 1) : level ? 0 : 2;
    }
    store.set(path, steps);
    const v = steps[i];
    const s = sessions.get(store);
    if (s && !store.get('playing') && v !== null && v !== 0)
      engineOf(store, s).then((e) => e.preview(track, v), report);
  },
});

export const sequencer = attribute({
  name: 'sequencer',
  literal: true,
  value: 'forbidden',
  mount(ctx) {
    const { store } = ctx;
    const el = ctx.el as HTMLElement;
    const s: Session = { el };
    sessions.set(store, s);
    if (!store.has('_engine')) store.set('_engine', { state: 'idle', why: '', kb: 0 });

    // Fetch the engine before it is needed: when the sequencer nears the screen, or a pointer or
    // focus arrives first. A gesture inside also makes the AudioContext while the browser allows it.
    const near = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && warm(store, 'it came into view').catch(ctx.report),
      { rootMargin: '400px' },
    );
    near.observe(el);
    ctx.listen(el, 'pointerenter', () => warm(store, 'a pointer arrived').catch(ctx.report));
    ctx.listen(el, 'focusin', () => warm(store, 'focus arrived').catch(ctx.report));
    ctx.listen(el, 'pointerdown', () => unlock(s), { capture: true });

    ctx.effect(() => {
      const playing = !!store.get('playing');
      // Outside the effect, so the engine's own reads do not subscribe it.
      queueMicrotask(() => {
        if (!playing) return s.engine?.then((e) => e.stop());
        engineOf(store, s).then(
          (e) => store.get('playing') && e.start(),
          (err) => {
            ctx.report(err);
            store.set('playing', false);
          },
        );
      });
    });

    ctx.listen(el, 'keydown', (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      unlock(s);
      store.set('playing', !store.get('playing'));
    });

    return () => {
      near.disconnect();
      sessions.delete(store);
      if (s.engine) s.engine.then((e) => e.close());
      else s.ac?.close();
    };
  },
});
