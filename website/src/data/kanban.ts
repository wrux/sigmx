// The kanban example's data: the columns, people and labels, a seed board of fifteen cards, and the
// operations the endpoints call. Each visitor gets their own board, kept in a Map keyed by the
// `boardId` signal their page made up, so nobody moves anybody else's cards. A Worker isolate's
// memory is not durable, so a board lasts as long as the isolate does; a real app would keep it in
// a database (D1, a Durable Object) behind the same functions.

export type ColumnId = 'backlog' | 'progress' | 'review' | 'done';
export type Priority = 'urgent' | 'high' | 'medium' | 'low';

export interface Card {
  id: string;
  /** Shown as ATL-<n>. */
  n: number;
  title: string;
  description: string;
  labels: string[];
  assignee: string;
  /** yyyy-mm-dd, or '' for none. */
  due: string;
  priority: Priority;
}
export interface Board {
  columns: Record<ColumnId, Card[]>;
  next: number;
  /** The last deleted card, so the toast's Undo can put it back. */
  trash?: { card: Card; column: ColumnId; index: number };
}
export interface Filter {
  q: string;
  who: string;
}

// Class names are written out in full so Tailwind finds them.
export const COLUMNS: { id: ColumnId; name: string; dot: string }[] = [
  { id: 'backlog', name: 'Backlog', dot: 'bg-faint' },
  { id: 'progress', name: 'In progress', dot: 'bg-warm' },
  { id: 'review', name: 'Review', dot: 'bg-sky-400' },
  { id: 'done', name: 'Done', dot: 'bg-good' },
];

export const PEOPLE: { id: string; name: string; initials: string; tone: string }[] = [
  { id: 'maya', name: 'Maya Chen', initials: 'MC', tone: 'bg-violet-500/25 text-violet-200 ring-violet-400/40' },
  { id: 'tom', name: 'Tom Okafor', initials: 'TO', tone: 'bg-sky-500/25 text-sky-200 ring-sky-400/40' },
  { id: 'priya', name: 'Priya Nair', initials: 'PN', tone: 'bg-rose-500/25 text-rose-200 ring-rose-400/40' },
  { id: 'sam', name: 'Sam Rivera', initials: 'SR', tone: 'bg-emerald-500/25 text-emerald-200 ring-emerald-400/40' },
  { id: 'lena', name: 'Lena Fischer', initials: 'LF', tone: 'bg-amber-500/25 text-amber-200 ring-amber-400/40' },
];

export const LABELS: { id: string; name: string; tone: string }[] = [
  { id: 'bug', name: 'Bug', tone: 'bg-bad/15 text-[#ff8a8d]' },
  { id: 'feature', name: 'Feature', tone: 'bg-sky-400/15 text-sky-300' },
  { id: 'design', name: 'Design', tone: 'bg-violet-400/15 text-violet-300' },
  { id: 'docs', name: 'Docs', tone: 'bg-warm/15 text-warm' },
  { id: 'infra', name: 'Infra', tone: 'bg-teal-400/15 text-teal-300' },
  { id: 'perf', name: 'Perf', tone: 'bg-accent-low text-accent' },
];

export const PRIORITIES: { id: Priority; name: string }[] = [
  { id: 'urgent', name: 'Urgent' },
  { id: 'high', name: 'High' },
  { id: 'medium', name: 'Medium' },
  { id: 'low', name: 'Low' },
];

export const person = (id: string) => PEOPLE.find((p) => p.id === id);
export const label = (id: string) => LABELS.find((l) => l.id === id);
export const isColumn = (id: unknown): id is ColumnId => COLUMNS.some((c) => c.id === id);

/** A date `days` from today, as yyyy-mm-dd. */
const inDays = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

type Seed = [ColumnId, string, string, string[], string, number | null, Priority];
const SEED: Seed[] = [
  [
    'backlog',
    'Dark-mode screenshots for the app store',
    'Retake every listing screenshot with the new dark theme and the updated status bar.',
    ['design'],
    'maya',
    12,
    'low',
  ],
  [
    'backlog',
    'Rate-limit the public search API',
    'Anonymous clients can hammer /search. Add a token bucket per IP at the edge and return 429 with Retry-After.',
    ['infra'],
    'sam',
    9,
    'high',
  ],
  [
    'backlog',
    'CSV export for the invoices table',
    'Finance wants the filtered view, not the whole table, with amounts in the account currency.',
    ['feature'],
    '',
    null,
    'medium',
  ],
  [
    'backlog',
    'Write the migration guide for v3',
    'Cover the renamed options, the new event names and a codemod for the common cases.',
    ['docs'],
    'lena',
    18,
    'medium',
  ],
  ['backlog', 'Empty states for the reports page', '', ['design', 'feature'], 'maya', null, 'low'],
  [
    'progress',
    'Checkout fails when the coupon field is blank',
    'Submitting with an empty coupon sends "" and the pricing service answers 422. Treat blank as no coupon.',
    ['bug'],
    'tom',
    -1,
    'urgent',
  ],
  [
    'progress',
    'Image CDN: serve AVIF with a WebP fallback',
    'Negotiate on Accept, keep the cache key per format, and measure the byte savings on the product grid.',
    ['perf', 'infra'],
    'sam',
    3,
    'high',
  ],
  [
    'progress',
    'Onboarding checklist in the sidebar',
    'Five steps, ticked off by real events, dismissible once complete.',
    ['feature', 'design'],
    'priya',
    5,
    'medium',
  ],
  [
    'progress',
    'Flaky "notifications" end-to-end test',
    'Fails about one run in twenty on CI; looks like the toast is asserted before the stream connects.',
    ['bug'],
    'tom',
    1,
    'medium',
  ],
  [
    'review',
    'Keyboard shortcuts cheat sheet',
    'Press ? anywhere to open it. Generated from the same table the shortcut handler reads.',
    ['feature', 'docs'],
    'priya',
    2,
    'low',
  ],
  [
    'review',
    'Cut the dashboard bundle under 150 KB',
    'Lazy-load the chart library and drop the date-fns locale bundle we never use.',
    ['perf'],
    'lena',
    4,
    'high',
  ],
  ['review', 'Audit colour contrast on the settings pages', '', ['design', 'bug'], 'maya', 6, 'medium'],
  [
    'done',
    'Postgres 16 upgrade on staging',
    'Logical replication to the new cluster, cut over during the Tuesday window.',
    ['infra'],
    'sam',
    -3,
    'high',
  ],
  [
    'done',
    'Retry failed webhooks with backoff',
    'Five attempts over an hour, then a dead-letter queue the dashboard can replay from.',
    ['feature'],
    'tom',
    -2,
    'medium',
  ],
  ['done', 'Changelog page', '', ['docs'], 'lena', -5, 'low'],
];

