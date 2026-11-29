// The Customers example's data: a seed of 60 accounts, and a separate copy of it for every visitor.
// A Worker's module state is shared by everyone who reaches that isolate, so each visitor's edits
// live under the session id their page made (`crmId`), seeded from the list below on first use.

export const PLANS = ['free', 'starter', 'pro', 'enterprise'] as const;
export const STATUSES = ['active', 'trial', 'churned'] as const;
export type Plan = (typeof PLANS)[number];
export type Status = (typeof STATUSES)[number];

/** Monthly price per seat, in euros. */
export const PRICE: Record<Plan, number> = { free: 0, starter: 12, pro: 29, enterprise: 59 };

export type Customer = {
  id: string;
  name: string;
  email: string;
  company: string;
  plan: Plan;
  status: Status;
  seats: number;
  /** Signup date, YYYY-MM-DD. */
  signup: string;
};

/** Monthly recurring revenue: only active accounts pay. */
export const mrr = (c: Customer) => (c.status === 'active' ? PRICE[c.plan] * c.seats : 0);

const first = [
  'Ada',
  'Grace',
  'Alan',
  'Katherine',
  'Linus',
  'Margaret',
  'Dennis',
  'Barbara',
  'Ken',
  'Radia',
  'Tim',
  'Frances',
  'Guido',
  'Hedy',
  'Edsger',
  'Joan',
  'Bjarne',
  'Sophie',
  'Donald',
  'Shafi',
  'Vint',
  'Anita',
  'Niklaus',
  'Lynn',
  'Brendan',
  'Mary',
  'John',
  'Annie',
  'Yukihiro',
  'Evelyn',
];
const last = [
  'Lovelace',
  'Hopper',
  'Turing',
  'Johnson',
  'Torvalds',
  'Hamilton',
  'Ritchie',
  'Liskov',
  'Thompson',
  'Perlman',
  'Berners-Lee',
  'Allen',
  'van Rossum',
  'Lamarr',
  'Dijkstra',
  'Clarke',
  'Stroustrup',
  'Wilson',
  'Knuth',
  'Goldwasser',
  'Cerf',
  'Borg',
  'Wirth',
  'Conway',
  'Eich',
  'Kenneth',
  'McCarthy',
  'Easley',
  'Matsumoto',
  'Boyd',
];
const companies = [
  'Northwind',
  'Acme Robotics',
  'Globex',
  'Initech',
  'Umbrella Labs',
  'Hooli',
  'Stark Industries',
  'Wayne Tech',
  'Cyberdyne',
  'Soylent Foods',
  'Tyrell Corp',
  'Wonka & Co',
  'Aperture',
  'Vandelay Imports',
  'Pied Piper',
  'Massive Dynamic',
  'Oscorp',
  'Gringotts',
  'Monarch Paper',
  'Duff Brewing',
];

// A small deterministic generator, so every build and every visitor starts from the same list.
let seed = 7;
const rand = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '');

export const seedCustomers: readonly Customer[] = Array.from({ length: 60 }, (_, i) => {
  const name = `${first[i % first.length]} ${last[(i * 7 + Math.floor(i / first.length)) % last.length]}`;
  const company = pick(companies);
  const r = rand();
  const status: Status = r < 0.62 ? 'active' : r < 0.84 ? 'trial' : 'churned';
  const p = rand();
  const plan: Plan = p < 0.18 ? 'free' : p < 0.5 ? 'starter' : p < 0.84 ? 'pro' : 'enterprise';
  const seats =
    plan === 'free'
      ? 1 + Math.floor(rand() * 3)
      : plan === 'enterprise'
        ? 20 + Math.floor(rand() * 180)
        : 2 + Math.floor(rand() * 38);
  const day = new Date(Date.UTC(2023, 0, 1) + Math.floor(rand() * 1420) * 864e5);
  const [given, family] = name.split(' ');
  return {
    id: `c${i + 1}`,
    name,
    email: `${slug(given)}.${slug(family)}@${slug(company)}.com`,
    company,
    plan,
    status,
    seats,
    signup: day.toISOString().slice(0, 10),
  };
});

export type Deleted = { customer: Customer; index: number };
export type Session = { customers: Customer[]; trash: Map<string, Deleted[]>; next: number };

const sessions = new Map<string, Session>();
const MAX_SESSIONS = 500;

