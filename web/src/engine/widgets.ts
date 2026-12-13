// Graphics drawn in code: receipts, phone screens, checklists, calendars, stats, bars, chat bubbles,
// colour swatches, price cards, numbered steps, before/after. Sharp at any size, no picture needed.
// Each fills the box it is given; text wraps inside it (satori lays it out).
import { h, type El, inkFor } from './draw';
import type { Widget } from './spec';

export interface WidgetTheme {
  ink: string; accent: string; paper: string; bg: string; u: number;
  display: { family: string; weight: number; upper?: boolean };
  body: { family: string; weight: number; bold: number };
}

type Box = { x: number; y: number; w: number; h: number };

const abs = (b: Box, style: Record<string, unknown>, kids?: El[] | El | string) =>
  h('div', { position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, display: 'flex', boxSizing: 'border-box', overflow: 'hidden', ...style }, kids);

/** A tick drawn with two borders (no font needs a ✓ glyph). */
function tick(size: number, color: string) {
  return h('div', { width: size * 0.32, height: size * 0.58, borderRight: `${Math.max(2, size * 0.12)}px solid ${color}`, borderBottom: `${Math.max(2, size * 0.12)}px solid ${color}`, transform: 'rotate(45deg)', marginTop: -size * 0.1 });
}

export function drawWidget(wd: Widget, b: Box, t: WidgetTheme): El[] {
  const items = wd.items.slice(0, 12);
  const n = Math.max(1, items.length);
  const paperInk = inkFor(t.paper);
  const accentInk = inkFor(t.accent);
  const B = (size: number, bold = false, color = paperInk): Record<string, unknown> => ({ fontFamily: t.body.family, fontWeight: bold ? t.body.bold : t.body.weight, fontSize: Math.round(size), color, lineHeight: 1.25 });
  const D = (size: number, color = paperInk): Record<string, unknown> => ({ fontFamily: t.display.family, fontWeight: t.display.weight, fontSize: Math.round(size), color, lineHeight: 1.0, textTransform: t.display.upper ? 'uppercase' : undefined });
  const fs = Math.max(18 * t.u, Math.min(44 * t.u, b.h / (n * 2.4 + 3), b.w / 16));
  const pad = Math.round(fs * 1.1);
  const title = (color = paperInk, size = fs * 1.25) => (wd.title ? h('div', { ...D(size, color), marginBottom: Math.round(fs * 0.7) }, wd.title) : null);
  const keep = (x: (El | null)[]) => x.filter(Boolean) as El[];

  switch (wd.kind) {
    case 'receipt': {
      // a till receipt: mono-style rows with dotted leaders, the last row is the total
      const rows = items.map((it, i) => h('div', { display: 'flex', alignItems: 'flex-end', marginTop: i === n - 1 ? fs * 0.6 : fs * 0.25, paddingTop: i === n - 1 ? fs * 0.5 : 0, borderTop: i === n - 1 ? `${Math.max(2, 3 * t.u)}px dashed ${paperInk}` : undefined },
        [h('div', { ...B(fs, i === n - 1), display: 'flex' }, it.label), h('div', { flexGrow: 1, borderBottom: i === n - 1 ? undefined : `${Math.max(1, 2 * t.u)}px dotted ${paperInk}`, margin: `0 ${fs * 0.3}px ${fs * 0.3}px` }), h('div', { ...B(fs, true), display: 'flex' }, it.value ?? '')]));
      const w = Math.min(b.w, Math.round(b.h * 0.85), Math.round(760 * t.u));
      return [abs({ x: b.x + (b.w - w) / 2, y: b.y, w, h: b.h }, { flexDirection: 'column', justifyContent: 'center' },
        h('div', { display: 'flex', flexDirection: 'column', background: t.paper, padding: pad, transform: 'rotate(-2deg)', boxShadow: `0 ${8 * t.u}px ${30 * t.u}px rgba(0,0,0,0.18)` },
          keep([wd.title ? h('div', { ...B(fs * 1.05, true), justifyContent: 'center', display: 'flex', marginBottom: fs * 0.6, letterSpacing: '0.12em', textTransform: 'uppercase' }, wd.title) : null, ...rows])))];
    }
    case 'phone': {
      // a phone screen: title bar, then each item as a row (value shown as a button-like pill on the right)
      const ph = b.h, pw = Math.round(Math.min(b.w * 0.56, ph * 0.62)); // wide enough that rows read on one or two lines
      const frame = Math.round(pw * 0.045);
      const sfs = Math.max(14 * t.u, Math.min(pw / 15, (ph - frame * 2) / (n * 2.6 + 4)));
      const rows = items.map(it => h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#F2F2F2', borderRadius: sfs * 0.6, padding: `${sfs * 0.7}px ${sfs * 0.8}px`, marginTop: sfs * 0.55 },
        [h('div', { ...B(sfs, false, '#141414'), display: 'flex', flexShrink: 1 }, it.label), it.value ? h('div', { ...B(sfs * 0.85, true, accentInk), background: t.accent, borderRadius: 999, padding: `${sfs * 0.25}px ${sfs * 0.7}px`, display: 'flex', flexShrink: 0, marginLeft: sfs * 0.4 }, it.value) : h('div', {})]));
      return [abs({ x: b.x + (b.w - pw) / 2, y: b.y, w: pw, h: ph }, { background: '#141414', borderRadius: pw * 0.13, padding: frame },
        h('div', { display: 'flex', flexDirection: 'column', width: pw - 2 * frame, height: ph - 2 * frame, flexShrink: 0, boxSizing: 'border-box', background: '#FFFFFF', borderRadius: pw * 0.1, padding: sfs * 1.1, overflow: 'hidden' },
          keep([h('div', { width: pw * 0.28, height: sfs * 0.5, borderRadius: 999, background: '#141414', alignSelf: 'center', marginBottom: sfs * 0.9 }),
            wd.title ? h('div', { ...B(sfs * 1.35, true, '#141414'), display: 'flex' }, wd.title) : null, ...rows])))];
    }
    case 'checklist': {
      const box = fs * 1.15;
      const rows = items.map(it => {
        const done = !/^(no|x|false|0)$/i.test((it.value ?? 'yes').trim());
        return h('div', { display: 'flex', alignItems: 'center', marginTop: fs * 0.5, background: t.paper, padding: `${fs * 0.55}px ${fs * 0.7}px`, borderRadius: fs * 0.3 },
          [h('div', { width: box, height: box, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: box * 0.2, background: done ? t.accent : 'transparent', border: done ? undefined : `${Math.max(2, 3 * t.u)}px solid ${paperInk}`, marginRight: fs * 0.7 }, done ? tick(box * 0.9, accentInk) : []),
            h('div', { ...B(fs, true), display: 'flex', textDecoration: done ? undefined : 'line-through' }, it.label)]);
      });
      return [abs(b, { flexDirection: 'column', justifyContent: 'center' }, keep([title(t.ink), ...rows]))];
    }
    case 'calendar': {
      // day cells; a value starting with * is the highlighted day
      const cols = n > 4 ? Math.min(4, Math.ceil(n / 2)) : n;
      const rowsN = Math.ceil(n / cols);
      const gap = Math.round(14 * t.u);
      const th = wd.title ? fs * 1.9 : 0;
      const cw = (b.w - gap * (cols - 1)) / cols, ch = Math.min(cw * 0.95, (b.h - th - gap * (rowsN - 1)) / rowsN);
      const cells = items.map((it, i) => {
        const hot = (it.value ?? '').startsWith('*');
        const fg = hot ? accentInk : paperInk;
        return h('div', { position: 'absolute', left: (i % cols) * (cw + gap), top: th + Math.floor(i / cols) * (ch + gap), width: cw, height: ch, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: hot ? t.accent : t.paper, borderRadius: cw * 0.08 },
          [h('div', { ...B(ch * 0.15, true, fg), display: 'flex', textTransform: 'uppercase', letterSpacing: '0.08em' }, it.label), h('div', { ...D(ch * 0.4, fg), display: 'flex' }, (it.value ?? '').replace(/^\*/, ''))]);
      });
      return [abs(b, { flexDirection: 'column' }, keep([wd.title ? h('div', { ...D(fs * 1.2, t.ink), display: 'flex' }, wd.title) : null, ...cells]))];
    }
    case 'stat': {
      // one big number in a round badge, a label under it (a second item becomes a small note)
      const d = Math.min(b.w, b.h) * 0.92;
      const main = items[0] ?? { label: '' };
      return [abs({ x: b.x + (b.w - d) / 2, y: b.y + (b.h - d) / 2, w: d, h: d }, { borderRadius: 999, background: t.accent, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: d * 0.12 },
        keep([h('div', { ...D(d * 0.26, accentInk), display: 'flex' }, main.value ?? ''), h('div', { ...B(d * 0.075, true, accentInk), display: 'flex', textAlign: 'center', marginTop: d * 0.03 }, main.label),
          items[1] ? h('div', { ...B(d * 0.055, false, accentInk), display: 'flex', textAlign: 'center', marginTop: d * 0.03 }, `${items[1].label} ${items[1].value ?? ''}`.trim()) : null]))];
    }
    case 'bars': {
      const vals = items.map(it => parseFloat(String(it.value ?? '').replace(/[^0-9.]/g, '')) || 0);
      const max = Math.max(1, ...vals);
      const gap = Math.round(18 * t.u);
      const th = wd.title ? fs * 1.9 : 0;
      const lab = fs * 2.6;
      const bw = (b.w - gap * (n - 1)) / n;
      const ch = b.h - th - lab;
      const bars = items.map((it, i) => {
        const bh = Math.max(fs, (vals[i] / max) * (ch - fs * 1.6));
        const last = i === n - 1;
        return h('div', { position: 'absolute', left: i * (bw + gap), top: th, width: bw, height: ch + lab, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' },
          [h('div', { ...B(fs * 0.95, true, t.ink), display: 'flex', marginBottom: fs * 0.3 }, it.value ?? ''), h('div', { width: bw, height: bh, background: last ? t.accent : t.paper, borderRadius: `${bw * 0.08}px ${bw * 0.08}px 0 0` }), h('div', { ...B(fs * 0.8, false, t.ink), display: 'flex', height: lab, alignItems: 'center', textAlign: 'center' }, it.label)]);
      });
      return [abs(b, { flexDirection: 'column' }, keep([wd.title ? h('div', { ...D(fs * 1.2, t.ink), display: 'flex' }, wd.title) : null, ...bars]))];
    }
    case 'bubble': {
      // a chat: items alternate left (paper) and right (accent); value is who speaks (shown small)
      const rows = items.map((it, i) => {
        const right = i % 2 === 1;
        const fg = right ? accentInk : paperInk;
        return h('div', { display: 'flex', flexDirection: 'column', alignItems: right ? 'flex-end' : 'flex-start', marginTop: fs * 0.5 },
          keep([it.value ? h('div', { ...B(fs * 0.7, true, t.ink), display: 'flex', marginBottom: fs * 0.15, opacity: 0.8 }, it.value) : null,
            h('div', { ...B(fs * 1.1, true, fg), display: 'flex', maxWidth: b.w * 0.82, background: right ? t.accent : t.paper, padding: `${fs * 0.6}px ${fs * 0.9}px`, borderRadius: fs * 0.9, borderBottomLeftRadius: right ? fs * 0.9 : fs * 0.15, borderBottomRightRadius: right ? fs * 0.15 : fs * 0.9 }, it.label)]));
      });
      return [abs(b, { flexDirection: 'column', justifyContent: 'center' }, keep([title(t.ink), ...rows]))];
    }
    case 'swatches': {
      // colour or fabric tiles: value is a hex colour, label under it
      const cols = Math.min(n, 4);
      const rowsN = Math.ceil(n / cols);
      const gap = Math.round(16 * t.u);
      const th = wd.title ? fs * 1.9 : 0;
      const tw = (b.w - gap * (cols - 1)) / cols;
      const tile = Math.min(tw, (b.h - th) / rowsN - fs * 2);
      const tiles = items.map((it, i) => {
        const col = /^#[0-9a-f]{3,8}$/i.test(it.value ?? '') ? it.value! : t.accent;
        return h('div', { position: 'absolute', left: (i % cols) * (tw + gap), top: th + Math.floor(i / cols) * (tile + fs * 2 + gap * 0.5), width: tw, display: 'flex', flexDirection: 'column', alignItems: 'center' },
          [h('div', { width: tile, height: tile, background: col, borderRadius: tile * 0.06, border: `${Math.max(2, 4 * t.u)}px solid ${t.paper}` }), h('div', { ...B(fs * 0.85, true, t.ink), display: 'flex', marginTop: fs * 0.4 }, it.label)]);
      });
      return [abs(b, { flexDirection: 'column' }, keep([wd.title ? h('div', { ...D(fs * 1.2, t.ink), display: 'flex' }, wd.title) : null, ...tiles]))];
    }
    case 'prices': {
      // menu / price cards: label left, price right, on paper cards in a column (two columns when many)
      const two = n > 4;
      const gap = Math.round(14 * t.u);
      const cw = two ? (b.w - gap) / 2 : b.w;
      const per = two ? Math.ceil(n / 2) : n;
      const th = wd.title ? fs * 1.9 : 0;
      const ch = Math.min(fs * 3.4, (b.h - th - gap * (per - 1)) / per);
      const cards = items.map((it, i) => {
        const col = two ? Math.floor(i / per) : 0, row = two ? i % per : i;
        return h('div', { position: 'absolute', left: col * (cw + gap), top: th + row * (ch + gap), width: cw, height: ch, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: t.paper, borderRadius: ch * 0.18, padding: `0 ${fs * 0.9}px` },
          [h('div', { ...B(fs, true), display: 'flex', flexShrink: 1 }, it.label), h('div', { ...D(fs * 1.15, t.accent === t.paper ? paperInk : t.accent), display: 'flex', marginLeft: fs * 0.5 }, it.value ?? '')]);
      });
      return [abs(b, { flexDirection: 'column' }, keep([wd.title ? h('div', { ...D(fs * 1.2, t.ink), display: 'flex' }, wd.title) : null, ...cards]))];
    }
    case 'steps': {
      // numbered blocks: big number in the accent, label bold, value as the line under it
      const rows = items.map((it, i) => h('div', { display: 'flex', alignItems: 'center', marginTop: fs * 0.55, background: t.paper, borderRadius: fs * 0.35, padding: `${fs * 0.55}px ${fs * 0.8}px` },
        [h('div', { ...D(fs * 1.7, t.accent === t.paper ? paperInk : t.accent), display: 'flex', width: fs * 2.4, flexShrink: 0 }, String(i + 1).padStart(2, '0')),
          h('div', { display: 'flex', flexDirection: 'column', flexShrink: 1 }, keep([h('div', { ...B(fs, true), display: 'flex' }, it.label), it.value ? h('div', { ...B(fs * 0.8), display: 'flex', marginTop: fs * 0.15 }, it.value) : null]))]));
      return [abs(b, { flexDirection: 'column', justifyContent: 'center' }, keep([title(t.ink), ...rows]))];
    }
    case 'compare': {
      // two columns: the title "Before | After" names them; each item is left (label) vs right (value)
      const [lt, rt] = (wd.title ?? 'Before | After').split('|').map(x => x.trim());
      const gap = Math.round(18 * t.u);
      const cw = (b.w - gap) / 2;
      const col = (head: string, vals: string[], good: boolean) => h('div', { display: 'flex', flexDirection: 'column', width: cw, background: good ? t.accent : t.paper, borderRadius: fs * 0.4, padding: pad },
        [h('div', { ...D(fs * 1.2, good ? accentInk : paperInk), display: 'flex', marginBottom: fs * 0.6 }, head || ''),
          ...vals.map(v => h('div', { ...B(fs * 0.95, true, good ? accentInk : paperInk), display: 'flex', marginTop: fs * 0.4, textDecoration: good ? undefined : 'line-through', opacity: good ? 1 : 0.75 }, v))]);
      return [abs(b, { justifyContent: 'space-between', alignItems: 'center' }, [col(lt, items.map(i => i.label), false), col(rt ?? '', items.map(i => i.value ?? ''), true)])];
    }
  }
  return [];
}
