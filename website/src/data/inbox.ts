// The Inbox example's mail store. Each visitor gets their own copy of the seed, kept in a Map keyed
// by the id their page made up (`inboxId`), because module state in a Worker is shared by everyone
// the isolate serves. Copies are evicted oldest-first, so a mailbox left alone long enough resets.

export type Folder = 'inbox' | 'starred' | 'sent' | 'archive';
export type Place = 'inbox' | 'sent' | 'archive';
export type Label = 'Work' | 'Travel' | 'Finance' | 'Personal' | 'Updates';

export interface Message {
  id: string;
  place: Place;
  from: { name: string; email: string };
  to: string;
  subject: string;
  body: string[];
  /** Minutes before the fixed "now" below. */
  ago: number;
  unread: boolean;
  starred: boolean;
  label?: Label;
  attachment?: { name: string; size: string };
}

export const FOLDERS: { id: Folder; name: string }[] = [
  { id: 'inbox', name: 'Inbox' },
  { id: 'starred', name: 'Starred' },
  { id: 'sent', name: 'Sent' },
  { id: 'archive', name: 'Archive' },
];

const ME = { name: 'Robin Hale', email: 'robin@fieldnotes.studio' };

type Seed = Omit<Message, 'id' | 'place' | 'to' | 'unread' | 'starred'> &
  Partial<Pick<Message, 'place' | 'to' | 'unread' | 'starred'>>;

