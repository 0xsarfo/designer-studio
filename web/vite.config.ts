import { defineConfig, type Plugin } from 'vite';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { think, type ChatTurn } from './server/brain';
import { draw, buildPrompt, restRunner, type ArtRequest } from './server/art';
import { checkPicture } from './server/check';

// Dev only: serves /api/chat from Node so the API key never reaches the browser.
// In production the same brain runs in a Cloudflare Worker.
function secrets(): Record<string, string> {
  const f = new URL('../.dev.vars', import.meta.url);
  if (!existsSync(f)) return {};
  return Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
}

// Cloudflare token for local dev: CF_API_TOKEN from .dev.vars, else the cf CLI's own login (refreshed when it expires).
async function cfToken() {
  const env = secrets();
  if (env.CF_API_TOKEN) return env.CF_API_TOKEN;
  const file = homedir() + '/Library/Preferences/cloudflare/config/default.json';
  let c = JSON.parse(readFileSync(file, 'utf8')) as { oauth_token: string; expiration_time?: string };
  if (c.expiration_time && Date.parse(c.expiration_time) - Date.now() < 120_000) {
    execFileSync('cf', ['auth', 'whoami'], { stdio: 'ignore' }); // the CLI refreshes its login when it is used
    c = JSON.parse(readFileSync(file, 'utf8'));
  }
  return c.oauth_token;
}

async function readJSON(req: IncomingMessage) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return JSON.parse(body);
}
function send(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(data));
}

function api(): Plugin {
  return {
    name: 'studio-api',
    configureServer(server) {
      server.middlewares.use('/api/chat', async (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
        res.setHeader('content-type', 'application/json');
        try {
          const { history, deck, photos, photoStyle } = await readJSON(req) as { history: ChatTurn[]; deck: unknown; photos?: { id: string; name: string; thumb?: string; mood?: boolean }[]; photoStyle?: string };
          const env = secrets();
          if (!env.ANTHROPIC_API_KEY) throw new Error('No ANTHROPIC_API_KEY in .dev.vars');
          const started = Date.now();
          const out = await think(env.ANTHROPIC_API_KEY, history.slice(-12), deck as never, (photos ?? []).slice(0, 8).map(p => ({ ...p, src: '' })), ['editorial', 'street', 'studio', 'film', 'phone'].includes(photoStyle ?? '') ? photoStyle : '');
          console.log(`[brain] ${out.stage} in ${((Date.now() - started) / 1000).toFixed(1)}s`, out.usage);
          res.end(JSON.stringify(out));
        } catch (e) {
          console.error('[brain]', e);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
        }
      });
      // backup pictures arrive as links the browser may not read (no CORS): fetch them here.
      // Only the backup service's storage hosts, https, images, max 15 MB: never an open relay.
      server.middlewares.use('/api/picture', async (req, res) => {
        try {
          const url = new URL(new URL(req.url ?? '', 'http://x').searchParams.get('u') ?? '');
          const okHost = /\.r2\.cloudflarestorage\.com$|(^|\.)puter\.(com|site|io)$|(^|\.)puter-cdn\.com$/.test(url.hostname);
          if (url.protocol !== 'https:' || !okHost) return send(res, 400, { error: 'not an allowed picture link' });
          const r = await fetch(url, { redirect: 'error' });
          const type = r.headers.get('content-type') ?? '';
          if (!r.ok || !/^image\/(png|jpeg|webp)/.test(type)) return send(res, 502, { error: 'not a picture' });
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length > 15e6) return send(res, 502, { error: 'picture too large' });
          res.statusCode = 200;
          res.setHeader('content-type', type);
          res.end(buf);
        } catch (e) {
          send(res, 502, { error: e instanceof Error ? e.message : String(e) });
        }
      });
      server.middlewares.use('/api/check', async (req, res) => {
        if (req.method !== 'POST') return send(res, 405, {});
        try {
          const { image, what } = await readJSON(req) as { image?: string; what?: string };
          if (typeof image !== 'string' || image.length > 1_500_000) return send(res, 400, { error: 'bad picture' });
          const env = secrets();
          if (!env.ANTHROPIC_API_KEY) throw new Error('No ANTHROPIC_API_KEY in .dev.vars');
          const out = await checkPicture(env.ANTHROPIC_API_KEY, image, String(what ?? ''));
          console.log(`[check] ${out.ok ? 'ok' : 'FAIL: ' + out.problem}`);
          send(res, 200, out);
        } catch (e) {
          console.error('[check]', (e instanceof Error ? e.message : String(e)).slice(0, 160));
          send(res, 502, { error: 'check unavailable' });
        }
      });
      server.middlewares.use('/api/art', async (req, res) => {
        if (req.method !== 'POST') return send(res, 405, {});
        let artReq: ArtRequest | undefined;
        try {
          const r = await readJSON(req) as ArtRequest;
          artReq = r;
          if ((r as { dry?: boolean }).dry) return send(res, 503, { error: 'main service resting', prompt: buildPrompt(r), out: true });
          const env = secrets();
          const out = await draw(r, restRunner(env.CF_ACCOUNT_ID, cfToken));
          console.log(`[art] ${r.look}${r.ref ? ' +ref' : ''} ${out.model.split('/').pop()} in ${(out.ms / 1000).toFixed(1)}s`);
          send(res, 200, { src: out.src });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error('[art]', msg.slice(0, 160));
          // the finished prompt goes back too, so the browser can draw it with the backup service
          send(res, 502, { error: msg, prompt: artReq ? buildPrompt(artReq) : undefined, out: /daily free allocation|neurons/i.test(msg) });
        }
      });
    },
  };
}

export default defineConfig({ plugins: [api()] });