/** The visitor's own list, created from the seed the first time their id is seen. */
export const session = (id: unknown): Session => {
  const key = typeof id === 'string' && /^[\w-]{8,64}$/.test(id) ? id : '';
  const found = key && sessions.get(key);
  if (found) {
    // Re-inserting keeps the Map in least-recently-used order, so the oldest visitor is dropped first.
    sessions.delete(key);
    sessions.set(key, found);
    return found;
  }
  const fresh: Session = {
    customers: seedCustomers.map((c) => ({ ...c })),
    trash: new Map(),
    next: seedCustomers.length + 1,
  };
  if (key) {
    sessions.set(key, fresh);
    if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value as string);
  }
  return fresh;
};

export type View = { q: string; sort: string; dir: 'asc' | 'desc'; page: number; status: string[]; plan: string[] };
export const PAGE_SIZE = 10;
export const DEFAULT_VIEW: View = { q: '', sort: 'signup', dir: 'desc', page: 1, status: [], plan: [] };

/** Read the table's view from the request's signals, ignoring anything unexpected. */
export const toView = (s: Record<string, any>): View => {
  const list = (v: unknown, allowed: readonly string[]) =>
    Array.isArray(v) ? v.filter((x) => allowed.includes(x)) : [];
  return {
    q: String(s.q ?? '').slice(0, 100),
    sort: ['name', 'company', 'plan', 'status', 'mrr', 'signup'].includes(s.sort) ? s.sort : DEFAULT_VIEW.sort,
    dir: s.dir === 'asc' ? 'asc' : 'desc',
    page: Math.max(1, Math.floor(Number(s.page)) || 1),
    status: list(s.status, STATUSES),
    plan: list(s.plan, PLANS),
  };
};

const sortKey: Record<string, (c: Customer) => string | number> = {
  name: (c) => c.name.toLowerCase(),
  company: (c) => c.company.toLowerCase(),
  plan: (c) => PLANS.indexOf(c.plan),
  status: (c) => STATUSES.indexOf(c.status),
  mrr,
  signup: (c) => c.signup,
};

/** Search, filter, sort and page a list, with the facet counts the filter sheet shows. */
export const query = (all: Customer[], v: View) => {
  const term = v.q.trim().toLowerCase();
  const found = all.filter((c) => !term || `${c.name} ${c.email} ${c.company}`.toLowerCase().includes(term));
  const byStatus = (c: Customer) => !v.status.length || v.status.includes(c.status);
  const byPlan = (c: Customer) => !v.plan.length || v.plan.includes(c.plan);
  // Each group's counts honour the other group's filter, as a faceted search does.
  const facets: Record<string, number> = {};
  for (const s of STATUSES) facets[s] = found.filter((c) => c.status === s && byPlan(c)).length;
  for (const p of PLANS) facets[p] = found.filter((c) => c.plan === p && byStatus(c)).length;
  const key = sortKey[v.sort];
  const rows = found
    .filter((c) => byStatus(c) && byPlan(c))
    .sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return (x > y ? 1 : x < y ? -1 : a.name.localeCompare(b.name)) * (v.dir === 'desc' ? -1 : 1);
    });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(v.page, pages);
  return { rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length, page, pages, facets };
};

export type Draft = {
  id: string;
  name: string;
  email: string;
  company: string;
  plan: string;
  status: string;
  seats: number | string;
};
export type Errors = Partial<Record<keyof Draft, string>>;

/** Check a submitted draft against the rules a browser cannot know, such as unique emails. */
export const validate = (d: Draft, all: Customer[]): Errors => {
  const e: Errors = {};
  const name = String(d.name ?? '').trim();
  const email = String(d.email ?? '')
    .trim()
    .toLowerCase();
  if (!name) e.name = 'Enter a name.';
  else if (name.length > 60) e.name = 'Keep the name under 60 characters.';
  if (!email) e.email = 'Enter an email address.';
  else if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) e.email = 'That doesn’t look like an email address.';
  else if (all.some((c) => c.email === email && c.id !== d.id)) e.email = 'Another customer already uses this email.';
  if (!String(d.company ?? '').trim()) e.company = 'Enter a company.';
  if (!PLANS.includes(d.plan as Plan)) e.plan = 'Choose a plan.';
  if (!STATUSES.includes(d.status as Status)) e.status = 'Choose a status.';
  const seats = Number(d.seats);
  if (!Number.isInteger(seats) || seats < 1 || seats > 1000) e.seats = 'Seats must be a whole number from 1 to 1000.';
  return e;
};
