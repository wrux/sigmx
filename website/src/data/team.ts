// The "fake teammates" hero demo: a small task board, the two made-up teammates who work on it, and
// the markup for cards and feed lines. Shared by HeroTeam.astro (the first render) and /api/team (the
// stream). Styling is Tailwind utilities, written out in full here so Tailwind finds them; a morph
// replaces an element's classes along with its content, so the server always sends the whole set.

export type Who = 'mira' | 'theo' | 'you';
export type Col = 'todo' | 'doing' | 'done';
export type Card = {
  id: string;
  title: string;
  tag: string;
  who: Who;
  col: Col;
  note?: string;
  /** A teammate has picked it up (lifted, in their colour). */
  held?: Who;
  /** It is on its way to another column: what stays behind is a faded, dashed placeholder. */
  lifted?: boolean;
  /** Shipped: mint, struck through, a check and a burst of confetti. */
  shipped?: boolean;
  /** Shipped and on its way off the board: it lifts and fades before it is removed. */
  leaving?: boolean;
};

export const COLS: { id: Col; name: string }[] = [
  { id: 'todo', name: 'Todo' },
  { id: 'doing', name: 'Doing' },
  { id: 'done', name: 'Done' },
];
/** Cards a column holds before the teammates stop adding to it. Columns have a fixed height. */
export const CAPACITY = 3;

export const PEOPLE: Record<Who, { name: string; initial: string }> = {
  mira: { name: 'Mira', initial: 'M' },
  theo: { name: 'Theo', initial: 'T' },
  you: { name: 'You', initial: 'Y' },
};

/** One colour per person, for their avatar, cursor and the cards they hold. */
export const AVATAR: Record<Who, string> = {
  mira: 'bg-[#ff7a6b]',
  theo: 'bg-[#a48bff]',
  you: 'bg-accent',
};
const TAG_DOT: Record<string, string> = {
  docs: 'bg-[#a48bff]',
  bug: 'bg-[#ff7a6b]',
  ui: 'bg-[#f2b33d]',
  core: 'bg-accent',
  review: 'bg-[#4fd1a5]',
  release: 'bg-bright',
  new: 'bg-faint',
  yours: 'bg-accent',
};

export const firstCards = (): Card[] => [
  { id: 'card-1', title: 'Write the launch post', tag: 'docs', who: 'mira', col: 'todo' },
  { id: 'card-2', title: 'Fix the flaky login test', tag: 'bug', who: 'theo', col: 'todo' },
  { id: 'card-3', title: 'Add a dark mode toggle', tag: 'ui', who: 'mira', col: 'todo' },
  { id: 'card-4', title: 'Morph inline SVG icons', tag: 'core', who: 'theo', col: 'doing' },
  { id: 'card-5', title: 'Review the registry PR', tag: 'review', who: 'mira', col: 'doing' },
  { id: 'card-6', title: 'Ship 0.3.0', tag: 'release', who: 'theo', col: 'done' },
];

/** Cards the teammates add while you watch. */
export const NEW_TITLES = [
  'Benchmark the morph',
  'Tidy the changelog',
  'Answer the forum thread',
  'Try the Hono example',
  'Write a test for teleport',
];
export const NOTES = ['on it', 'pairing on this', 'looks good', 'needs a test', 'nice one', 'blocked on review'];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const avatar = (who: Who, size = 'size-[1.1rem] text-[0.55rem]') =>
  `<i class="inline-grid ${size} flex-none place-items-center rounded-full font-bold text-on-accent not-italic ${AVATAR[who]}" title="${PEOPLE[who].name}">${PEOPLE[who].initial}</i>`;

// Which column "move on" sends a card to, read by the button's expression below.
const NEXT_COL = `{ 'col-todo': 'col-doing', 'col-doing': 'col-done', 'col-done': 'col-todo' }`;

