// Node renderer for the connector: the same engine as the studio (satori -> resvg), with fonts and the resvg
// wasm read from disk. Writes every slide as PNG, the deck as a PDF and both in a ZIP, and makes one preview sheet.
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import satori from 'satori';
import { zipSync } from 'fflate';
import { initRenderer, slideSVG, svgToPNG, deckPDF } from '../../src/engine/render';
import { loadFonts, type FontSet } from '../../src/engine/fonts';
import { formatById } from '../../src/engine/formats';
import type { Deck, Format } from '../../src/engine/spec';

let ready: Promise<FontSet> | null = null;

/** publicDir = the studio's public/ folder (fonts/ and resvg.wasm). */
export function initEngine(publicDir: string) {
  ready ??= (async () => {
    await initRenderer(readFileSync(publicDir + '/resvg.wasm'));
    return loadFonts(publicDir + '/fonts/', async p => {
      const b = await readFile(p);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    });
  })();
  return ready;
}

export interface Rendered {
  files: { name: string; bytes: Uint8Array; type: string }[]; // slide PNGs, PDF, ZIP
  sheet: Uint8Array;                                         // all slides side by side, small (PNG)
  format: Format;
}

const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

/** Renders one deck in one format. */
export async function renderDeck(deck: Deck, formatId: string): Promise<Rendered> {
  if (!ready) throw new Error('engine not initialised');
  const fonts = await ready;
  const fmt = formatById(formatId);
  const pngs: Uint8Array[] = [];
  const thumbs: Uint8Array[] = [];
  for (let i = 0; i < deck.slides.length; i++) {
    const svg = await slideSVG(deck, i, fmt, fonts);
    pngs.push(await svgToPNG(svg, fmt.width, 1));
    thumbs.push(await svgToPNG(svg, fmt.width, 300 / fmt.width));
  }
  const pdf = await deckPDF(pngs, fmt);
  const slug = fmt.id;
  const files = pngs.map((bytes, i) => ({ name: `${slug}-${String(i + 1).padStart(2, '0')}.png`, bytes, type: 'image/png' }));
  files.push({ name: `${slug}.pdf`, bytes: pdf, type: 'application/pdf' });
  const zip = zipSync(Object.fromEntries(files.map(f => [f.name, [f.bytes, { level: 0 }]])), { level: 0 });
  files.push({ name: `${slug}.zip`, bytes: zip, type: 'application/zip' });
  return { files, sheet: await previewSheet(thumbs, fmt, fonts), format: fmt };
}

/** One image with every slide in a row (wrapping after 5), numbered, so the designer can check the whole deck at once. */
async function previewSheet(thumbs: Uint8Array[], fmt: Format, fonts: FontSet) {
  const tw = 300, th = Math.round(300 * fmt.height / fmt.width), gap = 16, perRow = Math.min(5, thumbs.length);
  const rows = Math.ceil(thumbs.length / perRow);
  const W = perRow * tw + (perRow + 1) * gap, H = rows * (th + 34) + (rows + 1) * gap - 4;
  const cell = (t: Uint8Array, i: number) => ({
    type: 'div', props: { style: { display: 'flex', flexDirection: 'column', width: tw, marginLeft: gap, marginTop: gap }, children: [
      { type: 'img', props: { src: 'data:image/png;base64,' + b64(t), width: tw, height: th, style: { width: tw, height: th } } },
      { type: 'div', props: { style: { display: 'flex', height: 30, alignItems: 'center', fontSize: 18, fontFamily: 'Inter', color: '#555' }, children: `Slide ${i + 1}` } },
    ] },
  });
  const tree = { type: 'div', props: { style: { display: 'flex', flexWrap: 'wrap', width: W, height: H, background: '#E9E9E9', alignContent: 'flex-start' }, children: thumbs.map(cell) } };
  const svg = await satori(tree as never, { width: W, height: H, fonts: fonts.satori });
  return svgToPNG(svg, W, 1);
}
