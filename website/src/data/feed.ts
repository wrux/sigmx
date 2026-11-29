// The timeline behind the feed example: thirty seeded posts shared by everyone, plus a little state
// per visitor (their likes, their own posts, and posts that "arrive" while they read). The state
// lives in this module, so it lasts as long as the Worker instance; a real app keeps it in a database.

export interface Post {
  id: number;
  name: string;
  handle: string;
  text: string;
  /** Milliseconds since the epoch. */
  at: number;
  likes: number;
  replies: number;
  mine?: boolean;
}

const people = [
  { name: 'Ada Lovelace', handle: 'ada' },
  { name: 'Grace Hopper', handle: 'grace' },
  { name: 'Linus Torvalds', handle: 'linus' },
  { name: 'Margaret Hamilton', handle: 'margaret' },
  { name: 'Dennis Ritchie', handle: 'dennis' },
  { name: 'Barbara Liskov', handle: 'barbara' },
];
const lines = [
  'Shipped the new morph algorithm. Keyed lists now keep focus and scroll position across updates. #sigmx',
  'Hot take: most single-page apps would be faster as server-rendered HTML with a sprinkle of attributes.',
  'Benchmarked a streaming endpoint at 40k events a second on one Worker. The bottleneck was my laptop fan.',
  'Reviewed @grace’s checkout wizard: server validation per field, the step in the URL, and the back button just works.',
  'Refactored the Astro SDK so the server helpers are plain Fetch API code. Same file runs on Node, Deno and Workers.',
  'Today I learned that data-on-intersect plus a morphed sentinel is a complete infinite scroll. No virtual DOM required.',
  'Documented signal batching. Writes in one task land as one patch, so effects run once. #docs',
  'Reminder: signals starting with an underscore never leave the browser. Great for UI state like open menus.',
  'Pairing with @linus on the docs sidebar. Scroll spy, keyboard navigation and zero client-side routing.',
  'Spent the morning deleting code. The bundle is smaller, the tests are faster, and I am happier. #refactoring',
  'Our dashboard streams 400 ticks per connection and resumes from Last-Event-ID when the network blips.',
  'If your loading state is invisible, your users will click the button again. Make it obvious.',
  'Coffee, then a data table with sorting, filtering and pagination, all rendered on the server. #sigmx',
  'Accessibility is not a feature you add at the end. Start with real buttons and labels.',
  'The best API is the one you do not have to look up twice.',
];

export const PAGE_SIZE = 6;
export const TOTAL = 30;
const seed = (n: number, start: number): Post => ({
  id: n,
  ...people[n % people.length],
  text: lines[(n * 7) % lines.length],
  at: start - (n * 47 + 3) * 60_000 * (n > 12 ? 3 : 1),
  likes: ((n * 37) % 90) + 2,
  replies: (n * 13) % 17,
});

/** One visitor's view of the timeline. */
interface Visitor {
  start: number;
  liked: Set<number>;
  /** Posts shown above the seeded ones, newest first: their own, and arrivals they have loaded. */
  top: Post[];
  /** Posts that arrived but have not been loaded yet (the "new posts" pill). */
  pending: Post[];
  lastArrival: number;
  nextId: number;
}
const visitors = new Map<string, Visitor>();

export const visitor = (id: string): Visitor => {
  let v = visitors.get(id);
  if (!v) {
    const now = Date.now();
    v = { start: now, liked: new Set(), top: [], pending: [], lastArrival: now, nextId: 1000 };
    if (!id) return v; // no id, nothing to remember it by
    const oldest = visitors.keys().next().value;
    if (visitors.size >= 1000 && oldest !== undefined) visitors.delete(oldest); // forget the oldest
    visitors.set(id, v);
  }
  return v;
};

/** Page `p` of the timeline as this visitor sees it; page 0 starts with their own posts. */
export const page = (v: Visitor, p: number): Post[] => {
  const seeded = Array.from({ length: PAGE_SIZE }, (_, i) => p * PAGE_SIZE + i + 1)
    .filter((n) => n <= TOTAL)
    .map((n) => seed(n, v.start));
  return p === 0 ? [...v.top, ...seeded] : seeded;
};

export const isLast = (p: number) => (p + 1) * PAGE_SIZE >= TOTAL;

/** Somebody else posts every 12 seconds or so while the visitor is reading. */
export const arrivals = (v: Visitor): number => {
  const now = Date.now();
  if (now - v.lastArrival > 12_000 && v.pending.length < 9) {
    v.lastArrival = now;
    const n = v.nextId++;
    v.pending.unshift({ ...seed(n, now), id: n, at: now - 5_000, likes: 0, replies: 0 });
  }
  return v.pending.length;
};

export const compose = (v: Visitor, text: string): Post => {
  const post = { id: v.nextId++, name: 'You', handle: 'you', text, at: Date.now(), likes: 0, replies: 0, mine: true };
  v.top.unshift(post);
  return post;
};

/** Finds a post the visitor can see, to re-render it after a like. */
export const find = (v: Visitor, id: number): Post | undefined =>
  v.top.find((p) => p.id === id) ?? (id >= 1 && id <= TOTAL ? seed(id, v.start) : undefined);
