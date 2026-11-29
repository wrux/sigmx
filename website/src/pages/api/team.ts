import { readSignals, sseStream } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { CAPACITY, type Card, type Col, cardHtml, firstCards, logLine, NEW_TITLES, NOTES } from '../../data/team';

// The "fake teammates" hero demo. GET streams two made-up teammates working on the board for a couple
// of minutes, each in their own loop: where their cursor is (a signal naming an element), cards they
// pick up and carry (removed and appended by id), notes and titles they type (the card morphed a
// letter at a time), and an activity feed (prepended). They only touch the cards they act on, so
// whatever the visitor does elsewhere on the board stays. Columns are a fixed height, so the
// teammates never fill one past CAPACITY. POST adds the visitor's own card.
export const prerender = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
// One stream's length. The page opens at most a few per visit, only while the board is on screen, and
// cancels the open one when it scrolls away or the tab is hidden (see HeroTeam.astro).
const LENGTH = 60_000;
const NEXT: Record<Col, Col> = { todo: 'doing', doing: 'done', done: 'todo' };
const NAME: Record<Col, string> = { todo: 'Todo', doing: 'Doing', done: 'Done' };

export const GET: APIRoute = async ({ request }) => {
  const signals = await readSignals(request);
  // Nobody is looking (the board scrolled away or the tab is hidden): this request exists only to
  // replace, and so cancel, the stream that was open. Answer at once and do no work.
  if (signals.watching === false)
    return sseStream((s) => {
      s.patchSignals({ online: false, connecting: false, miraat: '', theoat: '', miraghost: '', theoghost: '' });
    });
  // The shipped count carries on from the page's signal, so it keeps climbing across reconnects.
  let shipped = Number(signals.shipped) || 0;
  const cards = firstCards();
  const titles = [...NEW_TITLES].sort(() => Math.random() - 0.5);
  let beat = 0;
  const taken = new Map<string, string>(); // the card each teammate is working on, so the other leaves it alone
  let added = 0;

  return sseStream(async (s) => {
    const end = Date.now() + LENGTH;
    const morph = (c: Card) => s.patchElements(cardHtml(c));
    const log = (who: 'mira' | 'theo', text: string) =>
      s.patchElements(logLine(who, text), { selector: '#team-log', mode: 'prepend' });
    // Point a teammate's cursor at an element (by id) and say what they are up to. The idle drift the
    // page adds is zeroed, so grabs and drops land exactly.
    const point = (who: 'mira' | 'theo', at: string, act: string) =>
      s.patchSignals({ [`${who}at`]: at, [`${who}act`]: act, [`${who}nx`]: 0, [`${who}ny`]: 0, beat: ++beat });
    const room = (col: Col) => cards.filter((c) => c.col === col).length < CAPACITY;

    const move = async (who: 'mira' | 'theo') => {
      const c = pick(
        cards.filter(
          (c) =>
            !c.held &&
            ![...taken.values()].includes(c.id) &&
            room(NEXT[c.col]) &&
            (c.col !== 'done' || Math.random() < 0.2),
        ),
      );
      if (!c) return;
      taken.set(who, c.id);
      // The card counts in its new column from now on, so the other teammate cannot fill that slot
      // during the couple of seconds the drag takes.
      const to = NEXT[c.col];
      c.col = to;
      // Reach the card and pick it up: it lifts in their colour.
      point(who, c.id, 'grabbing');
      await sleep(750);
      c.held = who;
      morph(c);
      await sleep(350);
      // Drag it: a copy rides on their cursor (the ghost signal) while a dashed placeholder stays behind,
      // and the cursor glides to the slot the card will take in the next column.
      c.held = undefined;
      c.lifted = true;
      morph(c);
      s.patchSignals({ [`${who}ghost`]: c.title });
      point(who, `col-${to}`, 'dragging');
      await sleep(950);
      // Drop it: the placeholder goes, the card lands where the ghost is, and the ghost goes.
      s.removeElements(`#${c.id}`);
      c.lifted = false;
      s.patchElements(cardHtml(c), { selector: `#col-${to}`, mode: 'append' });
      s.patchSignals({ [`${who}ghost`]: '' });
      point(who, c.id, 'dropped');
      log(who, `moved “${c.title}” to ${NAME[to]}`);
    };

    const note = async (who: 'mira' | 'theo') => {
      const c = pick(cards.filter((c) => !c.held && ![...taken.values()].includes(c.id)));
      if (!c) return;
      taken.set(who, c.id);
      point(who, c.id, 'typing');
      await sleep(800);
      c.held = who;
      const text = pick(NOTES.filter((n) => n !== c.note));
      for (let i = 1; i <= text.length; i++) {
        c.note = text.slice(0, i);
        morph(c);
        await sleep(55 + Math.random() * 70);
      }
      c.held = undefined;
      morph(c);
      log(who, `commented on “${c.title}”`);
    };

    const add = async (who: 'mira' | 'theo') => {
      const title = titles[added % titles.length];
      const c: Card = { id: `card-n${++added}`, title: '', tag: 'new', who, col: 'todo', held: who };
      cards.push(c); // counted in Todo straight away, for the same reason as a move
      point(who, 'col-todo', 'adding a card');
      await sleep(800);
      s.patchElements(cardHtml(c), { selector: '#col-todo', mode: 'append' });
      point(who, c.id, 'typing');
      for (let i = 1; i <= title.length; i++) {
        c.title = title.slice(0, i);
        morph(c);
        await sleep(45 + Math.random() * 60);
      }
      c.held = undefined;
      morph(c);
      log(who, `added “${title}”`);
    };

    // Shipping keeps Done from filling up: the oldest card there is shipped (mint, a check, confetti),
    // the shipped count goes up, then the card lifts away and is removed.
    const ship = async (who: 'mira' | 'theo') => {
      const c = cards.find((c) => c.col === 'done' && !c.held && ![...taken.values()].includes(c.id));
      if (!c) return;
      taken.set(who, c.id);
      point(who, c.id, 'shipping');
      await sleep(800);
      c.shipped = true;
      morph(c);
      s.patchSignals({ shipped: ++shipped });
      log(who, `shipped “${c.title}”`);
      await sleep(1400);
      c.leaving = true;
      morph(c);
      await sleep(520);
      s.removeElements(`#${c.id}`);
      cards.splice(cards.indexOf(c), 1);
      point(who, 'col-done', 'shipped');
    };

    const work = async (who: 'mira' | 'theo', delay: number) => {
      await sleep(delay);
      // s.closed: the page cancelled the stream or went away, so stop working at once.
      while (Date.now() < end && !s.closed) {
        taken.delete(who); // free last turn's card
        const r = Math.random();
        const done = cards.filter((c) => c.col === 'done').length;
        // A full Done column always ships; one short of full ships often.
        await (done >= CAPACITY || (done >= CAPACITY - 1 && r < 0.45)
          ? ship(who)
          : r < 0.55
            ? move(who)
            : r < 0.82
              ? note(who)
              : room('todo') && cards.length < CAPACITY * 3 - 1
                ? add(who)
                : move(who));
        // Idle between actions. A blank action lets the page's own drift take over (no traffic for
        // that); now and then their eyes wander to another card first.
        if (Math.random() < 0.3 && cards.length) point(who, pick(cards).id, 'reading');
        else s.patchSignals({ [`${who}act`]: '' });
        await sleep(1100 + Math.random() * 1700);
      }
    };

    s.patchSignals({ online: true, connecting: false });
    // A fresh board each stream, so what the server knows matches what the page shows.
    for (const col of ['todo', 'doing', 'done'] as Col[])
      s.patchElements(
        cards
          .filter((c) => c.col === col)
          .map(cardHtml)
          .join(''),
        { selector: `#col-${col}`, mode: 'inner' },
      );
    log('mira', 'joined the board');
    log('theo', 'joined the board');
    await Promise.all([work('mira', 400), work('theo', 1500)]);
    // The page reconnects when it sees online go false, and the next stream starts a new board.
    s.patchSignals({ online: false, miraat: '', theoat: '', miraghost: '', theoghost: '', beat: ++beat });
  });
};

/** The visitor adds a card: rendered here, appended to Todo, and the input cleared. */
export const POST: APIRoute = async ({ request }) => {
  const title = String((await readSignals(request)).newcard ?? '')
    .trim()
    .slice(0, 60);
  return sseStream((s) => {
    if (!title) return;
    const c: Card = { id: `card-u${Date.now().toString(36)}`, title, tag: 'yours', who: 'you', col: 'todo' };
    s.patchElements(cardHtml(c), { selector: '#col-todo', mode: 'append' });
    s.patchSignals({ newcard: '', beat: Date.now() }); // any new beat makes the cursors re-measure
    s.patchElements(logLine('you', `added “${title}”`), { selector: '#team-log', mode: 'prepend' });
  });
};
