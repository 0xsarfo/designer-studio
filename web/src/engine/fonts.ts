import opentype from 'opentype.js';

// Fonts are loaded once, as raw bytes for satori and as parsed fonts for measuring text.
export interface FontSet {
  satori: { name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700 | 800 | 900; style: 'normal' }[];
  measure: Record<string, opentype.Font>;
}

const FILES = [
  { name: 'Bowlby One', file: 'BowlbyOne-Regular.ttf', weight: 400 as const },
  { name: 'Familjen Grotesk', file: 'FamiljenGrotesk-400.ttf', weight: 400 as const },
  { name: 'Familjen Grotesk', file: 'FamiljenGrotesk-500.ttf', weight: 500 as const },
  { name: 'Familjen Grotesk', file: 'FamiljenGrotesk-700.ttf', weight: 700 as const },
  { name: 'Inter', file: 'Inter-400.ttf', weight: 400 as const },
  { name: 'Inter', file: 'Inter-500.ttf', weight: 500 as const },
  { name: 'Inter', file: 'InterDisplay-600.ttf', weight: 600 as const },
  { name: 'Inter', file: 'InterDisplay-700.ttf', weight: 700 as const },
  { name: 'Anton', file: 'Anton-Regular.ttf', weight: 400 as const },
  { name: 'Bebas Neue', file: 'BebasNeue-Regular.ttf', weight: 400 as const },
  { name: 'Archivo Black', file: 'ArchivoBlack-Regular.ttf', weight: 400 as const },
  { name: 'DM Serif Display', file: 'DMSerifDisplay-Regular.ttf', weight: 400 as const },
  { name: 'Instrument Serif', file: 'InstrumentSerif-Regular.ttf', weight: 400 as const },
  { name: 'Abril Fatface', file: 'AbrilFatface-Regular.ttf', weight: 400 as const },
  { name: 'Lilita One', file: 'LilitaOne-Regular.ttf', weight: 400 as const },
  { name: 'Space Mono', file: 'SpaceMono-Regular.ttf', weight: 400 as const },
  { name: 'Space Mono', file: 'SpaceMono-Bold.ttf', weight: 700 as const },
];

/**
 * The type library the designer picks from. lh = line height, ls = letter spacing (em), upper = set in capitals by default.
 * All fonts are SIL Open Font License (free for commercial use), files in public/fonts with their licences.
 */
export const TYPE: Record<string, { family: string; weight: number; lh: number; ls: number; upper?: boolean; feel: string; body?: boolean }> = {
  bowlby: { family: 'Bowlby One', weight: 400, lh: 0.94, ls: -0.01, feel: 'fat, rounded, loud and funny' },
  anton: { family: 'Anton', weight: 400, lh: 0.95, ls: 0, upper: true, feel: 'tall condensed capitals: protest posters, news, sport' },
  bebas: { family: 'Bebas Neue', weight: 400, lh: 0.92, ls: 0.01, upper: true, feel: 'clean condensed capitals: events, fashion, cinema' },
  archivo: { family: 'Archivo Black', weight: 400, lh: 0.98, ls: -0.02, feel: 'heavy modern grotesk: tech, startups, bold claims' },
  inter: { family: 'Inter', weight: 700, lh: 1.04, ls: -0.025, feel: 'clean, modern, professional', body: true },
  familjen: { family: 'Familjen Grotesk', weight: 700, lh: 1.02, ls: -0.02, feel: 'friendly grotesk with character', body: true },
  dmserif: { family: 'DM Serif Display', weight: 400, lh: 1.02, ls: -0.01, feel: 'elegant high-contrast serif: luxury, fashion, food' },
  instrument: { family: 'Instrument Serif', weight: 400, lh: 1.0, ls: -0.01, feel: 'light editorial serif: magazines, calm, premium' },
  abril: { family: 'Abril Fatface', weight: 400, lh: 1.0, ls: 0, feel: 'fat fashion serif: beauty, posters, drama' },
  lilita: { family: 'Lilita One', weight: 400, lh: 1.0, ls: 0, feel: 'rounded and playful: kids, snacks, fun apps' },
  mono: { family: 'Space Mono', weight: 700, lh: 1.08, ls: -0.02, feel: 'typewriter mono: developers, data, receipts', body: true },
};
export const BODY_TYPE: Record<string, { family: string; weight: number; bold: number }> = {
  inter: { family: 'Inter', weight: 500, bold: 700 },
  familjen: { family: 'Familjen Grotesk', weight: 500, bold: 700 },
  mono: { family: 'Space Mono', weight: 400, bold: 700 },
};

