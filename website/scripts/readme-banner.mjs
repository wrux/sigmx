// Renders the README banner (and GitHub social preview), 1280×640, to .github/banner.png:
// the lockup, the headline, measured sizes, and a short sigmx example. Sizes come from
// scripts/size.mjs output in website/src/data/sizes.json, so rerun `npm run size` first if the
// bundle changed. Uses the same fonts as the Open Graph images (src/lib/og/fonts.ts).
//
//   cd website && node scripts/readme-banner.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';

const W = 1280;
const H = 640;
const C = {
  bg: '#0b0d0d',
  panel: '#101311',
  line: '#2a2e2a',
  grid: 'rgba(246,245,235,0.04)',
  accent: '#d7ff00',
  bright: '#f6f5eb',
  ink: '#e8e9df',
  soft: '#c4c7bd',
  muted: '#8e938a',
  faint: '#5a605a',
  signal: '#ff7a6b',
  action: '#4fd1a5',
  key: '#a48bff',
};

// --- fonts: Satoshi from Fontshare (cached, as for the OG images), IBM Plex Mono from @fontsource
const CACHE = resolve('node_modules/.cache/sigmx-og');
async function satoshi(weight) {
  const file = resolve(CACHE, `satoshi-${weight}.ttf`);
  if (!existsSync(file)) {
    mkdirSync(CACHE, { recursive: true });
    const css = await (await fetch(`https://api.fontshare.com/v2/css?f[]=satoshi@${weight}`)).text();
    const url = css.match(/url\('([^']+\.ttf)'\)/)?.[1];
    if (!url) throw new Error(`no Satoshi ${weight} on Fontshare`);
    writeFileSync(file, Buffer.from(await (await fetch(url.startsWith('//') ? `https:${url}` : url)).arrayBuffer()));
  }
  return { name: 'Satoshi', data: readFileSync(file), weight, style: 'normal' };
}
const plex = (weight) => ({
  name: 'IBM Plex Mono',
  data: readFileSync(resolve(`node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-${weight}-normal.woff`)),
  weight,
  style: 'normal',
});
const fonts = [await satoshi(500), await satoshi(700), await satoshi(900), plex(400), plex(500)];

// --- measured facts
const sizes = JSON.parse(readFileSync(resolve('src/data/sizes.json'), 'utf8'));
const kb = (b) => `${(b / 1024).toFixed(1)} KB`;
const core = sizes.bundles.find((b) => b.name === 'core only').brotli;
const plugins = sizes.perPlugin.length;

// --- helpers
const h = (type, style, children, extra = {}) => ({ type, props: { style, children, ...extra } });
const svg = (s) => `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
const grid = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><pattern id="g" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0H0V64" fill="none" stroke="${C.grid}" stroke-width="2"/></pattern></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
);
const stripes = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="250" viewBox="0 0 300 250"><path d="M120 250 L300 34 L300 100 L176 250 Z" fill="${C.accent}"/><path d="M222 250 L300 156 L300 222 L278 250 Z" fill="${C.accent}"/></svg>`,
);
const logo = svg(readFileSync(resolve('src/assets/logo-dark.svg'), 'utf8'));

// --- the example, coloured by part: tags, directive names, signals, actions. It is the homepage
// hero's team board, cut down: the stream, a card the server morphs by id, and a signal.
const code = [
  `<section`,
  `  data-on-intersect="@get('/api/team')">`,
  `  <ul id="col-done">`,
  `    <li id="card-6">Ship 0.3.0</li>`,
  `  </ul>`,
  `  <b data-text="$shipped"></b> shipped`,
  `</section>`,
];
const colour = (line) => {
  const out = [];
  // Plain text stops at whitespace, so an attribute name that follows a space is still seen as one.
  const re = /(<\/?[a-z]+|>)|(data-[a-z:-]+)(=)|("[^"]*")|([^<>"\s]+|\s+|.)/g;
  for (const m of line.matchAll(re)) {
    if (m[1]) out.push([m[1], C.faint]);
    else if (m[2]) out.push([m[2], C.accent], ['=', C.faint]);
    else if (m[4]) {
      // Inside a value: signals and actions get their own colours.
      for (const v of m[4].matchAll(/(\$[a-z]+)|(@[a-z]+)|([^$@]+|.)/gi))
        out.push([v[0], v[1] ? C.signal : v[2] ? C.action : C.soft]);
    } else out.push([m[5], C.ink]);
  }
  return out;
};

