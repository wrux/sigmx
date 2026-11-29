import { readSignals, sseStream } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';

export const prerender = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const drift = (v: number, min: number, max: number, step: number) =>
  Math.min(max, Math.max(min, v + (Math.random() - 0.5) * step));
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/** Each region starts from its own baseline, so switching is visibly a different cluster. */
const REGIONS: Record<string, { cpu: number; mem: number; rps: number; errors: number; nodes: string[] }> = {
  'eu-west': { cpu: 38, mem: 62, rps: 240, errors: 0.6, nodes: ['ams-1', 'ams-2', 'fra-1', 'lhr-1'] },
  'us-east': { cpu: 64, mem: 74, rps: 610, errors: 1.8, nodes: ['iad-1', 'iad-2', 'iad-3', 'ewr-1'] },
  'ap-south': { cpu: 22, mem: 48, rps: 120, errors: 0.3, nodes: ['sin-1', 'bom-1'] },
};
const ROUTES = [
  { method: 'GET', path: '/api/search', p95: 380 },
  { method: 'POST', path: '/api/checkout', p95: 520 },
  { method: 'GET', path: '/api/feed', p95: 210 },
  { method: 'GET', path: '/api/products', p95: 160 },
  { method: 'POST', path: '/api/chat', p95: 690 },
  { method: 'GET', path: '/healthz', p95: 12 },
];

type Tone = 'info' | 'good' | 'warn' | 'bad';
const TONE: Record<Tone, string> = { info: 'bg-accent', good: 'bg-good', warn: 'bg-warm', bad: 'bg-bad' };
// One row of the event log. The time is formatted in the browser, in the visitor's time zone; the
// expression reads the timestamp from data-at, so it is the same text on every row and precompiles.
const event = (tone: Tone, text: string, at = Date.now()) =>
  `<li class="flex animate-post-in items-start gap-[.6rem] border-b border-line py-[.45rem] last:border-b-0"><span class="mt-[.4rem] size-2 shrink-0 rounded-full ${TONE[tone]}"></span><span class="min-w-0 flex-1 text-[.82rem] leading-snug">${text}</span><time class="num shrink-0 text-[.72rem] text-muted" data-at="${at}" data-text="@intl('DateTimeFormat', new Date(+el.dataset.at), { timeStyle: 'medium' })"></time></li>`;

// The slowest-endpoints table body: latency follows CPU load, sorted slowest first.
const endpoints = (cpu: number, rps: number) => {
  const rows = ROUTES.map((r) => ({
    ...r,
    p95: Math.round(r.p95 * (0.6 + cpu / 80) * (0.85 + Math.random() * 0.3)),
    rpm: Math.round(rps * 60 * (r.path === '/healthz' ? 0.02 : 0.05 + Math.random() * 0.25)),
    err: Math.round(Math.random() * (cpu > 80 ? 6 : 1.5) * 10) / 10,
  })).sort((a, b) => b.p95 - a.p95);
  const max = rows[0].p95;
  return rows
    .map((r) => {
      const tone = r.p95 >= 800 ? 'bg-bad' : r.p95 >= 400 ? 'bg-warm' : 'bg-accent';
      return `<tr class="border-t border-line"><td class="py-[.45rem] pr-3"><span class="mr-2 inline-block w-[3.2rem] font-mono text-[.68rem] text-muted">${r.method}</span><code class="font-mono text-[.8rem]">${r.path}</code></td><td class="w-[40%] py-[.45rem] pr-3"><div class="flex items-center gap-2"><div class="h-[.4rem] flex-1 overflow-hidden rounded-full bg-raised"><i class="block h-full rounded-full ${tone} transition-[width] duration-700" style="width:${Math.max(2, (r.p95 / max) * 100).toFixed(1)}%"></i></div><span class="num w-[4.2rem] text-right">${r.p95} ms</span></div></td><td class="num py-[.45rem] pr-3 text-right">${r.rpm.toLocaleString('en-GB')}</td><td class="num py-[.45rem] text-right ${r.err >= 5 ? 'text-bad' : r.err >= 2 ? 'text-warm' : 'text-muted'}">${r.err.toFixed(1)}%</td></tr>`;
    })
    .join('');
};