/** A fresh copy of the seed board. */
export const seedBoard = (): Board => {
  const columns: Board['columns'] = { backlog: [], progress: [], review: [], done: [] };
  SEED.forEach(([column, title, description, labels, assignee, due, priority], i) => {
    columns[column].push({
      id: `c${i + 1}`,
      n: 100 + i + 1,
      title,
      description,
      labels,
      assignee,
      due: due === null ? '' : inDays(due),
      priority,
    });
  });
  return { columns, next: SEED.length + 1 };
};

// Every visitor's board, by the id their page made up. Oldest first, so the cap drops the stalest.
const boards = new Map<string, Board>();
const MAX_BOARDS = 500;

/** The visitor's board, seeded on first use. Returns null for an id that is not one of ours. */
export const getBoard = (id: unknown): Board | null => {
  if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) return null;
  let board = boards.get(id);
  if (board) boards.delete(id);
  else board = seedBoard();
  boards.set(id, board);
  if (boards.size > MAX_BOARDS) boards.delete(boards.keys().next().value as string);
  return board;
};

export const find = (board: Board, id: string) => {
  for (const c of COLUMNS) {
    const index = board.columns[c.id].findIndex((card) => card.id === id);
    if (index >= 0) return { card: board.columns[c.id][index], column: c.id, index };
  }
  return null;
};

export const matches = (card: Card, { q, who }: Filter) => {
  if (who === 'none' ? card.assignee : who && card.assignee !== who) return false;
  if (!q) return true;
  const term = q.toLowerCase();
  const text = [card.title, card.description, `atl-${card.n}`, ...card.labels.map((l) => label(l)?.name ?? l)];
  return text.some((t) => t.toLowerCase().includes(term));
};

export const visible = (board: Board, column: ColumnId, f: Filter) =>
  board.columns[column].filter((c) => matches(c, f));

/**
 * Move a card to `to`, in front of the card `before` (or to the end when there is none). Returns
 * the column it came from, or null if nothing moved.
 */
export const moveCard = (board: Board, id: string, to: ColumnId, before = ''): ColumnId | null => {
  const found = find(board, id);
  if (!found || before === id) return null;
  board.columns[found.column].splice(found.index, 1);
  const list = board.columns[to];
  const at = before ? list.findIndex((c) => c.id === before) : -1;
  list.splice(at < 0 ? list.length : at, 0, found.card);
  return found.column;
};

/** Move a card one place up or down among the cards the visitor can see. */
export const nudgeCard = (board: Board, id: string, dir: 'up' | 'down', f: Filter): ColumnId | null => {
  const found = find(board, id);
  if (!found) return null;
  const list = visible(board, found.column, f);
  const i = list.findIndex((c) => c.id === id);
  if (dir === 'up' ? i <= 0 : i >= list.length - 1) return null;
  const before = dir === 'up' ? list[i - 1].id : (list[i + 2]?.id ?? '');
  return moveCard(board, id, found.column, before);
};

export const addCard = (board: Board, column: ColumnId, title: string): Card => {
  const n = 100 + board.next;
  const card: Card = {
    id: `c${board.next++}`,
    n,
    title,
    description: '',
    labels: [],
    assignee: '',
    due: '',
    priority: 'medium',
  };
  board.columns[column].push(card);
  return card;
};

export const deleteCard = (board: Board, id: string) => {
  const found = find(board, id);
  if (!found) return null;
  board.columns[found.column].splice(found.index, 1);
  board.trash = found;
  return found;
};

export const restoreCard = (board: Board) => {
  const t = board.trash;
  if (!t || find(board, t.card.id)) return null;
  board.columns[t.column].splice(Math.min(t.index, board.columns[t.column].length), 0, t.card);
  board.trash = undefined;
  return t;
};
