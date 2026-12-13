// Pictures for the connector, free only:
//   1. Cloudflare Workers AI, FLUX.2 [klein] 4B (Apache-2.0; never the non-commercial 9B). Free daily pool of
//      10,000 Neurons shared with the studio; once it answers "used up" we stop asking until 00:00 UTC.
//   2. Openverse photos, CC0 / public domain / CC BY only (photo look only), with the credit handed back.
//   3. Nothing: the slide is drawn without a picture (the concept look still works on type and graphics).
// Pictures are cached by what was asked for, so resending a deck to change a word reuses them.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir, stat, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { draw, restRunner, type ArtRequest } from '../art';

export const PICTURE_LOOKS = ['clay', 'photo', 'flat', 'line', 'painterly', 'bwphoto', 'render3d'] as const;
export type PictureLook = (typeof PICTURE_LOOKS)[number];
export interface PictureAsk { prompt: string; search?: string; look: PictureLook; person?: string; url?: string;
  cutout?: boolean; castLook?: string; ref?: string; mood?: string; style?: string } // AI: drawn on white to be cut out, recurring character
export interface PictureGot { src: string; source: 'ai' | 'library' | 'cache'; credit?: string; ref?: string }

export const MAX_PER_DESIGN = 10;   // pictures of any kind
export const MAX_AI_PER_DESIGN = 6; // of which drawn by AI
const AI_PER_DAY = 40;          // our share of the free pool (the studio uses the same account)
const MAX_BYTES = 4_000_000;
const UA = 'designer-connector/0.2 (+https://designer.trustcheckapp.com)';

const ACCOUNT = process.env.CF_ACCOUNT_ID ?? '';
const TOKEN = process.env.CF_AI_TOKEN ?? '';
const run = ACCOUNT && TOKEN ? restRunner(ACCOUNT, async () => TOKEN) : null;

let day = '', aiUsed = 0, aiClosed = false;
function today() {
  const d = new Date().toISOString().slice(0, 10);
  if (d !== day) { day = d; aiUsed = 0; aiClosed = false; }
  return d;
}
export function aiStatus() { today(); return { on: !!run && !aiClosed && aiUsed < AI_PER_DAY, used: aiUsed, cap: AI_PER_DAY }; }

let cacheDir = '';
export async function initPictures(dir: string) { cacheDir = dir; await mkdir(dir, { recursive: true }); }
export async function cleanPictures(maxAgeMs: number) {
  if (!cacheDir) return;
  for (const f of await readdir(cacheDir).catch(() => [] as string[])) {
    const p = resolve(cacheDir, f);
    const s = await stat(p).catch(() => null);
    if (s && Date.now() - s.mtimeMs > maxAgeMs) await rm(p, { force: true });
  }
}

const key = (a: PictureAsk, w: number, h: number) =>
  createHash('sha256').update(JSON.stringify([a.url ?? '', a.look, a.prompt.trim().toLowerCase(), (a.search ?? '').trim().toLowerCase(), (a.person ?? '').trim().toLowerCase(), !!a.cutout, a.castLook ?? '', a.ref ? createHash('sha1').update(a.ref).digest('hex') : '', a.mood ?? '', a.style ?? '', w, h])).digest('hex').slice(0, 32);

function sniff(b: Uint8Array): 'jpeg' | 'png' | '' {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  return '';
}