// Confetti for a shipped card: each piece starts at the card's centre (Tailwind's starting: variant,
// which applies when the server morphs the pieces in) and flies out to its own spot as it fades.
const CONFETTI = [
  'rounded-full bg-accent translate-x-[46px] translate-y-[-30px]',
  'rounded-[1px] bg-[#4fd1a5] translate-x-[-44px] translate-y-[-26px] rotate-45',
  'rounded-full bg-[#ff7a6b] translate-x-[38px] translate-y-[28px]',
  'rounded-[1px] bg-[#a48bff] translate-x-[-40px] translate-y-[30px] rotate-12',
  'rounded-full bg-[#f2b33d] translate-x-[8px] translate-y-[-44px]',
  'rounded-[1px] bg-bright translate-x-[-10px] translate-y-[40px] -rotate-45',
  'rounded-full bg-accent translate-x-[64px] translate-y-[4px]',
  'rounded-[1px] bg-[#4fd1a5] translate-x-[-62px] translate-y-[-4px] rotate-12',
];
const shippedHtml =
  `<span class="pointer-events-none absolute -top-2 -right-2 z-10 grid size-6 place-items-center rounded-full bg-[#4fd1a5] text-on-accent shadow-[0_0_18px_-2px_#4fd1a5] transition duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] starting:scale-0 starting:-rotate-90 motion-reduce:transition-none"><svg class="size-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-7"/></svg></span>` +
  CONFETTI.map(
    (piece) =>
      `<i class="pointer-events-none absolute top-1/2 left-1/2 size-1.5 opacity-0 transition-[translate,opacity,scale] duration-700 ease-out starting:translate-x-0 starting:translate-y-0 starting:scale-150 starting:opacity-100 motion-reduce:hidden ${piece}"></i>`,
  ).join('');

/**
 * One card, a fixed height whatever it holds: the title clamps at two lines and a note shares the
 * single meta line. It can be dragged to another column (the columns take the drop; see
 * HeroTeam.astro). Held by a teammate, it lifts and takes their colour; shipped, it turns mint with
 * a check and confetti; leaving, it lifts and fades. Its "move on" button is a sigmx expression that
 * travels with it, so a card the server sends works the moment it lands; the move happens in the
 * browser, only into a column with room, and bumping $beat tells the cursors to re-measure.
 */
export const cardHtml = (c: Card) =>
  `<li id="${c.id}"${c.held ? ` data-held="${c.held}"` : ''}${c.lifted ? ' data-lifted' : ''}${c.shipped ? ' data-shipped' : ''}${c.leaving ? ' data-leaving' : ''} draggable="true" data-on:dragstart="$dragging = el.id" data-on:dragend="$dragging = ''" class="group relative grid h-[4.4rem] flex-none cursor-grab content-between rounded-lg active:cursor-grabbing border border-line bg-raised px-2.5 py-2 transition duration-200 starting:translate-y-1 starting:opacity-0 data-held:-rotate-2 data-held:scale-[1.03] data-[held=mira]:border-[#ff7a6b] data-[held=mira]:shadow-[0_10px_24px_-12px_#ff7a6b] data-[held=theo]:border-[#a48bff] data-[held=theo]:shadow-[0_10px_24px_-12px_#a48bff] data-lifted:scale-100 data-lifted:rotate-0 data-lifted:border-dashed data-lifted:opacity-35 data-lifted:shadow-none data-shipped:border-[#4fd1a5] data-shipped:bg-[#4fd1a5]/10 data-shipped:shadow-[0_0_26px_-8px_#4fd1a5] data-leaving:-translate-y-2 data-leaving:scale-95 data-leaving:opacity-0 data-leaving:duration-500 motion-reduce:transition-none">` +
  `<p class="line-clamp-2 pr-4 text-[0.74rem] leading-[1.3] text-bright transition-colors group-data-shipped:text-soft group-data-shipped:line-through group-data-shipped:decoration-[#4fd1a5] group-data-shipped:decoration-2">${esc(c.title)}</p>` +
  `<div class="flex min-w-0 items-center gap-1.5"><span class="inline-flex flex-none items-center gap-1 rounded-full bg-bright/8 px-1.5 font-mono text-[0.55rem] leading-[1.6] text-soft"><i class="size-1.5 rounded-full ${TAG_DOT[c.tag] ?? 'bg-faint'}"></i>${esc(c.tag)}</span>` +
  `<span class="min-w-0 flex-1 truncate text-[0.64rem] text-soft italic">${c.note ? esc(c.note) : ''}</span>${avatar(c.who)}</div>` +
  `<button class="absolute top-1 right-1 grid size-5 cursor-pointer place-items-center rounded text-[0.7rem] text-muted opacity-0 transition group-hover:opacity-100 group-data-shipped:hidden hover:bg-accent hover:text-on-accent focus-visible:opacity-100" aria-label="Move ${esc(c.title)} to the next column" data-on:click="const to = document.getElementById(${NEXT_COL}[el.closest('ul').id]); to.children.length < ${CAPACITY} && (to.append(el.closest('li')), $beat++)">→</button>` +
  `${c.shipped ? shippedHtml : ''}</li>`;

export const logLine = (who: Who, text: string) =>
  `<li class="flex h-[1.1rem] min-w-0 flex-none items-center gap-2 transition duration-300 starting:-translate-y-1 starting:opacity-0 motion-reduce:transition-none">${avatar(who)}<span class="truncate"><b class="font-semibold text-bright">${PEOPLE[who].name}</b> ${esc(text)}</span></li>`;