export const GET: APIRoute = async ({ request }) => {
  const lastId = Number(request.headers.get('last-event-id') ?? 0);
  const { region = 'eu-west' } = await readSignals(request);
  const base = REGIONS[region] ?? REGIONS['eu-west'];
  let { cpu, mem, rps, errors } = base;
  let cpuLevel = 0;
  let errLevel = 0;
  return sseStream(async (s) => {
    // A fresh connection (not a resume) gets the recent past first, so nothing opens empty: 31 CPU
    // readings for the chart (one more than is shown, for the scroll), the endpoint table and a
    // few earlier events.
    if (!lastId) {
      const history: number[] = [];
      for (let i = 0; i < 31; i++) {
        cpu = drift(cpu, 5, 100, 24);
        history.push(Math.round(cpu));
      }
      s.patchSignals({ history });
      s.patchElements(endpoints(cpu, rps), { selector: '#endpoints', mode: 'inner' });
      const t = Date.now();
      s.patchElements(
        [
          event('info', `Connected to <b>${region}</b>, ${base.nodes.length} nodes`, t),
          event('good', `Deploy <code class="font-mono">api@2.14.${base.nodes.length}</code> finished`, t - 4 * 60_000),
          event('info', `Autoscaler set ${base.nodes.length} nodes`, t - 11 * 60_000),
        ].join(''),
        { selector: '#events', mode: 'inner' },
      );
    }
    const log = (tone: Tone, text: string) => {
      s.patchElements(event(tone, text), { selector: '#events', mode: 'prepend' });
      s.removeElements('#events > li:nth-child(n+7)'); // keep the newest six
    };
    for (let tick = lastId + 1; tick < lastId + 400 && !s.closed; tick++) {
      cpu = drift(cpu, 5, 100, 24);
      mem = drift(mem, 30, 98, 5);
      rps = drift(rps, 40, 900, 110);
      errors = drift(errors, 0, 8, 1.1);
      const m = {
        cpu: Math.round(cpu),
        mem: Math.round(mem),
        rps: Math.round(rps),
        errors: Math.round(errors * 10) / 10,
      };
      s.patchSignals({ metrics: m, tick, updatedAt: Date.now() }, { id: String(tick) });

      // Events: threshold crossings, in both directions, plus the odd deploy or scaling decision.
      const node = pick(base.nodes);
      const level = m.cpu >= 85 ? 2 : m.cpu >= 60 ? 1 : 0;
      if (level === 2 && cpuLevel < 2) log('bad', `CPU critical: <b>${m.cpu}%</b> on ${node}`);
      else if (level === 0 && cpuLevel === 2) log('good', `CPU recovered on ${node}`);
      cpuLevel = level === 1 && cpuLevel === 2 ? 2 : level; // stay critical until fully recovered
      // Error rate, with a margin before "back to normal" so a value hovering at 2% does not flap.
      const eLevel = m.errors >= 5 ? 2 : m.errors >= 2 ? 1 : m.errors >= 1.5 && errLevel ? errLevel : 0;
      if (eLevel > errLevel)
        log(eLevel === 2 ? 'bad' : 'warn', `Error rate ${eLevel === 2 ? 'critical' : 'elevated'}: <b>${m.errors}%</b>`);
      else if (eLevel === 0 && errLevel > 0) log('good', 'Error rate back to normal');
      errLevel = eLevel;
      if (Math.random() < 0.04)
        log(
          'info',
          `Deploy <code class="font-mono">web@${(Math.random() * 9).toFixed(0)}.${tick}.0</code> rolled out to ${node}`,
        );

      if (tick % 3 === 0) s.patchElements(endpoints(cpu, rps), { selector: '#endpoints', mode: 'inner' });
      await sleep(800);
    }
  });
};