// A photo link the designer passes (the person's own, or one it found): public https hosts only, every redirect
// checked again, images only, at most 8 MB. Never the server itself or a private network.
function privateIP(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIP(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}
async function safeUrl(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) throw new Error('only plain https links');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some(a => privateIP(a.address))) throw new Error('not a public host');
  return u;
}
/** The same photo as a library photo when the link is a Wikimedia file, so it is not used twice. */
function linkId(u: string) {
  const m = /commons\.wikimedia\.org\/wiki\/File:([^?#]+)|upload\.wikimedia\.org\/.*\/([^/?#]+)$/.exec(u);
  const f = m ? decodeURIComponent(m[1] ?? m[2]).replace(/_/g, ' ') : '';
  return f ? photoId({ title: f, url: u } as OVImage) : u;
}

export async function fetchLink(raw: string): Promise<Uint8Array> {
  // a YouTube video: its full-size thumbnail (YouTube shows a consent page to servers instead of the video page)
  const yt = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(raw);
  if (yt) raw = `https://i.ytimg.com/vi/${yt[1]}/maxresdefault.jpg`;
  let url = await safeUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'image/*,text/html;q=0.8' }, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = await safeUrl(new URL(res.headers.get('location')!, url).href); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') ?? '';
    // a web page (news article, profile): its lead photo is the share image it declares (og:image / twitter:image)
    if (/text\/html/i.test(type) && hop < 3) {
      const html = (await res.text()).slice(0, 600_000);
      const meta = (k: string) => new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']+)["']`, 'i').exec(html)?.[1]
        ?? new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${k}["']`, 'i').exec(html)?.[1];
      const img = meta('og:image:secure_url') ?? meta('og:image') ?? meta('twitter:image') ?? meta('twitter:image:src');
      if (!img) throw new Error('page has no share image');
      url = await safeUrl(new URL(img.replace(/&amp;/g, '&'), url).href);
      continue;
    }
    if (!/^image\//i.test(type)) throw new Error('not an image');
    if (Number(res.headers.get('content-length') ?? 0) > 8_000_000) throw new Error('too big');
    const b = new Uint8Array(await res.arrayBuffer());
    if (b.length > 8_000_000) throw new Error('too big');
    return b;
  }
  throw new Error('too many redirects');
}

async function fetchBytes(url: string, ms: number) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(ms), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_BYTES) throw new Error('too big');
  const b = new Uint8Array(await res.arrayBuffer());
  if (b.length > MAX_BYTES) throw new Error('too big');
  return b;
}

async function fromAI(a: PictureAsk, w: number, h: number): Promise<string | null> {
  if (!aiStatus().on || !run) return null;
  aiUsed++;
  const req: ArtRequest = { look: a.look, prompt: a.prompt, cutout: !!a.cutout, castLook: a.castLook, ref: a.ref, mood: a.mood, width: w, height: h, quality: 'fast', style: a.style || 'editorial' };
  try {
    const out = await draw(req, run);
    return out.src;
  } catch (e) {
    const msg = String((e as Error).message);
    if (/allocation|neurons|429|quota|limit/i.test(msg)) aiClosed = true;
    console.log('[picture] ai failed:', msg.slice(0, 160));
    return null;
  }
}

interface OVImage { tags?: { name: string }[]; url: string; thumbnail?: string; title?: string; creator?: string; license: string; license_version?: string; foreign_landing_url?: string; width?: number; height?: number; filetype?: string }

const STOP = new Set(['the', 'and', 'with', 'for', 'from', 'photo', 'picture', 'image', 'top', 'view', 'close']);

