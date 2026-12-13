// "Clean": the editorial personal-brand look. Light grey slides, a dark cover, bold tight Inter headlines
// with one accent colour for key words, real photos (framed or cut out) and a thin arrow rule at the bottom.
// Studied from the layout of LinkedIn/Instagram personal-brand carousels; the copy is always the person's own.
import type { Deck, Slide, Format } from '../spec';
import { fitText, type FontSet } from '../fonts';
import { keepTogether } from '../fonts';
import { h, type El, artImage, artSrc, richLine, contrast } from '../draw';

const F = 'Inter';
export const CLEAN_DEFAULTS = { light: '#EFEFEF', dark: '#0C0C0C', ink: '#111111', accent: '#E3211B' };

function neutral(hex: string) {
  const c = hex.replace('#', '').padEnd(6, '0');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) < 28;
}

export function renderClean(deck: Deck, index: number, fmt: Format, fonts: FontSet): El {
  const s: Slide = deck.slides[index];
  const W = fmt.width, H = fmt.height;
  const u = W / 1080;
  const landscape = W > H * 1.2;
  const total = deck.slides.length;
  const last = index === total - 1;
  const accent = deck.brand.accent ?? CLEAN_DEFAULTS.accent;
  const isCover = s.layout === 'hook';
  // Clean keeps to neutral backdrops: a saturated colour from another look falls back to grey (or near-black on the cover)
  const bg = s.bg && neutral(s.bg) ? s.bg : isCover ? CLEAN_DEFAULTS.dark : CLEAN_DEFAULTS.light;
  const ink = s.ink ?? (contrast('#111111', bg) >= contrast('#FFFFFF', bg) ? CLEAN_DEFAULTS.ink : '#FFFFFF');
  const mark = { mode: 'color' as const, color: contrast(accent, bg) >= 2.2 ? accent : ink };
  const padX = Math.round(88 * u);
  const top = Math.round(78 * u);
  const kids: El[] = [];
  const back: El[] = []; // drawn first, behind the pictures (the rule and arrow)

  const words = keepTogether;
  const text = (t0: string, o: { weight: number; max: number; min?: number; width: number; height: number; lh: number; ls?: number; align?: 'left' | 'center'; color?: string }) => {
    const fit = fitText(fonts, words(t0), { family: F, weight: o.weight, max: Math.round(o.max * u), min: Math.round((o.min ?? 22) * u), maxWidth: o.width, maxHeight: o.height, lineHeight: o.lh, letterSpacing: o.ls });
    const height = Math.ceil(fit.lines.length * fit.size * o.lh);
    const el = (x: number, y: number) => h('div', {
      position: 'absolute', left: x, top: y, width: o.width, display: 'flex', flexDirection: 'column', alignItems: o.align === 'center' ? 'center' : 'flex-start',
      fontFamily: F, fontWeight: o.weight, fontSize: fit.size, lineHeight: o.lh, color: o.color ?? ink, letterSpacing: o.ls ? `${o.ls}em` : undefined,
    }, fit.lines.map(l => richLine(l, fit.size * o.lh, ink, bg, mark)));
    return { el, height, size: fit.size };
  };
  const headline = (t: string, max: number, width: number, maxH: number, align: 'left' | 'center' = 'left') =>
    text(t, { weight: 700, max, min: 44, width, height: maxH, lh: 1.06, ls: -0.03, align });
  const para = (t: string, max: number, width: number, maxH: number, align: 'left' | 'center' = 'left', weight = 400) =>
    text(t, { weight, max, min: 28, width, height: maxH, lh: 1.3, ls: -0.01, align });

  // ---- header: brand mark left, handle right ----
  const hs = Math.round(26 * u);
  if (deck.brand.logo) kids.push(h('img', { position: 'absolute', left: padX, top: top - Math.round(10 * u), height: Math.round(54 * u), objectFit: 'contain' }, undefined, { src: deck.brand.logo, height: Math.round(54 * u), width: Math.round(160 * u) }));
  else kids.push(h('div', { position: 'absolute', left: padX, top, display: 'flex', fontFamily: F, fontWeight: 700, fontSize: Math.round(26 * u), letterSpacing: '-0.02em', color: ink }, deck.brand.name || ''));
  if (deck.brand.handle) kids.push(h('div', { position: 'absolute', right: padX, top: top + Math.round(3 * u), display: 'flex', fontFamily: F, fontWeight: 500, fontSize: hs, color: ink, opacity: 0.9 }, deck.brand.handle));

  // ---- footer: thin rule with an arrow (not on the last slide); the cover gets an accent dot ----
  const ruleY = H - Math.round(112 * u);
  const footer = () => {
    if (last && total > 1) return;
    if (isCover && total > 1) {
      const d = Math.round(44 * u);
      back.push(h('div', { position: 'absolute', right: padX, top: ruleY - d / 2, width: d, height: d, borderRadius: d, background: accent, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontFamily: F, fontWeight: 700, fontSize: Math.round(26 * u) }, '→'));
      return;
    }
    if (total < 2) return;
    const lw = Math.max(1, Math.round(2 * u));
    back.push(h('div', { position: 'absolute', left: padX, top: ruleY, width: W - 2 * padX, height: lw, background: ink, opacity: 0.85 }));
    const a = Math.round(14 * u);
    back.push(h('div', { position: 'absolute', left: W - padX - a * 1.4, top: ruleY - a + lw / 2, width: a * 1.4, height: a * 1.4, borderTop: `${lw}px solid ${ink}`, borderRight: `${lw}px solid ${ink}`, transform: 'rotate(45deg)', transformOrigin: 'top right', opacity: 0.85 }));
  };

  // ---- the picture ----
  const src = artSrc(s.art, deck);
  const cut = s.art?.kind === 'image' && s.art.cutout !== false && !s.art.frame;
  const picture = (x: number, y: number, w: number, hgt: number, o: { bleed?: boolean; align?: 'left' | 'center' } = {}) => {
    if (!src || w < 60 || hgt < 60) return;
    if (cut) {
      // cutouts stand on the bottom edge of the slide, like a portrait in front of the backdrop
      kids.push(artImage(src, x, y, w, hgt, 'bottom'));
      return;
    }
    if (o.bleed) { kids.push(artImage(src, x, y, w, hgt, 'center', { fit: 'cover' })); return; }
    // a framed photo: as big as the free space allows (full text width, up to a 4:5 shape), accent border on light slides
    let fw = Math.min(w, Math.round(W * (landscape ? 0.46 : 1)));
    let fh = Math.min(hgt, Math.round(fw * 1.25));
    fh = Math.min(fh, hgt - Math.round(36 * u)); // room for the border and air above the arrow rule
    const fx = o.align === 'center' ? x + Math.round((w - fw) / 2) : x;
    kids.push(artImage(src, fx, y, fw, fh, 'center', { fit: 'cover', border: Math.round(7 * u), borderColor: s.art?.kind === 'upload' || isCover ? accent : bg }));
  };

  const textW = landscape ? Math.round(W * 0.48) : W - 2 * padX;
  let y = top + Math.round((landscape ? 110 : 150) * u);
  const bottomFree = (cut ? H : ruleY - Math.round(28 * u));

  if (s.layout === 'split') {
    // text on a white panel on top, photo fills the rest
    const panelPad = Math.round(64 * u);
    let ty = top + Math.round(90 * u);
    const hd = headline(s.headline, 76, W - 2 * padX, H * 0.28);
    const parts: El[] = [hd.el(padX, ty)];
    ty += hd.height + Math.round(18 * u);
    if (s.sub) { const p = para(s.sub, 38, W - 2 * padX, H * 0.18); parts.push(p.el(padX, ty)); ty += p.height; }
    const panelH = Math.max(Math.round(H * 0.34), ty + panelPad);
    kids.length = 0;
    kids.push(h('div', { position: 'absolute', left: 0, top: 0, width: W, height: panelH, background: '#FFFFFF', display: 'flex' }));
    // header again, on the white panel
    kids.push(h('div', { position: 'absolute', left: padX, top, display: 'flex', fontFamily: F, fontWeight: 700, fontSize: Math.round(24 * u), letterSpacing: '-0.02em', color: '#111111' }, deck.brand.name));
    if (deck.brand.handle) kids.push(h('div', { position: 'absolute', right: padX, top: top + Math.round(3 * u), display: 'flex', fontFamily: F, fontSize: hs, color: '#111111' }, deck.brand.handle));
    kids.push(...parts);
    if (src) kids.push(artImage(src, 0, panelH, W, H - panelH, 'center', { fit: cut ? 'contain' : 'cover' }));
    return h('div', { width: W, height: H, display: 'flex', position: 'relative', background: cut ? bg : '#D9D9D9', overflow: 'hidden' }, [...back, ...kids]);
  }

  // Every text block is stacked first, then placed: under the header when a picture follows,
  // on the bottom margin (above the rule) when the slide is type only. One left edge on every slide.
  type Item = { el: (x: number, y: number) => El; height: number; gap: number; dx?: number };
  const stack: Item[] = [];
  const add = (b: { el: (x: number, y: number) => El; height: number }, gap: number, dx = 0) => stack.push({ ...b, gap, dx });
  const stackH = () => stack.reduce((a, b, i) => a + b.height + (i ? b.gap : 0), 0);
  const place = (y0: number) => { let yy = y0; stack.forEach((b, i) => { if (i) yy += b.gap; kids.push(b.el(padX + (b.dx ?? 0), yy)); yy += b.height; }); return yy; };
  const typeOnly = !src && !landscape;
  const big = typeOnly ? 1.3 : 1; // no picture: the words are the picture

  if (s.layout === 'profile') {
    add(headline(`*${s.headline.replace(/\*/g, '')}*`, 84 * big, textW, H * 0.2), 0);
    if (s.sub) add(para(s.sub, 42, textW, H * 0.2, 'left', 500), Math.round(14 * u));
  } else if (s.layout === 'closer') {
    add(headline(s.headline, 76 * big, textW, H * 0.34), 0);
    if (s.sub) add(para(s.sub, 40, textW, H * 0.22), Math.round(28 * u));
    if (s.cta) {
      const c = para(s.cta.replace(/\*/g, ''), 34, textW - Math.round(64 * u), Math.round(70 * u), 'left', 600);
      const ph = c.height + Math.round(40 * u);
      add({ height: ph, el: (x, yy) => h('div', { position: 'absolute', left: x, top: yy, display: 'flex', alignItems: 'center', height: ph, padding: `0 ${Math.round(32 * u)}px`, borderRadius: ph, background: accent, color: '#FFFFFF', fontFamily: F, fontWeight: 600, fontSize: c.size }, s.cta!.replace(/\*/g, '')) }, Math.round(40 * u));
    }
  } else if (s.layout === 'number') {
    add(text(s.figure ?? '', { weight: 700, max: 340, min: 140, width: textW, height: H * 0.3, lh: 0.95, ls: -0.05, color: accent }), 0, -Math.round(8 * u));
    if (s.figureWord) add(headline(s.figureWord, 76 * big, textW, H * 0.16), Math.round(10 * u));
    if (s.sub) add(para(s.sub, 40, textW, H * 0.2), Math.round(24 * u));
  } else if (s.layout === 'list') {
    if (s.headline) add(headline(s.headline, 76 * big, textW, H * 0.24), 0);
    for (const [i, line] of (s.lines ?? []).entries()) {
      const l = para(line, 40, textW - Math.round(48 * u), H * 0.1, 'left', 500);
      add({ height: l.height, el: (x, yy) => h('div', { position: 'absolute', left: x, top: yy, width: textW, height: l.height, display: 'flex' }, [
        h('div', { position: 'absolute', left: 0, top: Math.round(l.size * 0.64), width: Math.round(20 * u), height: Math.round(4 * u), background: accent }),
        l.el(Math.round(48 * u), 0),
      ]) }, i ? Math.round(18 * u) : Math.round(40 * u));
    }
    if (s.result) add(headline(`*${s.result.replace(/\*/g, '')}*`, 56, textW, H * 0.14), Math.round(36 * u));
    if (s.sub) add(para(s.sub, 36, textW, H * 0.14), Math.round(20 * u));
  } else {
    // hook (cover), statement, poster
    add(headline(s.headline, (isCover ? 96 : 84) * big, textW, H * (typeOnly ? 0.42 : 0.32)), 0);
    if (s.sub) add(para(s.sub, 40, textW, H * 0.22), Math.round(28 * u));
    if (s.layout === 'poster') {
      if (s.details?.length) add(para(s.details.join('\n'), 36, textW, H * 0.18, 'left', 600), Math.round(36 * u));
      if (s.cta) {
        const c = para(s.cta, 34, textW - Math.round(64 * u), Math.round(70 * u), 'left', 600);
        const ph = c.height + Math.round(40 * u);
        add({ height: ph, el: (x, yy) => h('div', { position: 'absolute', left: x, top: yy, display: 'flex', alignItems: 'center', height: ph, padding: `0 ${Math.round(32 * u)}px`, borderRadius: Math.round(10 * u), background: accent, color: '#FFFFFF', fontFamily: F, fontWeight: 600, fontSize: c.size }, s.cta!) }, Math.round(36 * u));
      }
    }
  }
  if (typeOnly && !isCover) y = place(bottomFree - Math.round(64 * u) - stackH());
  else y = place(y);

  // the picture takes the space under the text (or the right half on wide formats)
  if (landscape) picture(Math.round(W * 0.54), cut ? Math.round(H * 0.12) : top + Math.round(110 * u), W - Math.round(W * 0.54) - padX, (cut ? H : ruleY - Math.round(30 * u)) - (cut ? Math.round(H * 0.12) : top + Math.round(110 * u)), { align: 'center' });
  else if (src && !cut && s.art?.kind === 'image' && !s.art.frame) {
    // a photo is the subject: edge to edge from under the text to the bottom of the slide, no rule over it
    const py = y + Math.round(48 * u);
    kids.push(artImage(src, 0, py, W, H - py, 'center', { fit: 'cover' }));
    return h('div', { width: W, height: H, display: 'flex', position: 'relative', background: bg, overflow: 'hidden' }, [...back, ...kids]);
  } else picture(cut ? Math.round(W * 0.06) : padX, y + Math.round(30 * u), cut ? Math.round(W * 0.88) : W - 2 * padX, bottomFree - y - Math.round(30 * u), { align: cut ? 'center' : 'left' });
  footer();
  return h('div', { width: W, height: H, display: 'flex', position: 'relative', background: bg, overflow: 'hidden' }, [...back, ...kids]);
}
