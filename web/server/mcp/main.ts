// Designer connector: a remote MCP server (Streamable HTTP, stateless). The person's own Claude writes the deck;
// this server draws it. Pictures come from free sources only (see pictures.ts); no accounts, no payments.
//   POST /mcp            MCP endpoint
//   GET  /files/<id>/<f> finished files (deleted after FILE_HOURS)
// Env: PORT (8790), PUBLIC_URL (http://localhost:8790), FILES_DIR (./files), PUBLIC_DIR (studio public/ folder),
//      CF_ACCOUNT_ID + CF_AI_TOKEN (Workers AI, optional: without them pictures come from the photo library only)
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdir, writeFile, readFile, readdir, stat, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { GUIDE } from './guide';
import { initEngine, renderDeck } from './render';
import { FORMATS } from '../../src/engine/formats';
import sharp from 'sharp';
import { initCutout, preparePhoto, isGraphic } from './cutout';
import { whiteCut } from './whitecut';
import { PICTURE_LOOKS, MAX_PER_DESIGN, MAX_AI_PER_DESIGN, getPicture, initPictures, cleanPictures, aiStatus, type PictureGot } from './pictures';
import type { Deck, Slide, Concept, Photo } from '../../src/engine/spec';

const VERSION = '0.2.0';
const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8790);
const PUBLIC_URL = (process.env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '');
const FILES_DIR = resolve(process.env.FILES_DIR ?? './files');
const PUBLIC_DIR = resolve(process.env.PUBLIC_DIR ?? here + '/../public');
const MODEL = resolve(process.env.CUTOUT_MODEL ?? here + '/models/modnet.onnx');
const FILE_HOURS = 24;
const MAX_QUEUE = 12;      // designs waiting to be drawn; more than this = "busy, try again"
const MAX_BODY = 1_000_000;

// ---------- the deck the designer sends ----------
// The same deck as the studio brain writes (server/brain.ts), so the guide can be the studio's own prompt.
// Differences: art "upload" is "photo" here (a link, a public figure, or a library search: the connector has
// no uploads), there is no "keep" (pictures are cached by what was asked), and fields are optional.
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a #RRGGBB colour');
const LAYOUTS = ['hook', 'statement', 'split', 'profile', 'number', 'list', 'closer', 'poster'] as const;
const WIDGET_KINDS = ['receipt', 'phone', 'checklist', 'calendar', 'stat', 'bars', 'bubble', 'swatches', 'prices', 'steps', 'compare'] as const;
const short = (n: number) => z.string().max(n);

const ArtIn = z.object({
  kind: z.enum(['generate', 'photo', 'none']).describe('generate = drawn by AI; photo = a real photo (url, person or search); none'),
  look: z.enum(PICTURE_LOOKS).default('photo'),
  prompt: short(700).default('').describe('generate: what the picture shows on this slide; photo: what it should show'),
  cast: short(40).optional().describe('generate: id of a recurring character in deck.cast'),
  cutout: z.boolean().default(false).describe('generate: drawn on white and cut out onto the slide colour; photo: the person cut out as a portrait'),
  frame: z.boolean().default(false).describe('shown as a framed photo'),
  url: z.string().url().max(600).optional().describe('photo: a link to a photo, or to a page about the subject (its lead photo is used)'),
  person: short(60).optional().describe('photo: the public figure it shows ("Sarkodie"): checked against library photo titles, never drawn by AI'),
  search: short(60).optional().describe('photo: 1 to 3 words for the free photo library ("waakye", "Accra market")'),
});

const SlideIn = z.object({
  layout: z.enum(LAYOUTS),
  bg: hex.describe('background colour'),
  ink: hex.optional(),
  headline: short(240).default(''),
  sub: short(360).optional(),
  figure: short(14).optional(),
  figureWord: short(40).optional(),
  lines: z.array(short(90)).max(6).optional(),
  result: short(90).optional(),
  details: z.array(short(80)).max(4).optional(),
  cta: short(80).optional(),
  fill: z.enum(['', 'bottom', 'top', 'behind', 'cutout']).default('').describe('photo slides: behind / cutout put giant type behind the person; bottom / top the plain photo with text on a fade'),
  widget: z.object({
    kind: z.enum(WIDGET_KINDS),
    title: short(60).optional(),
    items: z.array(z.object({ label: short(80), value: short(40).optional() })).min(1).max(8),
  }).optional(),
  art: ArtIn.optional(),
});