async function fromLibrary(a: PictureAsk, avoid: Set<string>): Promise<{ src: string; credit: string; ref: string } | null> {
  if (a.person) return fromPerson(a.person, avoid);
  if (a.look !== 'photo' && a.look !== 'bwphoto') return null;
  const q = (a.search || a.prompt).replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
  if (!q) return null;
  try {
    const api = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license=cc0,pdm,by&mature=false&page_size=20`;
    const j = await (await fetch(api, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10_000) })).json() as { results?: OVImage[] };
    // The library's ranking is loose ("rice beans plate" finds enchiladas): a photo is used only when its title and
    // tags carry every search word (two of three or more for longer searches). A wrong picture is worse than none.
    const words = q.toLowerCase().split(' ').filter(w => w.length > 2 && !STOP.has(w));
    const need = words.length >= 3 ? words.length - 1 : words.length;
    const stem = (w: string) => w.replace(/(es|s)$/, '');
    const fits = (r: OVImage) => {
      const text = ' ' + [r.title ?? '', ...(r.tags ?? []).map(t => t.name)].join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
      return words.filter(w => text.includes(' ' + stem(w))).length >= need;
    };
    const list = (j.results ?? []).filter(r => (r.width ?? 0) >= 700 && /^(jpg|jpeg|png|)$/i.test(r.filetype ?? '') && fits(r));
    return await firstGood(list.filter(r => !avoid.has(photoId(r))));
  } catch (e) { console.log('[picture] library failed:', String((e as Error).message).slice(0, 120)); }
  return null;
}

// The same photo is often listed twice ("Sarkodie-1" and "Sarkodie-1 (cropped)"): one id for both.
export const photoId = (r: OVImage) => (r.title ?? r.url).toLowerCase().replace(/\(cropped\)|\.(jpe?g|png)$/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Wikimedia originals are often 3 to 10 MB: ask for the 1280px thumbnail it serves for every file.
function sized(u: string) {
  const m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/.exec(u);
  return m ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/${m[3]}/1280px-${m[3]}` : u;
}

async function firstGood(list: OVImage[]) {
  for (const r of list.slice(0, 4)) {
    for (const u of [...new Set([sized(r.url), r.url])]) {
      try {
        const b = await fetchBytes(u, 20_000);
        const t = sniff(b);
        if (!t) continue;
        const lic = r.license === 'pdm' ? 'public domain' : r.license === 'cc0' ? 'CC0' : `CC ${r.license.toUpperCase()}${r.license_version ? ' ' + r.license_version : ''}`;
        const credit = `"${(r.title ?? 'photo').slice(0, 80)}" by ${(r.creator ?? 'unknown').slice(0, 60)}, ${lic}${r.foreign_landing_url ? ', ' + r.foreign_landing_url : ''}`;
        return { src: `data:image/${t};base64,${Buffer.from(b).toString('base64')}`, credit, ref: photoId(r) };
      } catch { /* next */ }
    }
  }
  return null;
}

// A public figure the deck is about: only real photos, never AI. The photo's title must name them, alone
// ("Sarkodie-1", "Black Sherif at 3Music Awards"), not someone with the same surname ("Kofi Sarkodie") or a group
// shot ("Sammy Flex and Shatta Wale"). Different slides get different photos where the library has them.
const personCache = new Map<string, { at: number; list: OVImage[] }>();
async function fromPerson(name: string, avoid: Set<string>) {
  const n = name.trim().toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ');
  if (!n) return null;
  try {
    let hit = personCache.get(n);
    if (!hit || Date.now() - hit.at > 36e5) {
      const api = `https://api.openverse.org/v1/images/?q=${encodeURIComponent('"' + n + '"')}&license=cc0,pdm,by,by-sa&mature=false&page_size=20`;
      const j = await (await fetch(api, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10_000) })).json() as { results?: OVImage[] };
      const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const alone = new RegExp(`^(?:the )?${esc}(?![\\p{L}])`, 'iu');
      const crowd = /( and | & |, | with | ft\.? | feat| vs\.? )/i;
      const list = (j.results ?? []).filter(r => {
        const t = (r.title ?? '').toLowerCase().replace(/[_]+/g, ' ').trim();
        return (r.width ?? 0) >= 600 && /^(jpg|jpeg|png|)$/i.test(r.filetype ?? '') && alone.test(t) && !crowd.test(t);
      });
      hit = { at: Date.now(), list };
      personCache.set(n, hit);
    }
    const fresh = hit.list.filter(r => !avoid.has(photoId(r)));
    return await firstGood(fresh.length ? fresh : hit.list);
  } catch (e) { console.log('[picture] person failed:', String((e as Error).message).slice(0, 120)); }
  return null;
}

/** One picture: cache, then AI, then the photo library. null = draw the slide without it. */
export async function getPicture(a: PictureAsk, w: number, h: number, avoid = new Set<string>(), allowAI = true): Promise<PictureGot | null> {
  const k = key(a, w, h);
  const file = cacheDir ? resolve(cacheDir, k + '.json') : '';
  if (file) {
    const hit = await readFile(file, 'utf8').then(s => JSON.parse(s) as PictureGot).catch(() => null);
    if (hit?.src && !(hit.ref && avoid.has(hit.ref))) return { ...hit, source: 'cache' };
  }
  let got: PictureGot | null = null;
  if (a.url) {
    try {
      const b = await fetchLink(a.url);
      got = { src: 'data:image/jpeg;base64,' + Buffer.from(b).toString('base64'), source: 'library', credit: `photo from ${new URL(a.url).hostname}`, ref: linkId(a.url) };
      if (file) await writeFile(file, JSON.stringify(got)).catch(() => undefined);
      return got;
    } catch (e) { console.log('[picture] link failed:', String((e as Error).message).slice(0, 120)); }
  }
  const ai = a.person || !allowAI ? null : await fromAI(a, w, h);
  if (ai) got = { src: ai, source: 'ai' };
  else {
    const lib = await fromLibrary(a, avoid);
    if (lib) got = { src: lib.src, source: 'library', credit: lib.credit, ref: lib.ref };
  }
  if (got && file) await writeFile(file, JSON.stringify(got)).catch(() => undefined);
  return got;
}