const stat = (value, label) =>
  h(
    'div',
    {
      display: 'flex',
      alignItems: 'baseline',
      gap: 10,
      padding: '12px 20px',
      border: `2px solid ${C.line}`,
      borderRadius: 14,
      backgroundColor: 'rgba(16,19,17,0.8)',
    },
    [
      h('div', { fontFamily: 'Satoshi', fontWeight: 900, fontSize: 30, color: C.bright }, value),
      h('div', { fontFamily: 'IBM Plex Mono', fontSize: 19, color: C.muted }, label),
    ],
  );

const tree = h(
  'div',
  { width: W, height: H, display: 'flex', position: 'relative', backgroundColor: C.bg, fontFamily: 'Satoshi' },
  [
    h('img', { position: 'absolute', top: 0, left: 0, width: W, height: H }, undefined, {
      src: grid,
      width: W,
      height: H,
    }),
    h('img', { position: 'absolute', right: 0, bottom: 0, width: 300, height: 250 }, undefined, {
      src: stripes,
      width: 300,
      height: 250,
    }),
    // Left: lockup, headline, stats
    h('div', { display: 'flex', flexDirection: 'column', padding: '76px 0 72px 84px', width: 640 }, [
      h('img', { width: 220, height: 50 }, undefined, { src: logo, width: 220, height: 50 }),
      h('div', { display: 'flex', flexDirection: 'column', marginTop: 'auto' }, [
        h('div', { width: 64, height: 6, backgroundColor: C.accent, marginBottom: 30 }),
        h(
          'div',
          {
            display: 'flex',
            flexDirection: 'column',
            fontWeight: 700,
            fontSize: 66,
            lineHeight: 1.04,
            letterSpacing: -2.5,
            color: C.bright,
          },
          [h('div', {}, 'It’s just'), h('div', {}, 'HTML.')],
        ),
        h(
          'div',
          { marginTop: 24, fontWeight: 500, fontSize: 27, lineHeight: 1.4, color: C.soft, maxWidth: 520 },
          'Your server streams HTML, sigmx morphs it in, and signals handle the rest.',
        ),
        h('div', { display: 'flex', gap: 12, marginTop: 36 }, [
          stat(kb(core), 'core'),
          stat(String(plugins), 'plugins'),
          stat('0', 'deps'),
        ]),
      ]),
    ]),
    // Right: the example in a panel
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        position: 'absolute',
        top: 132,
        right: 84,
        width: 500,
        borderRadius: 20,
        border: `2px solid ${C.line}`,
        backgroundColor: C.panel,
        boxShadow: '0 30px 60px rgba(0,0,0,0.55)',
      },
      [
        h(
          'div',
          { display: 'flex', alignItems: 'center', gap: 10, padding: '16px 24px', borderBottom: `2px solid ${C.line}` },
          [
            h('div', { width: 10, height: 10, borderRadius: 999, backgroundColor: C.accent }),
            h('div', { fontFamily: 'IBM Plex Mono', fontSize: 18, color: C.muted }, 'index.html'),
          ],
        ),
        h(
          'div',
          {
            display: 'flex',
            flexDirection: 'column',
            padding: '22px 24px 26px',
            fontFamily: 'IBM Plex Mono',
            fontSize: 17.5,
            lineHeight: 1.75,
          },
          code.map((line) =>
            h(
              'div',
              { display: 'flex', whiteSpace: 'pre' },
              colour(line).map(([text, color]) => h('span', { color }, text)),
            ),
          ),
        ),
      ],
    ),
  ],
);

const out = resolve('../.github/banner.png');
mkdirSync(resolve('../.github'), { recursive: true });
const rendered = await satori(tree, { width: W, height: H, fonts });
writeFileSync(out, await sharp(Buffer.from(rendered)).png({ compressionLevel: 9 }).toBuffer());
console.log(`wrote ${out}`);