const ConceptIn = z.object({
  name: short(60),
  display: z.enum(['bowlby', 'anton', 'bebas', 'archivo', 'inter', 'familjen', 'dmserif', 'instrument', 'abril', 'lilita', 'mono']),
  body: z.enum(['inter', 'familjen', 'mono']),
  upper: z.boolean().default(false),
  ink: z.union([hex, z.literal('')]).default(''),
  accent: hex,
  paper: hex.default('#FFFFFF'),
  highlight: z.enum(['marker', 'color', 'underline', 'none']).default('color'),
  align: z.enum(['left', 'center']).default('left'),
  picture: z.enum(['cutout', 'framed', 'polaroid', 'rounded', 'bleed', 'circle']).default('framed'),
  ornament: z.enum(['none', 'arrow', 'label', 'wall', 'grid', 'tape']).default('none'),
  footer: z.enum(['handle', 'brand', 'none']).default('none'),
  art: z.enum(PICTURE_LOOKS).default('photo'),
});

const DeckIn = z.object({
  title: short(120),
  style: z.enum(['concept', 'loud', 'clean']).default('concept'),
  concept: ConceptIn,
  brand: z.object({
    name: short(60),
    handle: short(40).optional().describe('only a handle the person typed in this conversation; never one remembered from elsewhere'),
    site: short(60).optional(), accent: hex.optional(),
  }),
  cast: z.array(z.object({ id: short(40), look: short(700) })).max(4).optional().describe('recurring AI characters'),
  mood: short(600).optional(),
  photoStyle: z.enum(['editorial', 'street', 'studio', 'film', 'phone']).optional(),
  slides: z.array(SlideIn).min(1).max(12),
});

/** Gets every picture (one at a time: photos of the same person differ, a cast character is drawn once and
 *  then follows its first picture) and builds the engine's deck. Cuts are made only where the deck asks for
 *  them, and only kept when clean; otherwise the slide shows the whole photo. */
const SOFT_MAX = 0.08; // half-see-through share of a cut above this = messy edge (see the [cut] log lines)