const seed: Seed[] = [
  {
    from: { name: 'Maya Chen', email: 'maya@fieldnotes.studio' },
    subject: 'Design review moved to Thursday',
    label: 'Work',
    ago: 12,
    unread: true,
    body: [
      'Hi Robin,',
      'Quick one: the design review for the onboarding flow is moving from Wednesday to Thursday at 14:00, same room. Daniel is out on Wednesday and I would rather not run it without engineering.',
      'If you can, bring the two variants of the empty state. People keep asking which one we picked and I would like to settle it in the room.',
      'Maya',
    ],
  },
  {
    from: { name: 'Forge CI', email: 'builds@forge-ci.dev' },
    subject: 'Build passed on main (#1482)',
    label: 'Updates',
    ago: 38,
    unread: true,
    body: [
      'All 214 checks passed for commit 3f9a2c1 on main.',
      'Duration 4m 12s, 18 s faster than the previous build. Bundle size: 10.5 KB brotli (−0.3 KB).',
      'You are receiving this because you are watching fieldnotes/web.',
    ],
  },
  {
    from: { name: 'Priya Natarajan', email: 'priya@fieldnotes.studio' },
    subject: 'Re: Q4 budget numbers',
    label: 'Finance',
    ago: 64,
    unread: true,
    starred: true,
    attachment: { name: 'budget-q4-v2.xlsx', size: '84 KB' },
    body: [
      'Robin, the revised sheet is attached. I moved the contractor line into October and pulled the conference travel out entirely, which gets us back under the cap by about €3,200.',
      'The one thing I could not make work is the second design license. If we want it before January, something else has to give. My vote is the stock photo subscription; we used it twice this year.',
      'Can you sign off by Friday so I can send it to finance?',
      'Thanks, Priya',
    ],
  },
  {
    from: { name: 'Tom Becker', email: 'tom.becker@mailbox.org' },
    subject: 'Lunch on Friday?',
    label: 'Personal',
    ago: 105,
    body: [
      'Are you around on Friday? The new ramen place on Harbour Street finally opened and I have been wanting to try it since August.',
      'Twelve thirty works for me, but I can do one if that is easier.',
      'T',
    ],
  },
  {
    from: { name: 'Northwind Air', email: 'trips@northwind-air.com' },
    subject: 'Your trip to Lisbon: check-in is open',
    label: 'Travel',
    ago: 180,
    unread: true,
    body: [
      'Online check-in is now open for your flight NW 482 from Bristol to Lisbon on Tuesday 1 December, departing 07:15.',
      'Booking reference: K7QF2M. Seat 14A is reserved for you. Cabin bag up to 10 kg is included in your fare.',
      'Check in by Monday 23:00 to keep your seat. Have a good trip.',
    ],
  },
  {
    from: { name: 'Lena Fischer', email: 'lena@fischer-legal.de' },
    subject: 'Contract draft v3',
    label: 'Work',
    ago: 260,
    starred: true,
    attachment: { name: 'services-agreement-v3.pdf', size: '212 KB' },
    body: [
      'Dear Robin,',
      'Please find the third draft attached. I have accepted your changes to the payment terms and rewritten clause 9 on intellectual property so that the client owns the deliverables on final payment, not on delivery.',
      'The only open point is the liability cap. Their counsel wants twice the fees; I would suggest we hold at one times and offer a mutual cap as the compromise.',
      'Kind regards, Lena Fischer',
    ],
  },
  {
    from: { name: 'Daniel Okafor', email: 'daniel@fieldnotes.studio' },
    subject: 'Interview loop for the frontend role',
    label: 'Work',
    ago: 340,
    unread: true,
    body: [
      'Hey, we have three candidates through to the final round. I have put them in for next Tuesday and Wednesday.',
      'Could you take the product conversation slot? Forty-five minutes, no whiteboard, mostly how they think about trade-offs. I will send the scorecards tonight.',
      'Daniel',
    ],
  },
  {
    from: { name: 'Calendar', email: 'calendar@fieldnotes.studio' },
    subject: 'Invitation: Sprint planning, Mon 10:00',
    label: 'Work',
    ago: 1460,
    body: [
      'Maya Chen has invited you to Sprint planning.',
      'Monday 30 November, 10:00 to 11:00. Room: Fjord (2nd floor) or the usual video link.',
      'Agenda: carry-over from last sprint, the onboarding redesign, the billing migration.',
    ],
  },
  {
    from: { name: 'Studio Payroll', email: 'payroll@fieldnotes.studio' },
    subject: 'Your November payslip is ready',
    label: 'Finance',
    ago: 1580,
    body: [
      'Your payslip for November is now available in the payroll portal.',
      'Payment will reach your account on Monday 30 November. If anything looks wrong, reply to this email before the 5th and we will correct it in the next run.',
    ],
  },
  {
    from: { name: 'Hannah Lee', email: 'hannah.lee@fieldnotes.studio' },
    subject: 'Photos from the offsite',
    label: 'Personal',
    ago: 1720,
    body: [
      'Finally got round to sorting the photos from the offsite. There are about 140 of them in the shared album, including the one of Daniel losing the kayak race.',
      'If there are any of you that you would rather not see on the team page, tell me by Wednesday.',
      'Hannah',
    ],
  },
  {
    from: { name: 'Status', email: 'status@fieldnotes.studio' },
    subject: 'Incident resolved: elevated latency in eu-west',
    label: 'Updates',
    ago: 2950,
    body: [
      'The incident affecting API latency in eu-west has been resolved. From 14:02 to 14:37 roughly 8% of requests took longer than two seconds.',
      'Cause: a configuration change reduced the connection pool on two database replicas. It has been reverted and a check added to the deploy pipeline.',
      'A full write-up will follow on Monday.',
    ],
  },
  {
    from: { name: 'Marco Rossi', email: 'marco@fieldnotes.studio' },
    subject: 'Can you review the onboarding copy?',
    label: 'Work',
    ago: 3100,
    unread: true,
    body: [
      'Hi Robin, I have rewritten the copy for the first three onboarding screens. It is shorter, and the second screen no longer asks for a company size before we have shown anything useful.',
      'Nothing urgent, but it would be great to have your notes before the review on Thursday.',
      'Marco',
    ],
  },
  {
    from: { name: 'The Long Read', email: 'digest@thelongread.news' },
    subject: 'Weekly digest: five things worth your evening',
    label: 'Updates',
    ago: 4300,
    body: [
      'This week: why cities are planting forests in car parks, the economics of a single banana, a short history of the spreadsheet, the last lighthouse keeper in Wales, and a very long essay about naps.',
      'Average reading time 14 minutes. Unsubscribe at any time from the link in the footer.',
    ],
  },
  {
    from: { name: 'Sofia Alvarez', email: 'sofia@a11y-works.com' },
    subject: 'Re: Accessibility audit findings',
    label: 'Work',
    ago: 5800,
    starred: true,
    attachment: { name: 'audit-summary.pdf', size: '1.2 MB' },
    body: [
      'Hi Robin,',
      'The summary is attached. The good news: keyboard navigation is solid throughout, and focus is never lost after a list updates, which is rarer than it should be.',
      'The main issues are contrast on the secondary buttons and two form errors that are shown but not announced. I have marked both as high priority; the rest are quick fixes.',
      'Happy to walk the team through it next week.',
      'Sofia',
    ],
  },
  {
    from: { name: 'Harbour Lofts', email: 'office@harbourlofts.co.uk' },
    subject: 'Building notice: water off Tuesday 9–12',
    label: 'Personal',
    ago: 7300,
    body: [
      'Dear residents, the water supply to floors 3 to 6 will be switched off on Tuesday between 09:00 and 12:00 while the main valve is replaced.',
      'We apologise for the inconvenience.',
    ],
  },
  {
    from: { name: 'Ben Carter', email: 'ben@carter.design' },
    subject: 'Thanks for the intro!',
    label: 'Personal',
    ago: 8700,
    body: [
      'Robin, thank you for putting me in touch with Aisha. We had coffee on Tuesday and it looks like I will be helping her team with their design system in the new year.',
      'I owe you a drink. Several, probably.',
      'Ben',
    ],
  },
  {
    from: { name: 'Domains', email: 'renewals@namewell.io' },
    subject: 'fieldnotes.studio renews in 14 days',
    label: 'Finance',
    ago: 10100,
    body: [
      'Your domain fieldnotes.studio is set to renew automatically on 11 December for €18.00 a year.',
      'No action is needed. To change the payment method or turn off auto-renew, visit your account.',
    ],
  },
  {
    from: { name: 'Aisha Rahman', email: 'aisha@brightloop.io' },
    subject: 'Speaking at Frontend North?',
    label: 'Work',
    ago: 11600,
    body: [
      'Hi Robin, we are putting together the line-up for Frontend North in March and your name came up more than once.',
      'Would you be up for a 25-minute talk on server-driven interfaces? Travel and two nights in Leeds are covered.',
      'Aisha',
    ],
  },
  {
    place: 'sent',
    from: ME,
    to: 'Maya Chen',
    subject: 'Re: Design review moved to Thursday',
    ago: 8,
    body: ['Thursday works. I will bring both empty states and we can vote in the room.', 'R'],
  },
  {
    place: 'sent',
    from: ME,
    to: 'Priya Natarajan',
    subject: 'Q4 budget numbers',
    label: 'Finance',
    ago: 1500,
    body: [
      'Priya, here are my numbers for Q4. The contractor line is the one I am least sure of; it depends on whether the billing migration slips.',
      'Let me know what finance makes of it.',
    ],
  },
  {
    place: 'sent',
    from: ME,
    to: 'Tom Becker',
    subject: 'Re: Ramen',
    label: 'Personal',
    ago: 4200,
    body: ['Yes! Let us go once it opens. I hear the queue is already round the block.'],
  },
  {
    place: 'sent',
    from: ME,
    to: 'Ben Carter, Aisha Rahman',
    subject: 'Intro: Ben ↔ Aisha',
    ago: 13000,
    body: [
      'Aisha, meet Ben. He built the design system at my last company and is the person I would call first about yours.',
      'Ben, Aisha runs product at Brightloop. I will let you two take it from here.',
    ],
  },
  {
    place: 'archive',
    from: { name: 'Forge CI', email: 'hello@forge-ci.dev' },
    subject: 'Welcome to Forge CI',
    label: 'Updates',
    ago: 21000,
    body: ['Your organisation fieldnotes is ready. Connect a repository to run your first build.'],
  },
  {
    place: 'archive',
    from: { name: 'Paper & Pine', email: 'orders@paperandpine.com' },
    subject: 'Receipt for your order #48213',
    label: 'Finance',
    ago: 26000,
    body: [
      'Thanks for your order. Two A5 dot-grid notebooks and a fineliner set, €31.40 including delivery.',
      'It should arrive within three working days.',
    ],
  },
  {
    place: 'archive',
    from: { name: 'Maya Chen', email: 'maya@fieldnotes.studio' },
    subject: 'Logo options, round two',
    label: 'Work',
    ago: 31000,
    starred: true,
    body: [
      'Here is round two. I dropped the serif version and pushed the monogram further.',
      'Option C is my favourite but I have been staring at it for too long to trust myself.',
    ],
  },
];

