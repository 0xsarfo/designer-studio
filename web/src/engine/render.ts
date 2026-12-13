import satori from 'satori';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import { PDFDocument } from 'pdf-lib';
import type { Deck, Format } from './spec';
import type { FontSet } from './fonts';
import { renderLoud } from './styles/loud';
import { renderClean } from './styles/clean';
import { renderConcept } from './styles/concept';

// Styles are plug-ins: (deck, slide index, format, fonts) -> element tree. Add new looks here.
export const STYLES: Record<string, { label: string; render: typeof renderLoud }> = {
  loud: { label: 'Loud', render: renderLoud },
  clean: { label: 'Clean', render: renderClean },
  concept: { label: 'Concept', render: renderConcept },
};

let wasmReady: Promise<void> | null = null;
export function initRenderer(wasm: Promise<Response> | ArrayBuffer | WebAssembly.Module) {
  // resvg can be initialised once per page; a second copy of this module (hot reload, a Worker isolate reuse) must not fail
  wasmReady ??= initWasm(wasm as never).catch(e => { if (!String(e).includes('Already initialized')) throw e; });
  return wasmReady;
}

/** One slide as SVG. Text is turned into outlines, so the SVG opens the same in Illustrator, Figma or a browser. */
export async function slideSVG(deck: Deck, i: number, fmt: Format, fonts: FontSet) {
  const style = STYLES[deck.style] ?? STYLES.loud;
  const tree = style.render(deck, i, fmt, fonts);
  return satori(tree as never, { width: fmt.width, height: fmt.height, fonts: fonts.satori });
}

/** SVG to PNG bytes. scale 2 = retina export. */
export async function svgToPNG(svg: string, width: number, scale = 1) {
  await wasmReady;
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: Math.round(width * scale) }, font: { loadSystemFonts: false } });
  return r.render().asPng();
}

/** All slides as one PDF (LinkedIn document posts, print). Pages are the slide size in points at 72 dpi. */
export async function deckPDF(pngs: Uint8Array[], fmt: Format) {
  const pdf = await PDFDocument.create();
  const pw = fmt.id === 'a4' ? 595.28 : fmt.width * 0.75;
  const ph = fmt.id === 'a4' ? 841.89 : fmt.height * 0.75;
  for (const bytes of pngs) {
    const img = await pdf.embedPng(bytes);
    pdf.addPage([pw, ph]).drawImage(img, { x: 0, y: 0, width: pw, height: ph });
  }
  return pdf.save();
}
