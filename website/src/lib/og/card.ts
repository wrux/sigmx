// The Open Graph card for one page, 1200×630: the brand lockup, the page's section, its title and
// description, its address, and the brand's diagonal stripes in the corner. Laid out with Satori
// (no React: plain element objects) and rasterised with sharp.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';
import { fonts } from './fonts';

export interface Card {
  /** Small label above the title, e.g. "Plugins / Directives". */
  eyebrow: string;
  title: string;
  description?: string;
  /** The page's path, shown at the bottom, e.g. "/plugins/directives/show/". */
  path: string;
  /** Set titles in the monospace face (API names such as data-show or @get). */
  mono?: boolean;
}

const W = 1200;
const H = 630;
const C = {
  bg: '#0b0d0d',
  line: 'rgba(246,245,235,0.04)',
  accent: '#d7ff00',
  bright: '#f6f5eb',
  soft: '#c4c7bd',
  faint: '#6f756b',
};

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (
  type: string,
  style: Record<string, unknown>,
  children?: unknown,
  extra: Record<string, unknown> = {},
): Node => ({
  type,
  props: { style, children, ...extra },
});
const svgSrc = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

// A 64px grid, as on the site's background.
const grid = svgSrc(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><pattern id="g" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0H0V64" fill="none" stroke="${C.line}" stroke-width="2"/></pattern></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
);
// Two parallel diagonal bands leaving the bottom-right corner.
const stripes = svgSrc(
  `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300" viewBox="0 0 360 300"><path d="M150 300 L360 48 L360 118 L208 300 Z" fill="${C.accent}"/><path d="M268 300 L360 190 L360 260 L326 300 Z" fill="${C.accent}"/></svg>`,
);
const logo = svgSrc(readFileSync(resolve('src/assets/logo-dark.svg'), 'utf8'));

/** Shrink long titles so they stay within three lines. */
const titleSize = (t: string, mono: boolean) => {
  const n = t.length * (mono ? 1.15 : 1);
  return n <= 18 ? 92 : n <= 30 ? 80 : n <= 44 ? 68 : 58;
};

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export async function renderCard(card: Card): Promise<Buffer> {
  const mono = card.mono ?? false;
  const description = card.description?.replace(/`([^`]+)`/g, '$1');
  const tree = h(
    'div',
    {
      width: W,
      height: H,
      display: 'flex',
      position: 'relative',
      backgroundColor: C.bg,
      fontFamily: 'Satoshi',
      color: C.bright,
    },
    [
      h('img', { position: 'absolute', top: 0, left: 0, width: W, height: H }, undefined, {
        src: grid,
        width: W,
        height: H,
      }),
      h('img', { position: 'absolute', right: 0, bottom: 0, width: 360, height: 300 }, undefined, {
        src: stripes,
        width: 360,
        height: 300,
      }),
      h('div', { display: 'flex', flexDirection: 'column', flexGrow: 1, padding: '72px 88px 64px' }, [
        h('img', { height: 44, width: 194 }, undefined, { src: logo, height: 44, width: 194 }),
        h(
          'div',
          { display: 'flex', flexDirection: 'column', marginTop: 'auto', marginBottom: 'auto', maxWidth: 860 },
          [
            h('div', { width: 64, height: 6, backgroundColor: C.accent, marginBottom: 28 }),
            h(
              'div',
              {
                fontFamily: 'IBM Plex Mono',
                fontWeight: 500,
                fontSize: 24,
                letterSpacing: 3,
                textTransform: 'uppercase',
                color: C.accent,
              },
              card.eyebrow,
            ),
            h(
              'div',
              {
                marginTop: 18,
                fontFamily: mono ? 'IBM Plex Mono' : 'Satoshi',
                fontWeight: mono ? 500 : 700,
                fontSize: titleSize(card.title, mono),
                lineHeight: 1.05,
                letterSpacing: mono ? -1 : -2.5,
                color: C.bright,
              },
              clip(card.title, 80),
            ),
            description
              ? h(
                  'div',
                  { marginTop: 26, fontSize: 30, lineHeight: 1.4, color: C.soft, fontWeight: 500, maxWidth: 820 },
                  clip(description, 150),
                )
              : null,
          ].filter(Boolean),
        ),
        h(
          'div',
          { fontFamily: 'IBM Plex Mono', fontSize: 24, color: C.faint },
          `sigmx.dev${card.path === '/' ? '' : card.path}`,
        ),
      ]),
    ],
  );
  const svg = await satori(tree as never, { width: W, height: H, fonts: await fonts() });
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}