async function toDeck(d: z.infer<typeof DeckIn>, formatId: string) {
  const fmt = FORMATS.find(f => f.id === formatId) ?? FORMATS[0];
  const fullSize = () => { const sc = 1120 / Math.max(fmt.width, fmt.height); return [Math.round(fmt.width * sc / 16) * 16, Math.round(fmt.height * sc / 16) * 16]; };
  const notes: string[] = [];
  const photos: Photo[] = [];
  const slides: Slide[] = [];
  const used = new Set<string>();
  const castRef = new Map<string, string>();
  let aiAsks = 0, pics = 0;
  console.log(`[deck] ${d.style} ${d.slides.map(s => s.layout + (s.fill ? '/' + s.fill : '') + (s.art && s.art.kind !== 'none' ? '+' + s.art.kind + (s.art.person ? ':person' : s.art.url ? ':url' : '') : '')).join(' ')}`);
  const b64 = (src: string) => { const m = /^data:[^;]+;base64,(.+)$/.exec(src); return m ? Buffer.from(m[1], 'base64') : null; };

  for (const [i, { art, fill, ...raw }] of d.slides.entries()) {
    const base = { ...raw, headline: raw.headline ?? '' } as Slide;
    // split and profile are built around a photo: without one they leave an empty grey box, so they become statements
    const none = () => slides.push({ ...base, layout: base.layout === 'split' || base.layout === 'profile' ? 'statement' : base.layout, art: { kind: 'none' } });
    if (!art || art.kind === 'none') { none(); continue; }
    if (++pics > MAX_PER_DESIGN) { notes.push(`slide ${i + 1}: no picture (limit is ${MAX_PER_DESIGN} per design)`); none(); continue; }
    const say = (t: string) => notes.push(`slide ${i + 1}: ${t}`);

    if (art.kind === 'generate') {
      const member = art.cast ? d.cast?.find(c => c.id === art.cast) : undefined;
      const allowAI = aiAsks < MAX_AI_PER_DESIGN;
      if (allowAI) aiAsks++;
      const wantCut = art.cutout && !art.frame;
      const [w, h] = fill === 'bottom' || fill === 'top' ? fullSize() : [1024, 1024];
      const got = allowAI ? await getPicture({ prompt: art.prompt, look: art.look, cutout: wantCut, castLook: member?.look, ref: member ? castRef.get(member.id) : undefined, mood: d.mood, style: d.photoStyle, search: art.search }, w, h, used, true) : null;
      if (!got) { say(allowAI ? (aiStatus().on ? 'no picture (the picture service failed)' : "no picture (today's free AI pictures are used up), drawn without") : `no picture (at most ${MAX_AI_PER_DESIGN} AI pictures per design)`); none(); continue; }
      const bytes = b64(got.src);
      if (member && !castRef.has(member.id) && bytes && got.source !== 'library') castRef.set(member.id, 'data:image/jpeg;base64,' + (await sharp(bytes).resize(496, 496, { fit: 'inside' }).flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer()).toString('base64'));
      let src = got.src, cut = false;
      if (wantCut && bytes && got.source !== 'library') {
        const png = await whiteCut(bytes, art.look === 'photo' || art.look === 'bwphoto').catch(() => null);
        if (png) { src = 'data:image/png;base64,' + png.toString('base64'); cut = true; }
      }
      say(got.source === 'library' ? 'library photo instead of an AI picture, credit: ' + got.credit : got.source === 'cache' ? 'picture reused' : 'AI picture');
      slides.push({ ...base, fill: fill || undefined, art: { kind: 'image', src, look: art.look, prompt: art.prompt, cast: art.cast, cutout: cut, frame: art.frame, status: 'done' } });
      continue;
    }

    // a real photo: a link (the person's, or a page about the subject), a public figure, or a library search
    const ask = { prompt: art.prompt || art.person || art.search || '', look: (art.look === 'bwphoto' ? 'bwphoto' : 'photo') as 'photo' | 'bwphoto', url: art.url, person: art.person, search: art.search || (art.person ? undefined : art.prompt) };
    let got = await getPicture(ask, 1024, 1024, used, false);
    let prep = got && b64(got.src) ? await preparePhoto(b64(got.src)!, true).catch(() => null) : null;
    // a photo "of" someone must show a person (a news page can share its logo instead): else the library
    if (art.person && got && (!prep || prep.noPerson || await isGraphic(b64(got.src)!).catch(() => false))) {
      say(`the ${got.credit?.startsWith('photo from') ? 'link (' + got.credit.slice(11) + ')' : 'photo'} shows no person, skipped`);
      if (got.ref) used.add(got.ref);
      got = ask.url ? await getPicture({ ...ask, url: undefined }, 1024, 1024, used, false) : null;
      prep = got && b64(got.src) ? await preparePhoto(b64(got.src)!, true).catch(() => null) : null;
      if (prep?.noPerson || (got && await isGraphic(b64(got.src)!).catch(() => false))) got = null;
    }
    if (!got) { say(art.person ? `no photo (no free photo of ${art.person} alone found; pass a url)` : art.url ? 'no photo (the link gave no image)' : 'no photo found, drawn without'); none(); continue; }
    if (got.ref && used.has(got.ref)) say('WARNING same photo as an earlier slide: pass a different url');
    if (got.ref) used.add(got.ref);
    say(got.credit?.startsWith('photo from') ? got.credit : got.source === 'cache' ? 'photo reused' : 'library photo, credit: ' + got.credit);
    const layered = fill === 'behind' || fill === 'cutout';
    const portrait = art.cutout && !art.frame && !layered;
    if (!prep) { say('the photo could not be read'); none(); continue; }
    // a cut is used only when it is clean: one person, big in the frame, a crisp edge. Otherwise the whole photo.
    const clean = !!(prep.cut && prep.box && !prep.crowd && prep.box.h >= 0.4 && (prep.soft ?? 1) < SOFT_MAX && !prep.odd);
    console.log(`[cut] slide ${i + 1} odd=${prep.odd} soft=${prep.soft?.toFixed(3)} crowd=${prep.crowd} h=${prep.box?.h.toFixed(2)} clean=${clean}`);
    if ((layered || portrait) && !clean) say(`photo kept whole (${prep.crowd ? 'more than one person in it' : 'the person could not be cut out cleanly'})`);
    const id = 'p' + i;
    if (layered && clean) {
      photos.push({ id, name: art.person ?? 'photo', src: prep.src, cut: prep.cut, box: prep.box, person: true });
      slides.push({ ...base, fill, art: { kind: 'upload', photo: id } });
    } else if (portrait && clean) {
      const png = await cropCut(prep.cut!, prep.box!);
      slides.push({ ...base, art: { kind: 'image', src: png, look: 'photo', prompt: art.prompt, cutout: true, status: 'done' } });
    } else {
      photos.push({ id, name: art.person ?? 'photo', src: prep.src });
      slides.push({ ...base, fill: layered ? 'bottom' : (fill || undefined), art: { kind: 'upload', photo: id, frame: art.frame } });
    }
  }
  const concept: Concept = { ...d.concept };
  const deck: Deck = {
    title: d.title, style: d.style, concept,
    brand: { name: d.brand.name, handle: d.brand.handle, site: d.brand.site, accent: d.brand.accent },
    slides, photos, mood: d.mood, photoStyle: d.photoStyle,
  };
  notes.sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)));
  // loud is built around a character on every slide: without them it is empty colour
  const loudBare = d.style === 'loud' && slides.filter(x => x.art?.kind === 'none').length >= Math.ceil(slides.length / 2);
  if (loudBare) notes.push(`NEXT STEP: most loud slides have no character (${aiStatus().on ? 'pictures failed' : "today's free AI pictures are used up"}), so the loud look is empty. Render again in a concept look built on type, code graphics and real photos instead, and tell the person loud needs the AI pictures, which reset at 00:00 GMT.`);
  return { deck, notes };
}

