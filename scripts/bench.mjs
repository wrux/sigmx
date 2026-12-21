// Runtime benchmark: the reactive graph, the store and the expression compiler in plain V8, then
// mounting, updating and morphing under happy-dom (a simulated DOM: read those rows as relative
// numbers, not as browser timings). Sizes are `npm run size`; this is the other half.
//
//   node scripts/bench.mjs                      print a table for ./dist
//   node scripts/bench.mjs --dist <dir>         measure another build
//   node scripts/bench.mjs --json out.json      write the medians
//   node scripts/bench.mjs --compare base.json  print the change against an earlier run
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
};
const dist = resolve(arg('--dist') ?? 'dist');
const load = (f) => import(pathToFileURL(resolve(dist, f)).href);

GlobalRegistrator.register({ url: 'http://localhost/' });
const k = await load('kernel/index.js');
const p = await load('plugins/index.js');
const { signal, computed, effect, batch, createStore, transform, compile, functionCompiler, createSigmx } = k;

const tick = () => new Promise((r) => setTimeout(r, 0));
const results = [];
/** Median of `runs` timings of `fn` (ms), after one warm-up. `setup` runs outside the clock. */
const bench = async (name, fn, { runs = 15, setup } = {}) => {
  const times = [];
  for (let i = 0; i <= runs; i++) {
    const state = await setup?.();
    const t = performance.now();
    await fn(state);
    const d = performance.now() - t;
    if (i) times.push(d);
    await state?.done?.();
  }
  times.sort((a, b) => a - b);
  results.push({ name, ms: times[times.length >> 1] });
};

await bench('reactive: 200k writes, one effect', () => {
  const s = signal(0);
  const stop = effect(() => void s.value);
  for (let i = 1; i <= 2e5; i++) s.value = i;
  stop();
});
await bench('reactive: 2k writes fanned out to 200 effects', () => {
  const s = signal(0);
  const stops = Array.from({ length: 200 }, () => effect(() => void s.value));
  for (let i = 1; i <= 2e3; i++) s.value = i;
  for (const f of stops) f();
});
await bench('reactive: 2k writes through a 100-deep computed chain', () => {
  const s = signal(0);
  let c = computed(() => s.value + 1);
  for (let i = 0; i < 99; i++) {
    const prev = c;
    c = computed(() => prev.value + 1);
  }
  const stop = effect(() => void c.value);
  for (let i = 1; i <= 2e3; i++) s.value = i;
  stop();
});
await bench('reactive: 5k batched writes over a 50-wide diamond', () => {
  const a = signal(0);
  const mids = Array.from({ length: 50 }, (_, i) => computed(() => a.value + i));
  const sum = computed(() => mids.reduce((t, m) => t + m.value, 0));
  const stop = effect(() => void sum.value);
  for (let i = 1; i <= 5e3; i++)
    batch(() => {
      a.value = i;
    });
  stop();
});
await bench('reactive: create and dispose 50k effects', () => {
  const s = signal(0);
  for (let i = 0; i < 5e4; i++) effect(() => void s.value)();
});
await bench('store: 100k leaf writes through $', () => {
  const store = createStore();
  store.merge({ user: { profile: { count: 0 } } });
  const $ = store.$;
  for (let i = 1; i <= 1e5; i++) $.user.profile.count = i;
});
await bench('store: 1k merges of a 100-key patch', () => {
  const store = createStore();
  for (let i = 0; i < 1e3; i++) {
    const patch = {};
    for (let j = 0; j < 100; j++) patch[`k${j}`] = { v: i, w: `s${i}` };
    store.merge(patch);
  }
});
await bench('store: create and remove 20k paths', () => {
  const store = createStore();
  batch(() => {
    for (let i = 0; i < 2e4; i++) store.set(`rows.r${i}.name`, i);
  });
  store.remove('rows');
});
await bench('store: 20k pushes to an array signal with a subscriber', () => {
  const store = createStore();
  store.set('list', []);
  const stop = effect(() => void store.get('list').length);
  const list = store.get('list');
  for (let i = 0; i < 2e4; i++) list.push(i);
  stop();
});
await bench('store: 200 snapshots of 2k leaves', () => {
  const store = createStore();
  batch(() => {
    for (let i = 0; i < 2e3; i++) store.set(`g${i % 20}.k${i}`, i);
  });
  for (let i = 0; i < 200; i++) store.snapshot({ exclude: /(^|\.)_/ });
});
let uniq = 0;
await bench('expressions: transform 5k distinct sources', () => {
  for (let i = 0; i < 5e3; i++)
    transform(`$count${uniq++} > 1 ? @post('/x/' + $user.id, { a: \`n \${$n}\` }) : ($list.length / 2 || 'none')`);
});
// Rechecking the complete prefix at each division makes long expressions quadratic.
const divisions = Array.from({ length: 1000 }, (_, i) => `$a${i} / $b${i}`).join(' + ');
await bench('expressions: transform a sum of 1k divisions', () => {
  transform(divisions);
});
await bench('expressions: compile 2k distinct sources', () => {
  for (let i = 0; i < 2e3; i++) compile(functionCompiler, `$a${uniq++} = $b + 1; $a + 2`, ['el', 'evt']);
});

