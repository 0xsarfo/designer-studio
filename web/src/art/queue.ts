import { puterDraw, puterReady, puterEmpty } from './puter';
// Draws every picture a deck is waiting for: recurring characters first (one reference picture each, so they
// look the same on every slide), then the slides, a few at a time. Calls onChange after each step.
import { PHOTO_LIKE, type Deck, type Slide } from '../engine/spec';
import { cutout, shrink } from './cutout';

type ImageArt = Extract<NonNullable<Slide['art']>, { kind: 'image' }>;
export type Quality = 'fast' | 'best';
/** Bump when the cutout method improves: pictures with a kept raw copy are cut again on load. */
export const CUT_VERSION = 5;

export async function recut(deck: Deck, onChange: (i: number) => void) {
  for (const [i, s] of deck.slides.entries()) {
    const a = s.art;
    if (a?.kind !== 'image' || !a.raw || a.cutv === CUT_VERSION) continue;
    a.src = await cutout(a.raw, { photo: PHOTO_LIKE.includes(a.look ?? 'clay') });
    if (a.src === a.raw) a.cutout = false; // could not be cut out cleanly: shown as a whole picture
    a.cutv = CUT_VERSION;
    onChange(i);
  }
}

// Once the free daily allowance is gone, skip the main service until it comes back (midnight GMT).
const OUT_KEY = 'studio-cf-out-until';
const mainOut = () => Date.now() < +(localStorage.getItem(OUT_KEY) ?? 0);
function markMainOut() {
  const d = new Date();
  localStorage.setItem(OUT_KEY, String(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)));
}

async function request(body: Record<string, unknown>): Promise<string> {
  const size = { width: Number(body.width ?? 1280), height: Number(body.height ?? 1280) };
  const seed = typeof body.seed === 'number' ? body.seed : undefined;
  const ref = typeof body.ref === 'string' ? body.ref : undefined;
  const r = await fetch('/api/art', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, dry: mainOut() }) });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.src) return j.src;
  if (j.out) markMainOut();
  // main service said no: draw the same prompt with the backup
  if (j.prompt) return puterDraw(j.prompt, { ...size, seed, ref });
  throw new Error(j.error || `Picture failed (${r.status})`);
}

/**
 * Draws a picture and has it looked at before it can reach a slide: six fingers, fused hands, extra limbs,
 * melted faces and stray letters are drawn again with another seed. A picture that keeps failing is not used.
 */
async function drawChecked(body: Record<string, unknown>, what: string): Promise<string> {
  let last = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const seed = attempt === 0 && typeof body.seed === 'number' ? body.seed : Math.floor(Math.random() * 2 ** 31);
    // from the third try on, make the shot easier to get right instead of rolling the same dice
    const prompt = attempt >= 2 && typeof body.prompt === 'string'
      ? `${body.prompt} Keep the pose simple and clear: hands large, relaxed and easy to read, any object held with a plain full grip, no fiddly finger work, no papers, money or signs with print.`
      : body.prompt;
    const src = await request({ ...body, prompt, seed });
    let verdict: { ok?: boolean; problem?: string } = {};
    try {
      const r = await fetch('/api/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: await shrink(src, 768), what }) });
      verdict = r.ok ? await r.json() : { ok: true }; // checker down: do not block every picture
    } catch { verdict = { ok: true }; }
    if (verdict.ok) return src;
    last = verdict.problem || 'a drawing fault';
    console.warn('[picture] redrawing:', last);
  }
  throw new Error(`The picture kept coming out wrong (${last}). Press redraw to try again.`);
}

/** Picture size for where it will sit: square cutouts, wide frames, a banner for split slides. */
function sizeFor(s: Slide, a: ImageArt) {
  if (a.cutout !== false && !a.frame) return { width: 1280, height: 1280 };
  if (s.layout === 'split') return { width: 1280, height: 1024 };
  return { width: 1280, height: 1008 };
}

export function pending(deck: Deck) {
  return deck.slides.filter(s => s.art?.kind === 'image' && !s.art.src && s.art.status !== 'failed').length;
}

/** Errors from the backup service arrive as plain objects ({ error: { message, code } }); turn any of them into words. */
function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object') {
    const o = e as { message?: string; code?: string; error?: { message?: string; code?: string } | string };
    const inner = typeof o.error === 'string' ? o.error : o.error?.message ?? o.error?.code;
    return inner ?? o.message ?? o.code ?? JSON.stringify(e).slice(0, 200);
  }
  return String(e);
}

