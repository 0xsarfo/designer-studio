// Backup picture service: Puter's "user pays" model. Each person signs in with their own free Puter account
// and that account covers their pictures, so the studio's owner pays nothing however many people use it.
// Used only when the main service (Cloudflare's free daily allowance) says no.

interface PuterImage { src: string }
interface Puter {
  auth: { isSignedIn(): boolean; signIn(): Promise<unknown>; getMonthlyUsage(): Promise<{ allowanceInfo?: { remaining?: number } }> };
  ai: { txt2img(o: Record<string, unknown>): Promise<PuterImage> };
}
declare global { interface Window { puter?: Puter } }

// same FLUX.2 family as the main service, so pictures match; the next ones are used when one is unavailable
const MODELS = ['black-forest-labs/flux-2-klein-4b', 'black-forest-labs/flux-2-klein-9b-base', 'black-forest-labs/flux-2-dev'];

let loading: Promise<Puter> | null = null;
export function loadPuter(): Promise<Puter> {
  if (window.puter) return Promise.resolve(window.puter);
  loading ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://js.puter.com/v2/';
    s.onload = () => (window.puter ? ok(window.puter) : fail(new Error('The backup picture service did not load.')));
    s.onerror = () => { loading = null; fail(new Error('The backup picture service could not be reached.')); };
    document.head.append(s);
  });
  return loading;
}

export function puterReady() {
  return !!window.puter?.auth.isSignedIn();
}

/** Must run from a click: the sign-in opens a pop-up. */
export async function connectPuter() {
  const p = await loadPuter();
  if (!p.auth.isSignedIn()) await p.auth.signIn();
  return p.auth.isSignedIn();
}

async function toDataURL(src: string): Promise<string> {
  if (src.startsWith('data:')) return src;
  let res = await fetch(src).catch(() => null); // works when the link allows it
  if (!res?.ok) res = await fetch('/api/picture?u=' + encodeURIComponent(src)); // otherwise the studio's server fetches it
  if (!res.ok) throw new Error('The backup picture could not be loaded.');
  const blob = await res.blob();
  return new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = fail; r.readAsDataURL(blob); });
}

export class NeedsPuter extends Error {}
/** The backup's free monthly credit is used up. Puter would show its own "Upgrade" pop-up: we never let it get that far. */
export class PuterEmpty extends Error {}

// One picture costs about 10 to 15 of the 1,000 free monthly credits; below this we stop asking.
const PICTURE_COST = 16;
const EMPTY_KEY = 'studio-puter-empty-until';
const nextMonth = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
export const puterEmpty = () => Date.now() < +(localStorage.getItem(EMPTY_KEY) ?? 0);
function markEmpty() { localStorage.setItem(EMPTY_KEY, String(nextMonth())); }

let balance: { at: number; left: number } | null = null;
async function creditLeft(p: Puter): Promise<number> {
  if (balance && Date.now() - balance.at < 20_000) return balance.left;
  try {
    const u = await p.auth.getMonthlyUsage();
    const left = u.allowanceInfo?.remaining;
    balance = { at: Date.now(), left: typeof left === 'number' ? left : Infinity };
  } catch { balance = { at: Date.now(), left: Infinity }; } // cannot tell: let the request decide
  return balance.left;
}
const EMPTY_MSG = 'Free pictures are used up for now. The main service refills at midnight GMT; the backup refills on the 1st of the month.';

// Some backup models only take standard shapes: snap to the nearest one (the slide crops the rest).
const RATIOS = [[1, 1], [4, 5], [5, 4], [3, 4], [4, 3], [2, 3], [3, 2], [9, 16], [16, 9]];
function snap(w: number, h: number) {
  const [rw, rh] = RATIOS.reduce((a, b) => (Math.abs(Math.log((b[0] / b[1]) / (w / h))) < Math.abs(Math.log((a[0] / a[1]) / (w / h))) ? b : a));
  const long = Math.max(w, h);
  const scale = long / Math.max(rw, rh);
  return { width: Math.round((rw * scale) / 16) * 16, height: Math.round((rh * scale) / 16) * 16, aspect_ratio: `${rw}:${rh}` };
}

export async function puterDraw(prompt: string, o: { width: number; height: number; seed?: number; ref?: string }): Promise<string> {
  if (puterEmpty()) throw new PuterEmpty(EMPTY_MSG);
  const p = await loadPuter(); // a sign-in from an earlier visit is remembered by Puter
  if (!puterReady()) throw new NeedsPuter('Connect the free backup to keep drawing.');
  if ((await creditLeft(p)) < PICTURE_COST) { markEmpty(); throw new PuterEmpty(EMPTY_MSG); }
  let last: unknown;
  for (const model of MODELS) {
    try {
      const shape = snap(o.width, o.height);
      const img = await window.puter!.ai.txt2img({
        prompt, model,
        ...(model === MODELS[0] ? { width: shape.width, height: shape.height } : { aspect_ratio: shape.aspect_ratio }),
        ...(o.seed !== undefined ? { seed: o.seed } : {}),
        ...(o.ref ? { input_image: o.ref } : {}),
      });
      if (balance) balance.left -= PICTURE_COST; // keep the local count honest between checks
      return await toDataURL(img.src);
    } catch (e) {
      last = e;
      // a refused prompt or an empty balance will not get better on another model
      const said = JSON.stringify(e) + String(e);
      if (/insufficient_funds|insufficient funds|low balance/i.test(said)) { markEmpty(); throw new PuterEmpty(EMPTY_MSG); }
      if (/moderation|prompt_required/i.test(said)) break;
    }
  }
  throw last;
}