const fresh = (): Message[] =>
  seed.map((m, i) => ({
    place: 'inbox',
    to: ME.name,
    unread: false,
    starred: false,
    ...m,
    id: `m${String(i + 1).padStart(2, '0')}`,
    from: { ...m.from },
  }));

/** What the visitor is looking at, read from the signals every request carries. */
export interface View {
  folder: Folder;
  q: string;
  sel: string[];
  open: string;
}

// ------------------------------------------------------------------ visitors' mailboxes

export interface Mailbox {
  messages: Message[];
  /** Archive batches that can still be undone: token → where each message was before. */
  undo: Map<string, { id: string; place: Place }[]>;
}

const MAX_BOXES = 2000;
const boxes = new Map<string, Mailbox>();

/** The visitor's mailbox, seeded on first use. An empty or odd id gets a throwaway copy. */
export const mailbox = (id: string): Mailbox => {
  if (!/^[\w-]{8,64}$/.test(id)) return { messages: fresh(), undo: new Map() };
  let box = boxes.get(id);
  if (box)
    boxes.delete(id); // re-inserted below, so the Map stays in least-recently-used order
  else box = { messages: fresh(), undo: new Map() };
  boxes.set(id, box);
  const oldest = boxes.keys().next().value;
  if (boxes.size > MAX_BOXES && oldest !== undefined) boxes.delete(oldest);
  return box;
};

