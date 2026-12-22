// Renders the README banner (and GitHub social preview), 1280×640, to .github/banner.png:
// the lockup, the headline, measured sizes, and a still of the homepage's team board. Sizes come from
// scripts/size.mjs output in website/src/data/sizes.json, so rerun `npm run sizes` in website/ first if the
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

// --- the board from the homepage hero, drawn as a still: three columns, a card Mira is carrying,
// a card that has just shipped, and the two teammates' cursors.
const WHO = { mira: '#ff7a6b', theo: '#a48bff', you: C.accent };
const TAG = { docs: '#a48bff', bug: '#ff7a6b', ui: '#f2b33d', core: C.accent, release: C.bright, review: '#4fd1a5' };
const arrow = (fill) =>
  svg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="22" height="22"><path d="M2 1.5 14 7.2l-5.3 1.5L6.2 14z" fill="${fill}" stroke="${C.bg}" stroke-width="1.2"/></svg>`,
  );
const check = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="14" height="14"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="${C.bg}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
);
const avatar = (who, size = 22) =>
  h(
    'div',
    {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: size,
      height: size,
      borderRadius: 999,
      backgroundColor: WHO[who],
      color: C.bg,
      fontSize: size * 0.5,
      fontWeight: 700,
    },
    who[0].toUpperCase(),
  );
const card = (title, tag, who, extra = {}) =>
  h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      position: 'relative',
      height: 82,
      padding: '10px 11px',
      borderRadius: 11,
      border: `2px solid ${C.line}`,
      backgroundColor: '#181c1a',
      ...extra,
    },
    [
      h('div', { fontSize: 15, lineHeight: 1.25, color: C.bright }, title),
      h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }, [
        h(
          'div',
          {
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: '1px 8px',
            borderRadius: 999,
            backgroundColor: 'rgba(246,245,235,0.08)',
            fontFamily: 'IBM Plex Mono',
            fontSize: 11,
            color: C.soft,
          },
          [h('div', { width: 7, height: 7, borderRadius: 999, backgroundColor: TAG[tag] }), tag],
        ),
        avatar(who, 20),
      ]),
    ],
  );
const column = (name, cards) =>
  h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      gap: 8,
      width: 146,
      height: 236,
      padding: 9,
      borderRadius: 14,
      border: `2px solid rgba(54,59,55,0.7)`,
      backgroundColor: 'rgba(16,19,17,0.8)',
    },
    [
      h('div', { fontFamily: 'IBM Plex Mono', fontSize: 11, letterSpacing: 1.2, color: C.muted, marginLeft: 2 }, name),
      ...cards,
    ],
  );
const cursor = (who, name, at, action) =>
  h('div', { display: 'flex', position: 'absolute', ...at }, [
    h('img', { width: 22, height: 22 }, undefined, { src: arrow(WHO[who]), width: 22, height: 22 }),
    h(
      'div',
      {
        display: 'flex',
        position: 'absolute',
        top: 18,
        left: 14,
        gap: 5,
        padding: '3px 8px',
        borderRadius: 7,
        backgroundColor: WHO[who],
        color: C.bg,
        fontSize: 13,
        fontWeight: 700,
        whiteSpace: 'nowrap',
      },
      [name, h('span', { fontWeight: 500, opacity: 0.7 }, action)],
    ),
  ]);
const pill = (children, style) =>
  h(
    'div',
    {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      padding: '4px 11px',
      borderRadius: 999,
      fontFamily: 'IBM Plex Mono',
      fontSize: 12,
      ...style,
    },
    children,
  );
const board = h(
  'div',
  {
    display: 'flex',
    flexDirection: 'column',
    position: 'absolute',
    top: 110,
    right: 70,
    width: 520,
    padding: 22,
    borderRadius: 22,
    border: `2px solid ${C.line}`,
    backgroundColor: 'rgba(11,13,13,0.72)',
    boxShadow: '0 30px 60px rgba(0,0,0,0.55)',
  },
  [
    h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }, [
      h('div', { display: 'flex', alignItems: 'center', gap: 10 }, [
        h('div', { fontSize: 19, fontWeight: 700, color: C.bright }, 'Sprint 14'),
        pill(['✓', h('span', { color: '#4fd1a5' }, '5 shipped')], {
          backgroundColor: 'rgba(79,209,165,0.12)',
          color: '#4fd1a5',
        }),
      ]),
      h('div', { display: 'flex', alignItems: 'center', gap: 10 }, [
        h('div', { display: 'flex' }, [
          avatar('mira', 26),
          h('div', { display: 'flex', marginLeft: -6 }, [avatar('theo', 26)]),
          h('div', { display: 'flex', marginLeft: -6 }, [avatar('you', 26)]),
        ]),
        pill([h('div', { width: 7, height: 7, borderRadius: 999, backgroundColor: C.accent }), '3 HERE'], {
          border: `2px solid ${C.line}`,
          backgroundColor: 'rgba(11,13,13,0.9)',
          color: C.soft,
        }),
      ]),
    ]),
    h('div', { display: 'flex', gap: 10, marginTop: 18 }, [
      column('TODO', [card('Write the launch post', 'docs', 'mira'), card('Fix the flaky login test', 'bug', 'theo')]),
      column('DOING', [
        card('Add a dark mode toggle', 'ui', 'mira', {
          border: `2px solid ${WHO.mira}`,
          boxShadow: `0 12px 26px -12px ${WHO.mira}`,
          transform: 'rotate(-2deg) scale(1.03)',
        }),
      ]),
      column('DONE', [
        card('Morph inline SVG icons', 'core', 'theo'),
        h('div', { display: 'flex', flexDirection: 'column', position: 'relative' }, [
          card('Ship 0.3.0', 'release', 'theo', {
            border: '2px solid #4fd1a5',
            backgroundColor: 'rgba(79,209,165,0.1)',
          }),
          h(
            'div',
            {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'absolute',
              top: -8,
              right: -8,
              width: 24,
              height: 24,
              borderRadius: 999,
              backgroundColor: '#4fd1a5',
            },
            [h('img', { width: 14, height: 14 }, undefined, { src: check, width: 14, height: 14 })],
          ),
        ]),
      ]),
    ]),
    cursor('mira', 'Mira', { top: 196, left: 236 }, 'dragging'),
    cursor('theo', 'Theo', { top: 286, left: 236 }, ''),
  ],
);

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
    // Right: the board
    board,
  ],
);

const out = resolve('../.github/banner.png');
mkdirSync(resolve('../.github'), { recursive: true });
const rendered = await satori(tree, { width: W, height: H, fonts });
writeFileSync(out, await sharp(Buffer.from(rendered)).png({ compressionLevel: 9 }).toBuffer());
console.log(`wrote ${out}`);