let cache: Promise<FontSet> | null = null;

export function loadFonts(base = '/fonts/', fetcher: (url: string) => Promise<ArrayBuffer> = u => fetch(u).then(r => r.arrayBuffer())) {
  cache ??= (async () => {
    const satori: FontSet['satori'] = [];
    const measure: FontSet['measure'] = {};
    const all = await Promise.all(FILES.map(f => fetcher(base + f.file)));
    for (const [i, f] of FILES.entries()) {
      const data = all[i];
      satori.push({ name: f.name, data, weight: f.weight, style: 'normal' });
      measure[`${f.name}:${f.weight}`] = opentype.parse(data.slice(0));
    }
    return { satori, measure };
  })();
  return cache;
}

/** Width of a run of text in px. */
export function textWidth(fonts: FontSet, family: string, weight: number, size: number, text: string, letterSpacing = 0) {
  const font = fonts.measure[`${family}:${weight}`] ?? Object.values(fonts.measure)[0];
  // glyph by glyph (opentype.js's shaping fails on some GSUB tables); kerning from the kern/GPOS pair table
  const scale = size / font.unitsPerEm;
  let w = 0;
  let prev: opentype.Glyph | null = null;
  for (const ch of text) {
    const g = font.charToGlyph(ch);
    if (prev) w += font.getKerningValue(prev, g) * scale;
    w += (g.advanceWidth ?? 0) * scale;
    prev = g;
  }
  return w + letterSpacing * size * Math.max(0, [...text].length - 1);
}

const NB = '\u00A0';
/** A number and its unit (870 GB, GH₵ 50, 9 am) never break across lines. */
export const glueUnits = (t: string) =>
  t.replace(/(\d[\d.,]*)[ \t]+(\*?)(GB|MB|TB|KB|GHS|GH₵|cedis?|pesewas|%|am|pm|kg|km|mins?|hours?|days?|weeks?|years?)\b/gi, `$1${NB}$2$3`)
   .replace(/(GH₵|GHS|\$|£|€)[ \t]+(\d)/g, `$1${NB}$2`);
/**
 * Highlighted *words*: a short phrase ("870 GB", "every week") stays on one line as one block;
 * a long one is marked word by word so it can wrap.
 */
export const keepTogether = (t: string) => glueUnits(t).replace(/\*([^*]+)\*/g, (_m, g: string) =>
  g.length <= 18 || g.trim().split(/[ \t]+/).length <= 2 ? `*${g.trim().replace(/[ \t]+/g, NB)}*` : g.split(/[ \t]+/).map(w => `*${w}*`).join(' '));

/**
 * Break text into lines that fit `maxWidth`, shrinking the size until the block fits `maxHeight`.
 * '\n' in the text is a forced break. Returns the lines and the size used.
 */
export function fitText(
  fonts: FontSet, text: string,
  o: { family: string; weight: number; max: number; min: number; maxWidth: number; maxHeight: number; lineHeight: number; letterSpacing?: number; maxLines?: number },
) {
  const plain = (s: string) => s.replace(/\*/g, '');
  for (let size = o.max; size >= o.min; size -= 2) {
    const lines: string[] = [];
    let tooWide = false;
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of glueUnits(para).split(/[ \t]+/).filter(Boolean)) {
        const next = line ? line + ' ' + word : word;
        if (textWidth(fonts, o.family, o.weight, size, plain(next), o.letterSpacing) <= o.maxWidth) line = next;
        else {
          if (line) lines.push(line);
          line = word;
          if (textWidth(fonts, o.family, o.weight, size, plain(word), o.letterSpacing) > o.maxWidth) tooWide = true;
        }
      }
      lines.push(line);
    }
    const height = lines.length * size * o.lineHeight;
    if (!tooWide && height <= o.maxHeight && (!o.maxLines || lines.length <= o.maxLines)) return { lines, size, fits: true };
  }
  return { lines: text.split('\n'), size: o.min, fits: false };
}