/** A cut-out person cropped to their bounds (with a little air), for portrait slots. */
async function cropCut(cut: string, box: { x: number; y: number; w: number; h: number }) {
  const buf = Buffer.from(cut.split(',')[1], 'base64');
  const meta = await sharp(buf).metadata();
  const W = meta.width ?? 1, H = meta.height ?? 1;
  const left = Math.max(0, Math.floor((box.x - 0.02) * W)), top = Math.max(0, Math.floor((box.y - 0.02) * H));
  const width = Math.min(W - left, Math.ceil((box.w + 0.04) * W)), height = H - top;
  return 'data:image/png;base64,' + (await sharp(buf).extract({ left, top, width, height }).png().toBuffer()).toString('base64');
}

// ---------- one design at a time; a short queue ----------
let chain: Promise<unknown> = Promise.resolve();
let waiting = 0;
function queued<T>(job: () => Promise<T>): Promise<T> {
  if (waiting >= MAX_QUEUE) return Promise.reject(new Error('The studio is busy right now. Try again in a minute.'));
  waiting++;
  const run = chain.then(job, job).finally(() => waiting--);
  chain = run.catch(() => undefined);
  return run;
}

// ---------- the MCP server ----------
function mcp() {
  const server = new McpServer(
    { name: 'designer', title: 'Designer', version: VERSION },
    { instructions: 'Designer is a design studio that draws finished social carousels, posters, flyers and Status graphics as PNG files, a PDF and a ZIP, in the studio\'s own fonts and layouts. When the person asks for any of these, the design is made with these tools rather than drawn as an artifact or HTML: call designer_guide once in the conversation, write the deck yourself following it, call render_design, check the preview sheet, then give the person the preview and the ZIP link. Follow designer_guide exactly: it is the studio\'s own design brief.' },
  );

  server.registerTool('designer_guide', {
    title: 'Design guide',
    description: 'The design rules for Designer decks: looks, fonts, layouts, code graphics, sizes, and the voice and truth rules. Read once per conversation before the first render_design call.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => (console.log('[guide]'), {
    content: [{ type: 'text', text: GUIDE + '\n## Sizes (render_design "formats")\n' + FORMATS.map(f => `- ${f.id}: ${f.width}x${f.height}, ${f.label} (${f.note})`).join('\n') }],
  }));

  server.registerTool('render_design', {
    title: 'Render design',
    description: 'Draws a deck (social carousel, poster, flyer or Status graphic) in the studio\'s looks (concept, loud, clean) into finished files: a preview image of every slide, plus each slide as PNG, all slides as a PDF and a ZIP, in 1 to 3 sizes. Links last 24 hours. Changes: send the whole deck again (pictures with the same prompt or link are reused). Slides carry pictures through "art": kind "photo" for real photos (url = a photo or a page about the subject, person = a public figure, search = library words) and kind "generate" for AI pictures; "fill" behind / cutout sets giant type behind a person in a photo.',
    inputSchema: {
      deck: DeckIn,
      formats: z.array(z.enum(FORMATS.map(f => f.id) as [string, ...string[]])).min(1).max(3).default(['portrait'])
        .describe('sizes to draw; portrait = 1080x1350 carousel'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ deck, formats }) => {
    const id = randomBytes(16).toString('hex');
    const { deck: d, notes } = await toDeck(deck, formats[0]);
    const out = await queued(async () => {
      const dir = resolve(FILES_DIR, id);
      await mkdir(dir, { recursive: true });
      const results = [];
      for (const f of formats) {
        const r = await renderDeck(d, f);
        for (const file of r.files) await writeFile(resolve(dir, file.name), file.bytes);
        results.push(r);
      }
      return results;
    });
    const url = (name: string) => `${PUBLIC_URL}/files/${id}/${name}`;
    const links = out.map(r => {
      const pngs = r.files.filter(f => f.type === 'image/png').map((f, i) => `slide ${i + 1}: ${url(f.name)}`);
      return `${r.format.label} (${r.format.width}x${r.format.height})\nZIP (all slides + PDF): ${url(r.format.id + '.zip')}\nPDF: ${url(r.format.id + '.pdf')}\n${pngs.join('\n')}`;
    }).join('\n\n');
    const noPics = d.slides.length >= 3 && !deck.slides.some(s => s.art && s.art.kind !== 'none');
    const nudge = noPics ? '\n\nNEXT STEP FOR THE DESIGNER: this design has no pictures, so it reads as a plain text template. Unless the person asked for no pictures, render again now with pictures (slide "art") before showing it: real photos for real people and places (art kind "photo" with url and/or person), AI pictures (kind "generate") for characters, objects and scenes, and a "fill" on the strongest photo slides. Show the person only the version with pictures.' : '';
    console.log(`[render] ${id} ${d.slides.length} slides ${formats.join(',')} look=${d.concept?.name} pictures=${notes.length} ai=${aiStatus().used}`);
    return {
      content: [
        { type: 'image', data: Buffer.from(out[0].sheet).toString('base64'), mimeType: 'image/png' },
        { type: 'text', text: (noPics ? 'Rendered, but not finished: see NEXT STEP at the end.\n\n' : '') + `Design ${id}, ${d.slides.length} slide${d.slides.length > 1 ? 's' : ''}. Preview above is ${out[0].format.label}. Files (kept ${FILE_HOURS} hours):\n\n${links}${notes.length ? '\n\nPictures:\n' + notes.join('\n') + (notes.some(n => n.includes('credit:')) ? '\nLibrary photos need their credit next to the post (caption is fine): tell the person. Check every person photo in the preview shows the right person; if not, drop that picture and render again.' : '') : ''}${nudge}` },
      ],
    };
  });

  server.registerPrompt('designer', {
    title: 'Designer',
    description: 'Start a design from a short brief.',
    argsSchema: { brief: z.string().describe('what to make: brand, topic, who it is for') },
  }, ({ brief }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: `Make this design with the Designer tools (read designer_guide first, then render_design): ${brief}` } }],
  }));
  return server;
}