/** The last picture error, in words for the status line. */
export let lastError = '';
export function errorText() {
  if (outOfPictures() || /Free pictures are used up/.test(lastError)) return 'Free pictures are used up for now. The main service refills at midnight GMT; the backup refills on the 1st of the month. Your slides still work without them.';
  if (needsBackup()) return 'The free daily allowance is used up. Connect the free backup to keep drawing.';
  if (/daily free allocation|neurons/i.test(lastError)) return 'The free daily picture allowance is used up. Pictures work again after midnight GMT.';
  return lastError ? 'A picture failed: ' + lastError.slice(0, 120) : '';
}

export { connectPuter, NeedsPuter } from './puter';
export const needsBackup = () => !puterEmpty() && (/Connect the free backup/.test(lastError) || (mainOut() && !puterReady()));
/** Both free services are spent: no point offering a redraw until one refills. */
export const outOfPictures = () => mainOut() && puterEmpty();

export async function drawPictures(deck: Deck, onChange: (slide: number | null) => void, quality: Quality = 'fast', only?: number[]) {
  const wanted = deck.slides
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => s.art?.kind === 'image' && (only ? only.includes(i) : !s.art.src && s.art.status !== 'drawing'));
  if (!wanted.length) return;
  lastError = '';

  // 1. reference pictures for the recurring characters these slides use
  const castIds = new Set(wanted.map(({ s }) => (s.art as ImageArt).cast).filter(Boolean) as string[]);
  await Promise.all([...castIds].map(async id => {
    const c = deck.cast?.find(m => m.id === id);
    if (!c || c.ref) return;
    // the reference is drawn in the look the slides use: a clay character or a real-looking person
    const look = (wanted.find(({ s }) => (s.art as ImageArt).cast === id)!.s.art as ImageArt).look ?? 'clay';
    try {
      const src = await drawChecked({ look, prompt: !PHOTO_LIKE.includes(look) ? 'Standing in a relaxed, friendly pose, front three-quarter view, the whole character visible.' : 'Relaxed, friendly expression, facing the camera.', castLook: c.look, cutout: true, quality, style: deck.photoStyle }, c.look);
      c.ref = await shrink(src);
    } catch { /* the slides still draw, just without the reference */ }
  }));

  // 2. the slides, three at a time
  const queue = [...wanted];
  for (const { s } of queue) { (s.art as ImageArt).status = 'waiting'; }
  onChange(null);
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { s, i } = job;
      const a = s.art as ImageArt;
      const c = a.cast ? deck.cast?.find(m => m.id === a.cast) : undefined;
      a.status = 'drawing';
      onChange(i);
      try {
        const cutoutWanted = a.cutout !== false && !a.frame;
        const raw = await drawChecked({
          look: a.look ?? 'clay', prompt: a.prompt ?? '', castLook: c?.look, ref: c?.ref, cutout: cutoutWanted, quality,
          seed: a.seed, style: deck.photoStyle, mood: deck.mood, ...sizeFor(s, a),
        }, [c?.look, a.prompt].filter(Boolean).join('. '));
        a.raw = cutoutWanted ? raw : undefined;
        a.src = cutoutWanted ? await cutout(raw, { photo: PHOTO_LIKE.includes(a.look ?? 'clay') }) : raw;
        if (cutoutWanted && a.src === raw) {
          // could not be cut out cleanly (a white-backdrop picture would look broken): draw it again as a full scene
          a.cutout = false; a.raw = undefined;
          a.src = await drawChecked({
            look: a.look ?? 'clay', prompt: a.prompt ?? '', castLook: c?.look, ref: c?.ref, cutout: false, quality,
            seed: a.seed, style: deck.photoStyle, mood: deck.mood, ...sizeFor(s, a),
          }, [c?.look, a.prompt].filter(Boolean).join('. '));
        }
        a.cutv = CUT_VERSION;
        a.status = 'done';
      } catch (e) {
        a.status = 'failed'; // the previous picture (if any) stays on the slide
        lastError = errText(e);
        console.warn('[picture]', i + 1, lastError);
      }
      onChange(i);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
