import type { Art, Deck } from './spec';

// A tiny element builder for satori (no JSX needed, so it runs the same in the browser and in a Worker).
export type El = { type: string; props: Record<string, unknown> & { style?: Record<string, unknown>; children?: unknown } };

export function h(type: string, style: Record<string, unknown>, children?: El[] | El | string, props: Record<string, unknown> = {}): El {
  const clean = Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined));
  return { type, props: { ...props, style: clean, children } };
}

// ---- colour ----
function lum(hex: string) {
  let c = hex.replace('#', '');
  if (c.length === 3) c = [...c].map(x => x + x).join('');
  const v = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Near black or white, whichever reads better on the background. */
export function inkFor(bg: string) {
  return contrast('#141414', bg) >= contrast('#FFFFFF', bg) ? '#141414' : '#FFFFFF';
}

// ---- text ----
/** One line of text. *words* become a solid marker block (Loud) or take the accent colour (Clean). */
export function richLine(line: string, height: number, ink: string, bg: string,
  mark: { mode: 'marker' | 'color' | 'underline' | 'none'; color?: string; textColor?: string } = { mode: 'marker' }, center = false): El {
  // neighbouring marked words on one line join into one run
  const parts = line.replace(/\*\s+\*/g, ' ').split(/(\*[^*]+\*)/).filter(Boolean);
  return h('div', { display: 'flex', height, alignItems: 'center', whiteSpace: 'pre', justifyContent: center ? 'center' : undefined },
    parts.map((p, i) => {
      // punctuation right after a marker block hugs it instead of floating away
      if (!(p.startsWith('*') && p.endsWith('*'))) return h('span', { marginLeft: i > 0 && mark.mode === 'marker' && /^[.,!?:;]/.test(p) ? '-0.04em' : undefined }, p);
      const t = p.slice(1, -1);
      const punctNext = /^[.,!?:;]/.test(parts[i + 1] ?? '');
      if (mark.mode === 'marker') return h('span', { background: mark.color ?? ink, color: mark.textColor ?? bg, padding: punctNext ? '0 0.06em 0 0.12em' : '0 0.12em', marginRight: punctNext ? 0 : '0.04em' }, t);
      if (mark.mode === 'underline') return h('span', { borderBottom: `0.09em solid ${mark.color ?? ink}`, lineHeight: 0.9 }, t);
      if (mark.mode === 'none') return h('span', {}, t);
      return h('span', { color: mark.color ?? ink }, t);
    }));
}

// ---- art ----
function svgDataUri(svg: string) {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  bytes.forEach(b => (bin += String.fromCharCode(b)));
  return 'data:image/svg+xml;base64,' + btoa(bin);
}

/** The picture behind a slide's art, or '' when there is nothing to draw yet. */
export function artSrc(art: Art | undefined, deck: Deck) {
  if (!art) return '';
  if (art.kind === 'svg') return svgDataUri(art.svg);
  if (art.kind === 'image') return art.src;
  if (art.kind === 'upload') return deck.photos?.find(p => p.id === art.photo)?.src ?? '';
  return '';
}

export function artImage(src: string, x: number, y: number, w: number, hgt: number, align: 'center' | 'bottom',
  o: { fit?: 'contain' | 'cover'; border?: number; borderColor?: string; radius?: number } = {}): El {
  const fit = o.fit ?? 'contain';
  if (fit === 'cover') {
    const b = o.border ?? 0;
    return h('div', { position: 'absolute', left: x, top: y, width: w, height: hgt, display: 'flex', border: b ? `${b}px solid ${o.borderColor}` : undefined, borderRadius: o.radius, overflow: 'hidden' },
      h('img', { width: w - 2 * b, height: hgt - 2 * b, objectFit: 'cover', objectPosition: 'center 30%' }, undefined, { src, width: w - 2 * b, height: hgt - 2 * b }));
  }
  return h('div', { position: 'absolute', left: x, top: y, width: w, height: hgt, display: 'flex', justifyContent: 'center', alignItems: align === 'bottom' ? 'flex-end' : 'center' },
    h('img', { width: w, height: hgt, objectFit: 'contain', objectPosition: align === 'bottom' ? 'center bottom' : 'center' }, undefined, { src, width: w, height: hgt }));
}

/** Natural size of a data-URI image (PNG or JPEG header), so cutouts can be placed tight to the text. */
export function imageSize(src: string): { w: number; h: number } | null {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,/.exec(src);
  if (!m) return null;
  const bin = atob(src.slice(m[0].length, m[0].length + 64 * 1024));
  const at = (i: number) => bin.charCodeAt(i);
  if (m[1] === 'png') return { w: (at(16) << 24) | (at(17) << 16) | (at(18) << 8) | at(19), h: (at(20) << 24) | (at(21) << 16) | (at(22) << 8) | at(23) };
  if (m[1] !== 'webp') {
    for (let i = 2; i < bin.length - 9;) {
      if (at(i) !== 0xff) { i++; continue; }
      const marker = at(i + 1);
      if (marker >= 0xc0 && marker <= 0xc3) return { h: (at(i + 5) << 8) | at(i + 6), w: (at(i + 7) << 8) | at(i + 8) };
      i += 2 + ((at(i + 2) << 8) | at(i + 3));
    }
  }
  return null;
}
