// "Loud": flat saturated colour, a fat rounded display face, short deadpan copy, one big character per slide.
// Studied from publikphigor's public Flyer Carousel examples (Bowlby One + Familjen Grotesk, 1080x1350,
// solid backgrounds, @handle and counter in the footer). He released them for anyone to use and adapt.
import type { Deck, Slide, Format } from '../spec';
import { fitText, type FontSet } from '../fonts';
import { keepTogether } from '../fonts';
import { h, type El, inkFor, artImage, artSrc, richLine } from '../draw';

export const LOUD_PALETTE = ['#F7C600', '#14A38B', '#3A6FD8', '#FF6FA8', '#D42A1F', '#FF7A00', '#141414', '#F6E7C8'];

const DISPLAY = 'Bowlby One';
const BODY = 'Familjen Grotesk';

export function renderLoud(deck: Deck, index: number, fmt: Format, fonts: FontSet): El {
  const s: Slide = deck.slides[index];
  const W = fmt.width, H = fmt.height;
  const u = W / 1080;                 // scale unit
  const landscape = W > H * 1.2;
  const pad = Math.round((landscape ? 64 : 60) * u);
  const ink = s.ink ?? inkFor(s.bg);
  const footerH = Math.round(70 * u);
  const contentBottom = H - pad - footerH;
  const kids: El[] = [];
  const total = deck.slides.length;

  // mark every word of a *highlight* on its own, so a highlight can break across lines
  const words = keepTogether;
  const text = (t0: string, o: { family: string; weight: number; max: number; min: number; width: number; height: number; lh: number; ls?: number; maxLines?: number }) => {
    const t = words(t0);
    const fit = fitText(fonts, t, { family: o.family, weight: o.weight, max: o.max, min: o.min, maxWidth: o.width, maxHeight: o.height, lineHeight: o.lh, letterSpacing: o.ls, maxLines: o.maxLines });
    const height = Math.ceil(fit.lines.length * fit.size * o.lh);
    const el = (x: number, y: number, color = ink) => h('div', {
      position: 'absolute', left: x, top: y, width: o.width, display: 'flex', flexDirection: 'column',
      fontFamily: o.family, fontWeight: o.weight, fontSize: fit.size, lineHeight: o.lh, color, letterSpacing: o.ls ? `${o.ls}em` : undefined,
    }, fit.lines.map(l => richLine(l, fit.size * o.lh, ink, s.bg)));
    return { el, height, size: fit.size, fits: fit.fits };
  };

  const display = (t: string, max: number, maxH: number, width = W - 2 * pad, maxLines?: number) =>
    text(t, { family: DISPLAY, weight: 400, max: Math.round(max * u), min: Math.round(44 * u), width, height: maxH, lh: 0.94, ls: -0.01, maxLines });
  const body = (t: string, size: number, width: number, maxH: number, weight = 500) =>
    text(t, { family: BODY, weight, max: Math.round(size * u), min: Math.round(28 * u), width, height: maxH, lh: 1.3 });

  const art = (x: number, y: number, w: number, hgt: number, align: 'center' | 'bottom' = 'bottom') => {
    const src = artSrc(s.art, deck);
    if (!src || w < 40 || hgt < 40) return;
    const framed = (s.art?.kind === 'upload' || s.art?.kind === 'image') && s.art.frame;
    if (framed) {
      // a framed photo keeps its own shape: a white-bordered print, sized to the space
      const fw = Math.min(w, Math.round(hgt * 0.8)), fh = Math.min(hgt, Math.round(fw * 1.0));
      kids.push(artImage(src, x + Math.round((w - fw) / 2), y + (align === 'bottom' ? hgt - fh : Math.round((hgt - fh) / 2)), fw, fh, align, { fit: 'cover', border: Math.round(14 * u), borderColor: '#FFFFFF' }));
    } else kids.push(artImage(src, x, y, w, hgt, align));
  };

  let y = pad + (fmt.id === 'story' ? Math.round(120 * u) : Math.round(20 * u));

  if (s.layout === 'hook' || s.layout === 'poster' || s.layout === 'statement' || s.layout === 'split' || s.layout === 'profile') {
    const textW = landscape ? Math.round(W * 0.5) : W - 2 * pad;
    const head = display(s.headline, landscape ? 104 : 118, H * (landscape ? 0.5 : 0.3), textW);
    kids.push(head.el(pad, y));
    y += head.height + Math.round(28 * u);
    if (s.sub) {
      const sub = body(s.sub, 40, Math.min(textW, Math.round(860 * u)), H * 0.16);
      kids.push(sub.el(pad, y));
      y += sub.height;
    }
    if (s.layout === 'poster') {
      // details and the call to action sit at the bottom; the art takes what is left
      let by = contentBottom;
      if (s.cta) {
        const cta = body(s.cta, 36, W - 2 * pad - Math.round(64 * u), Math.round(60 * u), 700);
        const ch = cta.height + Math.round(44 * u);
        by -= ch;
        kids.push(h('div', { position: 'absolute', left: pad, top: by, display: 'flex', padding: `${Math.round(22 * u)}px ${Math.round(32 * u)}px`, borderRadius: Math.round(999 * u), background: ink, color: s.bg, fontFamily: BODY, fontWeight: 700, fontSize: cta.size }, s.cta.replace(/\*/g, '')));
        by -= Math.round(26 * u);
      }
      if (s.details?.length) {
        const det = body(s.details.join('\n'), 34, W - 2 * pad, H * 0.16, 700);
        by -= det.height;
        kids.push(det.el(pad, by));
        by -= Math.round(26 * u);
      }
      if (landscape) art(Math.round(W * 0.55), pad, W - Math.round(W * 0.55) - pad, contentBottom - pad, 'center');
      else art(pad, y + Math.round(24 * u), W - 2 * pad, by - y - Math.round(24 * u));
    } else if (landscape) {
      art(Math.round(W * 0.56), pad, W - Math.round(W * 0.56) - pad, contentBottom - pad, 'center');
    } else {
      art(0, y + Math.round(20 * u), W, contentBottom - y - Math.round(4 * u));
    }
  } else if (s.layout === 'number') {
    const figW = landscape ? Math.round(W * 0.5) : Math.round(W * 0.66);
    const fig = text(s.figure ?? '', { family: DISPLAY, weight: 400, max: Math.round(400 * u), min: Math.round(120 * u), width: figW, height: H * 0.3, lh: 0.86, ls: -0.03, maxLines: 1 });
    kids.push(fig.el(pad - Math.round(8 * u), y));
    const artBesideW = W - pad - (pad + figW) - Math.round(10 * u);
    y += fig.height;
    if (s.figureWord) {
      const word = display(s.figureWord, 130, H * 0.2, W - 2 * pad, 2);
      kids.push(word.el(pad, y));
      y += word.height;
    }
    let by = contentBottom;
    if (s.sub) {
      const sub = body(s.sub, 40, W - 2 * pad, H * 0.16, 500);
      by -= sub.height;
      kids.push(sub.el(pad, by));
      by -= Math.round(30 * u);
    }
    if (landscape) art(pad + figW + Math.round(20 * u), pad, W - figW - 2 * pad - Math.round(20 * u), by - pad, 'center');
    else if (by - y > H * 0.18) art(0, y + Math.round(24 * u), W, by - y - Math.round(24 * u));
    else art(pad + figW + Math.round(10 * u), pad + Math.round(20 * u), artBesideW, Math.round(H * 0.22), 'center');
  } else if (s.layout === 'list') {
    const head = display(s.headline, 112, H * 0.2);
    kids.push(head.el(pad, y));
    y += head.height + Math.round(44 * u);
    const cardW = Math.round((landscape ? 0.5 : 0.62) * W);
    const ip = Math.round(36 * u);
    const lines = (s.lines ?? []).join('\n');
    const L = body(lines, 42, cardW - 2 * ip, H * 0.3, 700);
    const R = s.result ? display(s.result, 46, H * 0.12, cardW - 2 * ip) : null;
    const rule = Math.round(5 * u);
    const cardH = ip * 2 + L.height + (R ? Math.round(40 * u) + rule + R.height : 0);
    const card: El[] = [L.el(ip, ip, '#141414')];
    if (R) {
      card.push(h('div', { position: 'absolute', left: ip, top: ip + L.height + Math.round(28 * u), width: cardW - 2 * ip, height: rule, background: '#141414' }));
      card.push(R.el(ip, ip + L.height + Math.round(40 * u) + rule, '#141414'));
    }
    kids.push(h('div', { position: 'absolute', left: pad, top: y, width: cardW, height: cardH, background: '#FFFFFF', display: 'flex' }, card));
    const cardTop = y;
    y += cardH + Math.round(48 * u);
    if (s.sub) {
      const sub = body(s.sub, 40, W - 2 * pad, contentBottom - y, 700);
      kids.push(sub.el(pad, y));
      y += sub.height + Math.round(30 * u);
    }
    // the art takes the big free area under the text when there is one, else it sits beside the card
    if (!landscape && contentBottom - y > H * 0.22) art(pad, y, W - 2 * pad, contentBottom - y - Math.round(10 * u));
    else art(pad + cardW + Math.round(10 * u), cardTop, W - pad - cardW - Math.round(10 * u), cardH, 'center');
  } else if (s.layout === 'closer') {
    // with a picture, the bottom third is kept for it and the text fits above; without one, text sits lower
    const hasArt = !!artSrc(s.art, deck);
    const artH = hasArt ? Math.round(H * (landscape ? 0 : 0.42)) : 0;
    const textW = landscape && hasArt ? Math.round(W * 0.56) : W - 2 * pad;
    let top = hasArt ? y : Math.max(y, Math.round(H * (landscape ? 0.2 : 0.26)));
    const room = contentBottom - artH - top;
    const head = display(s.headline, landscape ? 130 : 150, hasArt ? room * 0.62 : H * 0.42, textW);
    kids.push(head.el(pad, top));
    top += head.height + Math.round(30 * u);
    if (s.sub) {
      const sub = body(s.sub, 42, Math.min(textW, Math.round(900 * u)), H * 0.16);
      kids.push(sub.el(pad, top));
      top += sub.height + Math.round(34 * u);
    }
    if (s.cta) {
      const label = s.cta.replace(/\*/g, '');
      const c = body(label, 34, textW - Math.round(64 * u), Math.round(60 * u), 700);
      kids.push(h('div', { position: 'absolute', left: pad, top, display: 'flex', padding: `${Math.round(22 * u)}px ${Math.round(32 * u)}px`, borderRadius: 999, background: ink, color: s.bg, fontFamily: BODY, fontWeight: 700, fontSize: c.size }, label));
      top += c.height + Math.round(64 * u);
    }
    if (landscape && hasArt) art(pad + textW + Math.round(20 * u), pad, W - textW - 2 * pad - Math.round(20 * u), contentBottom - pad, 'center');
    else art(pad, Math.min(top, contentBottom - artH), W - 2 * pad, contentBottom - Math.min(top, contentBottom - artH), 'bottom');
  }

  // footer: @handle left, site in the middle, counter or "Swipe" right
  const fs = Math.round(27 * u);
  const fy = H - pad - fs;
  const foot = (x: number, txt: string, align: 'flex-start' | 'center' | 'flex-end', width: number) =>
    h('div', { position: 'absolute', left: x, top: fy, width, display: 'flex', justifyContent: align, fontFamily: BODY, fontWeight: 700, fontSize: fs, color: ink }, txt);
  const third = Math.round((W - 2 * pad) / 3);
  if (deck.brand.handle) kids.push(foot(pad, deck.brand.handle, 'flex-start', third));
  if (deck.brand.site && total > 1) kids.push(foot(pad + third, deck.brand.site, 'center', third));
  if (total > 1) kids.push(foot(W - pad - third, index === 0 ? 'Swipe →' : `${index + 1}/${total}`, 'flex-end', third));

  return h('div', { width: W, height: H, display: 'flex', position: 'relative', background: s.bg, overflow: 'hidden' }, kids);
}