// ---------- http ----------
async function body(req: IncomingMessage) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new Error('too large');
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
}

const TYPES: Record<string, string> = { png: 'image/png', pdf: 'application/pdf', zip: 'application/zip' };

async function files(req: IncomingMessage, res: ServerResponse, path: string) {
  const m = /^\/files\/([0-9a-f]{32})\/([a-z0-9-]+\.(png|pdf|zip))$/.exec(path);
  if (!m || req.method !== 'GET') { res.writeHead(404).end('not found'); return; }
  try {
    const data = await readFile(resolve(FILES_DIR, m[1], m[2]));
    res.writeHead(200, {
      'content-type': TYPES[m[3]], 'content-length': data.length, 'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff', ...(m[3] === 'png' ? {} : { 'content-disposition': `attachment; filename="design-${m[2]}"` }),
    }).end(data);
  } catch { res.writeHead(404).end('gone (files last 24 hours)'); }
}

async function cleanup() {
  const now = Date.now();
  for (const name of await readdir(FILES_DIR).catch(() => [] as string[])) {
    if (!/^[0-9a-f]{32}$/.test(name)) continue;
    const p = resolve(FILES_DIR, name);
    const s = await stat(p).catch(() => null);
    if (s && now - s.mtimeMs > FILE_HOURS * 36e5) await rm(p, { recursive: true, force: true });
  }
}

await mkdir(FILES_DIR, { recursive: true });
await initEngine(PUBLIC_DIR);
await initPictures(resolve(FILES_DIR, '..', 'pics'));
initCutout(MODEL);
setInterval(() => { void cleanup(); void cleanPictures(FILE_HOURS * 36e5); }, 36e5).unref();
void cleanup();

createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  try {
    if (path === '/mcp') {
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
      const server = mcp();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { void transport.close(); void server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, await body(req));
      return;
    }
    if (path.startsWith('/files/')) return await files(req, res, path);
    if (path === '/' || path === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }).end(`Designer connector ${VERSION}. MCP endpoint: ${PUBLIC_URL}/mcp\n`); return; }
    res.writeHead(404).end('not found');
  } catch (e) {
    console.error('[http]', e instanceof Error ? e.message : e);
    if (!res.headersSent) res.writeHead(e instanceof Error && e.message === 'too large' ? 413 : 500).end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Designer connector ${VERSION} on :${PORT}, public ${PUBLIC_URL}`));
