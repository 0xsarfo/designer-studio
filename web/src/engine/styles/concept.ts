// "Concept": one renderer for any look the designer invents. The concept (deck.concept) picks the type pairing,
// colours, highlight style, picture treatment, ornaments, alignment and footer; slides pick a layout, a picture
// and/or a graphic drawn in code. Any combination is valid, so the looks are not limited to a few templates.
import { PHOTO_LIKE, type Deck, type Slide, type Format, type Concept, type ArtLook } from '../spec';
import { fitText, TYPE, BODY_TYPE, type FontSet } from '../fonts';
import { keepTogether } from '../fonts';
import { h, type El, inkFor, contrast, artImage, artSrc, richLine, imageSize } from '../draw';
import { drawWidget } from '../widgets';

const HEX = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_CONCEPT: Concept = {
  name: 'Bold', display: 'archivo', body: 'inter', upper: false, ink: '', accent: '#FF5A1F', paper: '#FFFFFF',
  highlight: 'marker', align: 'left', picture: 'cutout', ornament: 'none', footer: 'handle', art: 'clay',
};

export function renderConcept(deck: Deck, index: number, fmt: Format, fonts: FontSet): El {
  const c: Concept = { ...DEFAULT_CONCEPT, ...(deck.concept ?? {}) };
  // retired ornaments (AI-design giveaways: top stripes, crop marks) draw nothing
  if (!['none', 'arrow', 'label', 'wall', 'grid', 'tape'].includes(c.ornament)) c.ornament = 'none';
  let s: Slide = deck.slides[index];
  // a "fill" slide: its photo covers the whole slide and white text sits on a dark fade at the bottom
  const fillSrc = s.fill && ['hook', 'poster', 'statement', 'closer', 'number'].includes(s.layout) ? artSrc(s.art, deck) : '';
  const photo = s.art?.kind === 'upload' ? deck.photos?.find(p => p.id === (s.art as { photo: string }).photo) : undefined;
  // behind / cutout need a clean cut-out of a person who is big enough in the frame
  const W = fmt.width, H = fmt.height;
  let layered = fillSrc && (s.fill === 'behind' || s.fill === 'cutout') && photo?.cut && photo.box && photo.box.h >= 0.4 ? s.fill : '';
  // "behind" keeps the photo's own crop, so the person cannot move: when their head sits high in the frame the
  // giant type would run through their face and the key word stops reading. Then the slide is a plain photo fill.
  if (layered === 'behind' && photo?.cut && photo.box) {
    const size = imageSize(photo.cut) ?? { w: 1000, h: 1250 };
    const sc = Math.max(W / size.w, H / size.h);
    const headTop = (H - size.h * sc) * 0.3 + photo.box.y * size.h * sc;
    if (headTop < H * 0.3) layered = '';
  }
  if (fillSrc && layered !== 'cutout') s = { ...s, bg: '#0B0B0D', ink: '#FFFFFF' };
  if (layered === 'cutout') s = { ...s, ink: inkFor(s.bg) };
  const u = W / 1080;
  const landscape = W > H * 1.2;
  const pad = Math.round((landscape ? 64 : 64) * u);
  const total = deck.slides.length;
  const center = c.align === 'center';

  // ---- tokens (anything unreadable falls back to something that reads) ----
  const disp = TYPE[c.display] ?? TYPE.archivo;
  const bodyT = BODY_TYPE[c.body] ?? BODY_TYPE.inter;
  const upper = c.upper || !!disp.upper;
  const ink = s.ink ?? (HEX.test(c.ink) && contrast(c.ink, s.bg) >= 3 ? c.ink : inkFor(s.bg));
  const accent = HEX.test(c.accent) ? c.accent : '#FF5A1F';
  const paper = HEX.test(c.paper) ? c.paper : '#FFFFFF';
  // a colour highlight that would vanish on this background becomes a marker block instead
  const hl = c.highlight === 'color' && contrast(accent, s.bg) < 2 ? 'marker' : c.highlight;
  const mark = hl === 'marker'
    ? { mode: 'marker' as const, color: contrast(accent, s.bg) >= 1.5 ? accent : ink, textColor: inkFor(contrast(accent, s.bg) >= 1.5 ? accent : ink) }
    : { mode: hl, color: accent };

  const footerH = c.footer === 'none' ? 0 : Math.round(70 * u);
  const ruleSpace = c.ornament === 'arrow' ? Math.round(60 * u) : 0;
  const contentBottom = H - pad - footerH - ruleSpace;
  const kids: El[] = [];
  const back: El[] = [];   // drawn behind everything else
  let footShadow = false;  // footer text over a cut-out person needs a soft shadow to read

  const words = keepTogether;
  const text = (t0: string, o: { family: string; weight: number; max: number; min: number; width: number; height: number; lh: number; ls?: number; maxLines?: number; caps?: boolean; plain?: boolean }) => {
    const t = words(o.caps ? t0.toUpperCase() : t0);
    const fit = fitText(fonts, t, { family: o.family, weight: o.weight, max: o.max, min: o.min, maxWidth: o.width, maxHeight: o.height, lineHeight: o.lh, letterSpacing: o.ls, maxLines: o.maxLines });
    const height = Math.ceil(fit.lines.length * fit.size * o.lh);
    const el = (x: number, y: number, color = ink) => h('div', {
      position: 'absolute', left: x, top: y, width: o.width, display: 'flex', flexDirection: 'column', alignItems: center ? 'center' : undefined,
      fontFamily: o.family, fontWeight: o.weight, fontSize: fit.size, lineHeight: o.lh, color, letterSpacing: o.ls ? `${o.ls}em` : undefined,
    }, fit.lines.map(l => richLine(l, fit.size * o.lh, ink, s.bg, o.plain ? { mode: 'none' } : mark, center)));
    return { el, height, size: fit.size, fits: fit.fits };
  };
  const display = (t: string, max: number, maxH: number, width = W - 2 * pad, maxLines?: number) =>
    text(t, { family: disp.family, weight: disp.weight, max: Math.round(max * u), min: Math.round(40 * u), width, height: maxH, lh: disp.lh, ls: disp.ls, maxLines, caps: upper });
  const body = (t: string, size: number, width: number, maxH: number, bold = false) =>
    text(t, { family: bodyT.family, weight: bold ? bodyT.bold : bodyT.weight, max: Math.round(size * u * (H / W > 1.6 ? 1.3 : 1)), min: Math.round(18 * u), width, height: maxH, lh: 1.32, plain: false });
  const pill = (label: string, x: number, y: number, size: number, bgc = accent) => {
    const t = label.replace(/\*/g, '');
    const fs = Math.round(size * u);
    return h('div', { position: 'absolute', left: center ? 0 : x, top: y, width: center ? W : undefined, display: 'flex', justifyContent: center ? 'center' : undefined },
      h('div', { display: 'flex', padding: `${Math.round(fs * 0.62)}px ${Math.round(fs * 0.95)}px`, borderRadius: 999, background: bgc, color: inkFor(bgc), fontFamily: bodyT.family, fontWeight: bodyT.bold, fontSize: fs }, t));
  };

  // ---- the media slot: a graphic drawn in code, or the picture in the concept's treatment ----
  const media = (x: number, y: number, w: number, hgt: number, align: 'center' | 'bottom' = 'bottom', o: { bleed?: boolean } = {}) => {
    if (w < 60 || hgt < 60) return;
    if (s.widget?.items?.length && !echo) {
      kids.push(...drawWidget(s.widget, { x, y, w, h: hgt }, { ink, accent, paper, bg: s.bg, u, display: { family: disp.family, weight: disp.weight, upper }, body: bodyT }));
      return;
    }
    const src = artSrc(s.art, deck);
    if (!src) return;
    const isCut = s.art?.kind === 'image' && s.art.cutout !== false && !s.art.frame;
    if (isCut) {
      // a waist-up photo is cut off at the waist: it must run off the bottom edge, never stop in mid-air
      const waistUp = PHOTO_LIKE.includes((s.art as { look?: ArtLook }).look ?? 'clay');
      if (waistUp && align === 'bottom') kids.push(artImage(src, x, y, w, H - y, 'bottom'));
      else kids.push(artImage(src, x, y, w, hgt, align));
      return;
    }
    const treat = c.picture === 'cutout' ? 'rounded' : c.picture;
    const bw = Math.round(14 * u);
    if (treat === 'bleed' || o.bleed) {
      kids.push(artImage(src, 0, y, W, (o.bleed ? H : contentBottom + ruleSpace) - y, 'center', { fit: 'cover' }));
      return;
    }
    if (treat === 'circle') {
      const d = Math.min(w, hgt);
      kids.push(artImage(src, x + (w - d) / 2, y + (align === 'bottom' ? hgt - d : (hgt - d) / 2), d, d, 'center', { fit: 'cover', radius: 9999, border: bw, borderColor: paper }));
      return;
    }
    // framed / polaroid / rounded: up to the full width, a pleasant shape, never a thin strip
    let fw = w, fh = Math.min(hgt, Math.round(fw * 1.1));
    if (fh < fw * 0.62) fw = Math.round(fh / 0.62);
    const fx = center || fw < w ? x + Math.round((w - fw) / 2) : x;
    const fy = y + (align === 'bottom' ? hgt - fh : Math.round((hgt - fh) / 2));
    if (treat === 'polaroid') {
      const side = Math.round(18 * u), foot = Math.round(70 * u);
      kids.push(h('div', { position: 'absolute', left: fx, top: fy, width: fw, height: fh, display: 'flex', flexDirection: 'column', background: paper, padding: `${side}px ${side}px ${foot}px`, transform: `rotate(${index % 2 ? 2 : -2}deg)`, boxShadow: `0 ${10 * u}px ${30 * u}px rgba(0,0,0,0.22)` },
        h('img', { width: fw - 2 * side, height: fh - side - foot, objectFit: 'cover' }, undefined, { src, width: fw - 2 * side, height: fh - side - foot })));
    } else {
      kids.push(artImage(src, fx, fy, fw, fh, 'center', { fit: 'cover', border: treat === 'framed' ? bw : 0, borderColor: paper, radius: treat === 'rounded' ? Math.round(28 * u) : 0 }));
    }
    if (c.ornament === 'tape') {
      const tw = Math.round(150 * u), th = Math.round(44 * u);
      for (const [tx, rot] of [[fx - tw * 0.3, -32], [fx + fw - tw * 0.7, 32]] as const) {
        kids.push(h('div', { position: 'absolute', left: tx, top: fy - th * 0.3, width: tw, height: th, background: 'rgba(255,255,255,0.55)', transform: `rotate(${rot}deg)` }));
      }
    }
  };

  // a slide with nothing to show under the text (no picture coming, no graphic) must not leave a hole:
  // its text gets bigger and the block sits in the middle of the free space
  // a stat badge that repeats the slide's big number adds nothing: it is dropped
  const echo = s.widget?.kind === 'stat' && s.layout === 'number' && !!s.figure && (s.widget.items[0]?.value ?? '').replace(/\s/g, '').includes(s.figure.replace(/\s/g, ''));
  const bare = (!s.widget?.items?.length || echo) && !artSrc(s.art, deck) && !(s.art?.kind === 'image' && s.art.status !== 'failed') && s.art?.kind !== 'upload';
  const nudge = (from: number, dy: number) => {
    for (const k of kids.slice(from)) { const st = (k as { props?: { style?: { top?: number } } }).props?.style; if (st && typeof st.top === 'number') st.top += dy; }
  };
  let y = pad + (fmt.id === 'story' ? Math.round(120 * u) : Math.round(20 * u));
  if (c.ornament === 'label') y += Math.round(64 * u);

  // the cover can be a "wall": the headline repeated edge to edge (protest-poster look)
  const wallCover = c.ornament === 'wall' && index === 0 && s.layout !== 'number' && s.layout !== 'list';

  if (layered === 'cutout' && photo?.cut && photo.box) {
    // ---- the person cut out on a flat colour, giant type behind ----
    // small words go on top; the type comes next; the person's head overlaps the type's last line and their
    // body runs off the bottom edge (feet are never shown: floors and their glow are what cut-outs get wrong)
    const size = imageSize(photo.cut) ?? { w: 1000, h: 1250 };
    const box = photo.box;
    const word = (s.layout === 'number' ? (s.figure ?? '') : s.headline) || s.headline || '';
    const small = [s.layout === 'number' ? s.figureWord : '', s.sub].filter(Boolean).join(' · ');
    let ty = y;
    if (small) { const sm = body(small, 30, Math.min(W - 2 * pad, Math.round(820 * u)), H * 0.1, true); kids.push(sm.el(pad, ty)); ty += sm.height + Math.round(20 * u); }
    if (s.cta) { kids.push(pill(s.cta, pad, ty, 30)); ty += Math.round(96 * u); }
    if (small || s.cta) ty += Math.round(8 * u);
    const giant = text(word, { family: disp.family, weight: disp.weight, max: Math.round(560 * u), min: Math.round(80 * u), width: W - Math.round(pad * 0.8), height: H * 0.34, lh: 0.84, ls: -0.02, maxLines: 3, caps: upper });
    const giantColor = s.layout === 'number' ? (contrast(accent, s.bg) >= 1.6 ? accent : ink) : ink;
    kids.push(giant.el(Math.round(pad * 0.4), ty, giantColor));
    // the head may only touch the foot of the last line: every letter of the word still reads
    const headAt = ty + giant.height * 0.93;
    // standing: shins and feet go; crouching or sitting (a wide shape): the feet take more of the height
    const vis = (box.w * size.w) / (box.h * size.h) > 0.55 ? 0.74 : 0.84;
    const sc = Math.min((H - headAt) / (vis * box.h * size.h), (W * 0.96) / (box.w * size.w));
    const pw = size.w * sc, ph = size.h * sc;
    const left = W / 2 - (box.x + box.w / 2) * pw;
    // a person too wide to reach the bottom at full height still sits on the bottom edge
    const top = Math.max(headAt - box.y * ph, H - (box.y + box.h * vis) * ph) ;
    kids.push(h('div', { position: 'absolute', left: Math.round(left), top: Math.round(top), width: Math.round(pw), height: Math.round(ph), display: 'flex' },
      h('img', { width: Math.round(pw), height: Math.round(ph) }, undefined, { src: photo.cut, width: Math.round(pw), height: Math.round(ph) })));
    footShadow = true;
  } else if (layered === 'behind' && photo?.cut && photo.box) {
    // ---- type behind the person ----
    const size = imageSize(photo.cut) ?? { w: 1000, h: 1250 };
    const box = photo.box;
    const word = (s.layout === 'number' ? (s.figure ?? '') : s.headline) || s.headline || '';
    const small = [s.layout === 'number' ? s.figureWord : '', s.sub].filter(Boolean).join(' · ');
    const sm = small ? body(small, 30, Math.min(W - 2 * pad, Math.round(820 * u)), H * 0.1, true) : null;
    const smallTop = contentBottom - (s.cta ? Math.round(100 * u) : 0) - (sm ? sm.height : 0);
    let place: { left: number; top: number; w: number; h: number };
    if (layered === 'behind') {
      back.push(artImage(fillSrc, 0, 0, W, H, 'center', { fit: 'cover' }));
      back.push(h('div', { position: 'absolute', left: 0, top: 0, width: W, height: H, background: 'rgba(8,8,10,0.28)' }));
      // same crop as the photo (cover, focus 30% from the top), so the cut-out lines up exactly
      const sc = Math.max(W / size.w, H / size.h);
      place = { left: (W - size.w * sc) / 2, top: (H - size.h * sc) * 0.3, w: size.w * sc, h: size.h * sc };
    } else {
      // the person, scaled to most of the slide's height, standing on its bottom edge (or floating, if the photo cut them off above the feet)
      const grounded = box.y + box.h > 0.97 && !sm && !s.cta; // a caption always gets clear space
      const bottom = grounded ? H : (sm || s.cta ? smallTop - Math.round(30 * u) : contentBottom);
      // leave the giant type ~30% of the slide above the person's head (they overlap its bottom edge only)
      const personHpx = Math.min(H * 0.7, bottom - (y + H * 0.3 - H * 0.07));
      const sc = personHpx / (box.h * size.h);
      place = { left: W / 2 - (box.x + box.w / 2) * size.w * sc, top: bottom - (box.y + box.h) * size.h * sc, w: size.w * sc, h: size.h * sc };
    }
    const personTop = place.top + box.y * place.h, personH = box.h * place.h;
    // giant word(s): edge to edge, centred on the person's head and shoulders
    // the person may only cover the bottom edge of the type (head and shoulders over the last line):
    // every word must still read, so the type lives in the room above and shrinks to fit it
    const minTop = y;
    const targetBottom = Math.min(H * 0.66, personTop + Math.min(personH * 0.05, H * 0.035));
    const room = Math.max(H * 0.2, Math.min(H * 0.46, targetBottom - minTop));
    const giant = text(word, { family: disp.family, weight: disp.weight, max: Math.round(560 * u), min: Math.round(80 * u), width: W - Math.round(pad * 0.8), height: room, lh: 0.84, ls: -0.02, maxLines: 3, caps: upper });
    const gTop = Math.round(Math.max(minTop, targetBottom - giant.height));
    const giantColor = s.layout === 'number' ? (contrast(accent, s.bg) >= 1.6 ? accent : ink) : ink;
    kids.push(giant.el(Math.round(pad * 0.4), gTop, giantColor));
    kids.push(h('div', { position: 'absolute', left: Math.round(place.left), top: Math.round(place.top), width: Math.round(place.w), height: Math.round(place.h), display: 'flex' },
      h('img', { width: Math.round(place.w), height: Math.round(place.h) }, undefined, { src: photo.cut, width: Math.round(place.w), height: Math.round(place.h) })));
    // the rest is small and quiet, at the bottom on a fade
    if (sm || s.cta) {
      // on a photo the line needs a dark floor; on a flat colour it reads as it is
      if (layered === 'behind') kids.push(h('div', { position: 'absolute', left: 0, top: Math.round(H * 0.7), width: W, height: H - Math.round(H * 0.7), backgroundImage: 'linear-gradient(to bottom, rgba(8,8,10,0), rgba(8,8,10,0.85))' }));
      let ty = smallTop;
      if (sm) { kids.push(sm.el(pad, ty)); ty += sm.height + Math.round(24 * u); }
      if (s.cta) kids.push(pill(s.cta, pad, ty, 30));
    } else if (c.footer !== 'none' && layered === 'behind') {
      kids.push(h('div', { position: 'absolute', left: 0, top: H - Math.round(H * 0.14), width: W, height: Math.round(H * 0.14), backgroundImage: 'linear-gradient(to bottom, rgba(8,8,10,0), rgba(8,8,10,0.7))' }));
    }
  } else if (fillSrc) {
    back.push(artImage(fillSrc, 0, 0, W, H, 'center', { fit: 'cover' }));
    const atTop = s.fill === 'top';
    if (atTop) back.push(h('div', { position: 'absolute', left: 0, top: 0, width: W, height: Math.round(H * 0.6), backgroundImage: 'linear-gradient(to top, rgba(11,11,13,0) 0%, rgba(11,11,13,0.72) 45%, rgba(11,11,13,0.94) 100%)' }));
    else back.push(h('div', { position: 'absolute', left: 0, top: Math.round(H * 0.38), width: W, height: H - Math.round(H * 0.38), backgroundImage: 'linear-gradient(to bottom, rgba(11,11,13,0) 0%, rgba(11,11,13,0.72) 45%, rgba(11,11,13,0.94) 100%)' }));
    // the footer still needs a dark floor to read on
    if (atTop && c.footer !== 'none') back.push(h('div', { position: 'absolute', left: 0, top: H - Math.round(H * 0.14), width: W, height: Math.round(H * 0.14), backgroundImage: 'linear-gradient(to bottom, rgba(11,11,13,0), rgba(11,11,13,0.7))' }));
    if (!atTop && c.ornament === 'label') back.push(h('div', { position: 'absolute', left: 0, top: 0, width: W, height: Math.round(H * 0.16), backgroundImage: 'linear-gradient(to bottom, rgba(11,11,13,0.55), rgba(11,11,13,0))' }));
    // text is stacked up from the bottom so the photo keeps the top of the slide
    const textW = W - 2 * pad;
    const head = display(s.headline || [s.figure, s.figureWord].filter(Boolean).join(' '), 132, H * 0.3, textW);
    const sub = s.sub ? body(s.sub, 32, Math.min(textW, Math.round(860 * u)), H * 0.12) : null;
    const ctaH = s.cta ? Math.round(100 * u) : 0;
    let ty = atTop ? y : contentBottom - ctaH - (sub ? sub.height + Math.round(22 * u) : 0) - head.height;
    kids.push(head.el(pad, ty)); ty += head.height + Math.round(22 * u);
    if (sub) { kids.push(sub.el(pad, ty)); ty += sub.height + Math.round(30 * u); }
    if (s.cta) kids.push(pill(s.cta, pad, ty, 32));
  } else if (wallCover) {
    const line = s.headline.replace(/\*/g, '').replace(/\n/g, ' ').toUpperCase();
    const one = text(line, { family: disp.family, weight: disp.weight, max: Math.round(150 * u), min: Math.round(50 * u), width: W - 2 * pad, height: H * 0.14, lh: 0.9, maxLines: 1, plain: true });
    const rows = Math.max(3, Math.floor((H * 0.42) / one.height));
    for (let r = 0; r < rows; r++) kids.push(one.el(pad, y + r * one.height));
    y += rows * one.height + Math.round(24 * u);
    if (s.sub) { const sub = body(s.sub, 32, W - 2 * pad, H * 0.1, true); kids.push(sub.el(pad, contentBottom - sub.height)); media(0, y, W, contentBottom - sub.height - y - Math.round(20 * u), 'bottom'); }
    else media(0, y, W, contentBottom - y, 'bottom');
  } else if (s.layout === 'hook' || s.layout === 'poster' || s.layout === 'statement' || s.layout === 'split' || s.layout === 'profile') {
    const textW = landscape ? Math.round(W * 0.5) : W - 2 * pad;
    const solo = bare && s.layout !== 'poster';
    const first = kids.length;
    const head = display(s.headline, solo ? 150 : landscape ? 100 : (s.layout === 'hook' ? 116 : 96), H * (solo ? 0.5 : landscape ? 0.5 : 0.3), textW);
    kids.push(head.el(pad, y));
    y += head.height + Math.round(26 * u);
    if (s.sub) {
      const sub = body(s.sub, 32, center ? textW : Math.min(textW, Math.round(820 * u)), H * 0.14);
      kids.push(sub.el(pad, y));
      y += sub.height;
    }
    if (solo) { const dy = Math.max(0, Math.round((contentBottom - y) / 2)); nudge(first, dy); y += dy; }
    let by = contentBottom;
    if (s.layout === 'poster') {
      if (s.cta) { by -= Math.round(84 * u); kids.push(pill(s.cta, pad, by, 34)); by -= Math.round(26 * u); }
      if (s.details?.length) {
        const det = body(s.details.join('\n'), 32, W - 2 * pad, H * 0.16, true);
        by -= det.height;
        kids.push(det.el(pad, by));
        by -= Math.round(26 * u);
      }
    }
    if (landscape) media(Math.round(W * 0.55), pad, W - Math.round(W * 0.55) - pad, contentBottom - pad, 'center');
    else if (s.layout === 'split') media(0, y + Math.round(40 * u), W, by - y, 'center', { bleed: c.picture !== 'cutout' });
    else media(pad, y + Math.round(30 * u), W - 2 * pad, by - y - Math.round(30 * u), 'bottom');
  } else if (s.layout === 'number') {
    const first = kids.length;
    const fig = text(s.figure ?? '', { family: disp.family, weight: disp.weight, max: Math.round((bare ? 480 : 380) * u), min: Math.round(120 * u), width: W - 2 * pad, height: H * (bare ? 0.36 : 0.28), lh: 0.86, ls: -0.03, maxLines: 1, caps: upper, plain: true });
    kids.push(fig.el(pad - Math.round(6 * u), y, hl === 'none' ? ink : (contrast(accent, s.bg) >= 1.6 ? accent : ink)));
    y += fig.height;
    if (s.figureWord) {
      const word = display(s.figureWord, 110, H * 0.18, W - 2 * pad, 2);
      kids.push(word.el(pad, y));
      y += word.height;
    }
    let by = contentBottom;
    if (bare) {
      // nothing below: the sub follows the number and the whole block sits in the middle
      if (s.sub) { y += Math.round(30 * u); const sub = body(s.sub, 38, W - 2 * pad, H * 0.2); kids.push(sub.el(pad, y)); y += sub.height; }
      nudge(first, Math.max(0, Math.round((contentBottom - y) / 2)));
    } else if (s.sub) {
      const sub = body(s.sub, 32, W - 2 * pad, H * 0.14);
      by -= sub.height;
      kids.push(sub.el(pad, by));
      by -= Math.round(30 * u);
    }
    if (bare) { /* nothing to place */ } else if (landscape) media(Math.round(W * 0.55), pad, W - Math.round(W * 0.55) - pad, by - pad, 'center');
    else media(pad, y + Math.round(30 * u), W - 2 * pad, by - y - Math.round(30 * u), 'center');
  } else if (s.layout === 'list') {
    const first = kids.length;
    const head = display(s.headline, bare ? 120 : 96, H * (bare ? 0.25 : 0.2));
    kids.push(head.el(pad, y));
    y += head.height + Math.round(40 * u);
    if (s.widget?.items?.length) {
      // the list is a graphic (checklist, steps, receipt...): it gets the room
      let by = contentBottom;
      if (s.sub) { const sub = body(s.sub, 30, W - 2 * pad, H * 0.12, true); by -= sub.height; kids.push(sub.el(pad, by)); by -= Math.round(26 * u); }
      media(pad, y, W - 2 * pad, by - y, 'center');
    } else {
      const cardW = landscape ? Math.round(W * 0.5) : W - 2 * pad;
      const ip = Math.round(36 * u);
      const pInk = inkFor(paper);
      // the line under the card is measured first and its room kept, so it never runs into the footer
      const subM = s.sub ? body(s.sub, bare ? 40 : 34, W - 2 * pad, H * 0.12, true) : null;
      const R = s.result ? display(s.result, bare ? 72 : 46, H * 0.12, cardW - 2 * ip) : null;
      const rule = Math.round(5 * u);
      const lRoom = Math.min(H * (bare ? 0.42 : 0.3), contentBottom - y - (subM ? subM.height + Math.round(66 * u) : 0) - 2 * ip - (R ? Math.round(40 * u) + rule + R.height : 0));
      const L = text((s.lines ?? []).join('\n'), { family: bodyT.family, weight: bodyT.bold, max: Math.round((bare ? 64 : 40) * u), min: Math.round(18 * u), width: cardW - 2 * ip, height: Math.max(H * 0.1, lRoom), lh: 1.35, plain: true });
      const cardH = ip * 2 + L.height + (R ? Math.round(40 * u) + rule + R.height : 0);
      const card: El[] = [L.el(ip, ip, pInk)];
      if (R) {
        card.push(h('div', { position: 'absolute', left: ip, top: ip + L.height + Math.round(26 * u), width: cardW - 2 * ip, height: rule, background: accent }));
        card.push(R.el(ip, ip + L.height + Math.round(40 * u) + rule, pInk));
      }
      kids.push(h('div', { position: 'absolute', left: pad, top: y, width: cardW, height: cardH, background: paper, borderRadius: Math.round(18 * u), display: 'flex' }, card));
      y += cardH + Math.round(40 * u);
      if (subM) { kids.push(subM.el(pad, y)); y += subM.height + Math.round(26 * u); }
      if (bare) nudge(first, Math.max(0, Math.round((contentBottom - y) / 2)));
      if (landscape) media(pad + cardW + Math.round(20 * u), pad, W - cardW - 2 * pad - Math.round(20 * u), contentBottom - pad, 'center');
      else media(pad, y, W - 2 * pad, contentBottom - y, 'bottom');
    }
  } else if (s.layout === 'closer') {
    const hasMedia = !!artSrc(s.art, deck) || !!s.widget?.items?.length;
    const mediaH = hasMedia ? Math.round(H * (landscape ? 0 : 0.4)) : 0;
    const textW = landscape && hasMedia ? Math.round(W * 0.56) : W - 2 * pad;
    let top = y;
    const first = kids.length;
    const room = contentBottom - mediaH - top;
    const head = display(s.headline, hasMedia ? (landscape ? 120 : 130) : 190, hasMedia ? room * 0.6 : H * 0.42, textW);
    kids.push(head.el(pad, top));
    top += head.height + Math.round(28 * u);
    if (s.sub) { const sub = body(s.sub, 34, textW, H * 0.14); kids.push(sub.el(pad, top)); top += sub.height + Math.round(30 * u); }
    if (s.cta) { kids.push(pill(s.cta, pad, top, 32)); top += Math.round(100 * u); }
    if (!hasMedia) { const dy = Math.max(0, Math.round((contentBottom - top) / 2)); nudge(first, dy); top += dy; }
    if (landscape && hasMedia) media(pad + textW + Math.round(20 * u), pad, W - textW - 2 * pad - Math.round(20 * u), contentBottom - pad, 'center');
    else { const my = Math.min(top, contentBottom - mediaH); media(pad, my, W - 2 * pad, contentBottom - my, 'bottom'); }
  }

  // ---- ornaments ----
  if (c.ornament === 'grid') {
    const step = Math.round(90 * u);
    for (let gx = step; gx < W; gx += step) back.push(h('div', { position: 'absolute', left: gx, top: 0, width: 1, height: H, background: ink, opacity: 0.07 }));
    for (let gy = step; gy < H; gy += step) back.push(h('div', { position: 'absolute', left: 0, top: gy, width: W, height: 1, background: ink, opacity: 0.07 }));
  }
  if (c.ornament === 'label') {
    const fs = Math.round(22 * u);
    kids.push(h('div', { position: 'absolute', left: center ? 0 : pad, top: pad, width: center ? W : undefined, display: 'flex', justifyContent: center ? 'center' : undefined },
      h('div', { display: 'flex', padding: `${Math.round(fs * 0.45)}px ${Math.round(fs * 0.8)}px`, border: `${Math.max(2, Math.round(3 * u))}px solid ${ink}`, borderRadius: 999, fontFamily: bodyT.family, fontWeight: bodyT.bold, fontSize: fs, color: ink, letterSpacing: '0.1em', textTransform: 'uppercase' }, deck.brand.name || deck.title)));
  }
  if (c.ornament === 'arrow' && total > 1) {
    const ry = H - pad - footerH - Math.round(26 * u), t = Math.max(2, Math.round(3 * u));
    kids.push(h('div', { position: 'absolute', left: pad, top: ry, width: W - 2 * pad - Math.round(14 * u), height: t, background: ink }));
    kids.push(h('div', { position: 'absolute', left: W - pad - Math.round(24 * u), top: ry - Math.round(10 * u), width: Math.round(22 * u), height: Math.round(22 * u), borderTop: `${t}px solid ${ink}`, borderRight: `${t}px solid ${ink}`, transform: 'rotate(45deg)' }));
  }

  // ---- footer ----
  if (c.footer !== 'none') {
    const fs = Math.round(24 * u);
    const fy = H - pad - fs;
    const foot = (x: number, txt: string, align: 'flex-start' | 'center' | 'flex-end', width: number, bold = true) =>
      h('div', { position: 'absolute', left: x, top: fy, width, display: 'flex', justifyContent: align, fontFamily: bodyT.family, fontWeight: bold ? bodyT.bold : bodyT.weight, fontSize: fs, color: ink, textShadow: footShadow ? `0 1px ${Math.round(6 * u)}px ${s.bg}` : undefined }, txt);
    const third = Math.round((W - 2 * pad) / 3);
    const left = c.footer === 'brand' ? deck.brand.name : deck.brand.handle;
    if (left) kids.push(foot(pad, left, 'flex-start', third));
    const mid = c.footer === 'brand' ? deck.brand.site ?? deck.brand.handle : deck.brand.site;
    if (mid && total > 1) kids.push(foot(pad + third, mid, 'center', third, false));
    if (total > 1) kids.push(foot(W - pad - third, index === 0 ? 'Swipe →' : `${index + 1}/${total}`, 'flex-end', third));
  }

  return h('div', { width: W, height: H, display: 'flex', position: 'relative', background: s.bg, overflow: 'hidden' }, [...back, ...kids]);
}