const mounted = async (html, plugins) => {
  document.body.innerHTML = html;
  const errors = [];
  const s = createSigmx({ plugins, autoStart: false, onError: (e) => errors.push(e) });
  return {
    s,
    done: async () => {
      s.destroy();
      document.body.innerHTML = '';
      await tick();
      if (errors.length) throw errors[0];
    },
  };
};
const rows = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
const table = rows(
  1000,
  (i) =>
    `<tr id="r${i}"><td data-text="$rows.r${i}.label"></td><td data-class:on="$selected == ${i}"><button data-on:click="$selected = ${i}">pick</button></td><td><input data-bind:rows.r${i}.label></td></tr>`,
);
const tablePlugins = [p.signals, p.text, p.className, p.on, p.bind, p.show];
const seed = (s) =>
  s.store.merge({
    selected: -1,
    rows: Object.fromEntries(
      rows(1000, (i) => `${i},`)
        .split(',')
        .filter(Boolean)
        .map((i) => [`r${i}`, { label: `row ${i}` }]),
    ),
  });

await bench(
  'dom: mount 1k rows (4k directives)',
  ({ s }) => {
    s.apply(document.body, false);
  },
  {
    runs: 9,
    setup: async () => {
      const m = await mounted(`<table>${table}</table>`, tablePlugins);
      seed(m.s);
      return m;
    },
  },
);
await bench(
  'dom: 1k rows, select each row once',
  ({ s }) => {
    for (let i = 0; i < 1000; i++) s.$.selected = i;
  },
  {
    runs: 9,
    setup: async () => {
      const m = await mounted(`<table>${table}</table>`, tablePlugins);
      seed(m.s);
      m.s.apply(document.body, false);
      return m;
    },
  },
);
await bench(
  'dom: 1k rows, relabel every row in one patch',
  ({ s }) => {
    s.store.merge({
      rows: Object.fromEntries(
        rows(1000, (i) => `${i},`)
          .split(',')
          .filter(Boolean)
          .map((i) => [`r${i}`, { label: `new ${i}` }]),
      ),
    });
  },
  {
    runs: 9,
    setup: async () => {
      const m = await mounted(`<table>${table}</table>`, tablePlugins);
      seed(m.s);
      m.s.apply(document.body, false);
      return m;
    },
  },
);
await bench(
  'dom: unmount 1k rows',
  ({ s }) => {
    s.destroy();
  },
  {
    runs: 9,
    setup: async () => {
      const m = await mounted(`<table>${table}</table>`, tablePlugins);
      seed(m.s);
      m.s.apply(document.body, false);
      return m;
    },
  },
);
const list = (n, shift) =>
  `<ul id="list">${rows(n, (i) => `<li id="i${(i + shift) % n}" class="c${i % 3}"><span>item ${(i + shift) % n}</span><b>${i + shift}</b></li>`)}</ul>`;
const template = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.firstElementChild;
};
await bench(
  'morph: 500 keyed rows, text changed',
  ({ next }) => {
    p.morph(document.getElementById('list'), next);
  },
  {
    runs: 9,
    setup: async () => {
      document.body.innerHTML = list(500, 0);
      return { next: template(list(500, 0).replaceAll('<b>', '<b>x')), done: () => (document.body.innerHTML = '') };
    },
  },
);
await bench(
  'morph: 500 keyed rows, rotated by 50',
  ({ next }) => {
    p.morph(document.getElementById('list'), next);
  },
  {
    runs: 9,
    setup: async () => {
      document.body.innerHTML = list(500, 0);
      return { next: template(list(500, 50)), done: () => (document.body.innerHTML = '') };
    },
  },
);

const out = arg('--json');
if (out) writeFileSync(out, JSON.stringify({ dist, node: process.version, results }, null, 2));
const base = arg('--compare') && JSON.parse(readFileSync(arg('--compare'), 'utf8')).results;
console.log('benchmark'.padEnd(56), '     ms', base ? '   base  change' : '');
for (const r of results) {
  const b = base?.find((x) => x.name === r.name);
  console.log(
    r.name.padEnd(56),
    r.ms.toFixed(2).padStart(7),
    b ? `${b.ms.toFixed(2).padStart(7)} ${(((r.ms - b.ms) / b.ms) * 100).toFixed(0).padStart(6)}%` : '',
  );
}
await GlobalRegistrator.unregister();