/** The untouched seed, for the first render of the page. */
export const seedBox = (): Mailbox => ({ messages: fresh(), undo: new Map() });

// ------------------------------------------------------------------ queries

const inFolder = (m: Message, f: Folder) => (f === 'starred' ? m.starred && m.place !== 'archive' : m.place === f);

export const terms = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);

const matches = (m: Message, t: string[]) => {
  const hay = `${m.from.name} ${m.from.email} ${m.to} ${m.subject} ${m.body.join(' ')}`.toLowerCase();
  return t.every((w) => hay.includes(w));
};

export const list = (box: Mailbox, folder: Folder, q: string) => {
  const t = terms(q);
  return box.messages.filter((m) => inFolder(m, folder) && (!t.length || matches(m, t))).sort((a, b) => a.ago - b.ago);
};

export const unreadCounts = (box: Mailbox) =>
  Object.fromEntries(
    FOLDERS.map((f) => [f.id, box.messages.filter((m) => m.unread && inFolder(m, f.id)).length]),
  ) as Record<Folder, number>;

export const find = (box: Mailbox, id: string | null | undefined) => box.messages.find((m) => m.id === id);

// ------------------------------------------------------------------ changes

export const setRead = (box: Mailbox, ids: string[], read: boolean) => {
  for (const id of ids) {
    const m = find(box, id);
    if (m) m.unread = !read;
  }
};

export const toggleStar = (box: Mailbox, id: string) => {
  const m = find(box, id);
  if (m) m.starred = !m.starred;
  return m;
};

/** Move messages to `to`, remembering where they were. Returns the undo token, or '' if nothing moved. */
export const move = (box: Mailbox, ids: string[], to: Place): { token: string; count: number } => {
  const moved = ids.flatMap((id) => {
    const m = find(box, id);
    if (!m || m.place === to) return [];
    const was = { id, place: m.place };
    m.place = to;
    return [was];
  });
  if (!moved.length) return { token: '', count: 0 };
  const token = crypto.randomUUID().slice(0, 8);
  box.undo.set(token, moved);
  // Only the last few batches stay undoable.
  for (const token of box.undo.keys()) {
    if (box.undo.size <= 5) break;
    box.undo.delete(token);
  }
  return { token, count: moved.length };
};

/** Put a batch back where it came from. Returns how many messages were restored. */
export const undo = (box: Mailbox, token: string) => {
  const batch = box.undo.get(token);
  if (!batch) return 0;
  box.undo.delete(token);
  for (const { id, place } of batch) {
    const m = find(box, id);
    if (m) m.place = place;
  }
  return batch.length;
};

// ------------------------------------------------------------------ display helpers

// Times are relative to a fixed moment, formatted in UTC, so the prerendered page and the Worker
// (which run in different time zones, at different times) print the same labels.
const NOW = Date.UTC(2026, 10, 27, 10, 30);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const at = (ago: number) => new Date(NOW - ago * 60_000);
const hm = (d: Date) => `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
const dayNumber = (d: Date) => Math.floor(d.getTime() / 86_400_000);

/** "09:41", "Yesterday", "Tue" or "12 Nov". */
export const shortTime = (ago: number) => {
  const d = at(ago);
  const back = dayNumber(new Date(NOW)) - dayNumber(d);
  if (back === 0) return hm(d);
  if (back === 1) return 'Yesterday';
  if (back < 7) return DAYS[d.getUTCDay()];
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

/** "Fri 27 Nov, 09:41". */
export const longTime = (ago: number) => {
  const d = at(ago);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hm(d)}`;
};

/** Split `text` into runs, marking the ones that match a search term. */
export const highlight = (text: string, t: string[]): { s: string; hit: boolean }[] => {
  if (!t.length) return [{ s: text, hit: false }];
  const re = new RegExp(`(${t.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text
    .split(re)
    .filter(Boolean)
    .map((s) => ({ s, hit: t.includes(s.toLowerCase()) }));
};

/** A line of the body for the list: the start, or the text around the first match. */
export const snippet = (m: Message, t: string[]) => {
  const text = m.body.join(' ');
  const lower = text.toLowerCase();
  const i = Math.min(...t.map((w) => lower.indexOf(w)).filter((n) => n >= 0));
  if (!Number.isFinite(i) || i < 60) return text.slice(0, 140);
  return `…${text.slice(Math.max(0, i - 30), i + 110)}`;
};

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

export const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 11);
