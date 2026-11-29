// Fonts for the Open Graph images. Satori needs font files, not CSS. IBM Plex Mono comes from
// @fontsource (OFL). Satoshi is fetched from Fontshare once, at build time, and kept in a
// gitignored cache, since its licence does not cover committing the files to a public repo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Weight = 400 | 500 | 700 | 900;
export interface Font {
  name: string;
  data: ArrayBuffer;
  weight: Weight;
  style: 'normal';
}

const CACHE = resolve('node_modules/.cache/sigmx-og');
const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

async function satoshi(weights: Weight[]): Promise<Font[]> {
  mkdirSync(CACHE, { recursive: true });
  const missing = weights.filter((w) => !existsSync(resolve(CACHE, `satoshi-${w}.ttf`)));
  if (missing.length) {
    const css = await (await fetch(`https://api.fontshare.com/v2/css?f[]=satoshi@${missing.join(',')}`)).text();
    // One @font-face per weight; take its TrueType source.
    for (const block of css.split('@font-face').slice(1)) {
      const weight = Number(block.match(/font-weight:\s*(\d+)/)?.[1]);
      const url = block.match(/url\('([^']+\.ttf)'\)/)?.[1];
      if (!url || !missing.includes(weight as Weight)) continue;
      const res = await fetch(url.startsWith('//') ? `https:${url}` : url);
      if (!res.ok) throw new Error(`[og] could not download Satoshi ${weight}: ${res.status}`);
      writeFileSync(resolve(CACHE, `satoshi-${weight}.ttf`), Buffer.from(await res.arrayBuffer()));
    }
  }
  return weights.map((weight) => {
    const file = resolve(CACHE, `satoshi-${weight}.ttf`);
    if (!existsSync(file)) throw new Error(`[og] Satoshi ${weight} is missing from ${CACHE}`);
    return { name: 'Satoshi', data: buffer(readFileSync(file)), weight, style: 'normal' as const };
  });
}

const plexMono = (weight: 400 | 500): Font => ({
  name: 'IBM Plex Mono',
  data: buffer(
    readFileSync(resolve(`node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-${weight}-normal.woff`)),
  ),
  weight,
  style: 'normal',
});

let loaded: Promise<Font[]> | undefined;
export const fonts = () => (loaded ??= satoshi([500, 700]).then((s) => [...s, plexMono(400), plexMono(500)]));
