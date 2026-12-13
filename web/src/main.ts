import { cutPerson } from './art/person';
import './app.css';
import { zipSync } from 'fflate';
import { PHOTO_STYLES, type Deck, type Photo } from './engine/spec';
import { FORMATS, formatById } from './engine/formats';
import { loadFonts } from './engine/fonts';
import { initRenderer, slideSVG, svgToPNG, deckPDF, STYLES } from './engine/render';
import { drawPictures, pending, recut, errorText, needsBackup, outOfPictures, connectPuter, type Quality } from './art/queue';
import { shrink, blobToDataURL } from './art/cutout';
import * as store from './store';
import { SAMPLE } from './sample';
import { PLAYBOOKS } from './playbooks';

type Turn = { role: 'user' | 'assistant'; text: string };
interface Session { history: Turn[]; deck: Deck; started: boolean; formatId: string; quality: Quality; photos: Photo[]; photoStyle?: string }

// ---------- icons ----------
const ic = (d: string, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  send: ic('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  mood: ic('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>'),
  clip: ic('<path d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6L15.1 7"/>'),
  down: ic('<path d="M12 4v12M6 10l6 6 6-6M5 20h14"/>'),
  redo: ic('<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>', 16),
  x: ic('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  left: ic('<path d="M15 6l-6 6 6 6"/>'),
  right: ic('<path d="M9 6l6 6-6 6"/>'),
  plus: ic('<path d="M12 5v14M5 12h14"/>', 16),
  chev: ic('<path d="M6 9l6 6 6-6"/>', 14),
};

// ---------- page ----------
const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
<header class="top">
  <div class="brand"><span class="mark" aria-hidden="true"></span>Studio</div>
  <div class="title" id="title">Untitled design</div>
  <div class="actions">
    <div class="seg" role="radiogroup" aria-label="Look" id="looks">${Object.entries(STYLES).map(([id, s]) => `<button role="radio" data-look="${id}">${s.label}</button>`).join('')}</div>
    <label class="select"><span class="sr">Size</span><select id="format">${FORMATS.map(f => `<option value="${f.id}">${f.label}</option>`).join('')}</select>${I.chev}</label>
    <div class="menu-wrap">
      <button class="primary" id="exportBtn" aria-haspopup="menu" aria-expanded="false">${I.down}<span>Export</span></button>
      <div class="menu" id="exportMenu" role="menu" hidden>
        <p class="menu-label">All slides</p>
        <button role="menuitem" data-x="png">PNG <small>zip, 2x</small></button>
        <button role="menuitem" data-x="jpg">JPG <small>zip</small></button>
        <button role="menuitem" data-x="webp">WebP <small>zip, for websites</small></button>
        <button role="menuitem" data-x="svg">SVG <small>zip, editable</small></button>
        <button role="menuitem" data-x="pdf">PDF <small>one file, LinkedIn</small></button>
      </div>
    </div>
    <button class="ghost" id="newDesign" title="Start a new design">${I.plus}<span>New</span></button>
  </div>
</header>
<nav class="tabs" aria-label="View">
  <button data-view="chat">Chat</button>
  <button data-view="slides">Slides <span class="count" id="tabCount"></span></button>
</nav>
<main class="studio">
  <aside class="chat" aria-label="Chat with the designer">
    <div class="thread" id="thread"></div>
    <div class="composer">
      <div class="photos" id="photos"></div>
      <form id="ask">
        <textarea id="q" rows="1" placeholder="Describe your brand and what you need…" aria-label="Message"></textarea>
        <div class="composer-row">
          <label class="icon-btn" title="Add your photos (they appear on your slides)">${I.clip}<input id="files" type="file" accept="image/*" multiple hidden><span class="sr">Add photos</span></label>
          <label class="icon-btn" title="Optional: add a picture whose look you love, e.g. from Pinterest. Without one, the designer picks the look for you.">${I.mood}<input id="moodFiles" type="file" accept="image/*" multiple hidden><span class="sr">Add a mood picture</span></label>
          <span class="hint-small" id="composerHint">Enter to send, Shift+Enter for a new line</span>
          <button class="send" id="sendBtn" aria-label="Send">${I.send}</button>
        </div>
      </form>
    </div>
  </aside>
  <section class="canvas" aria-label="Slides">
    <div class="canvas-bar">
      <span class="pill" id="stage">Example</span>
      <span class="status" id="status"></span>
      <button class="backup-btn" id="backupBtn" hidden>Connect free backup</button>
      <span class="spacer"></span>
      <label class="style-pick"><span class="sr">Photo style</span>
        <select id="photoStyle" title="How generated photos are shot">
          <option value="">Photo style: auto</option>
          ${PHOTO_STYLES.map(p => `<option value="${p.id}">${p.label}</option>`).join('')}
        </select></label>
      <div class="seg small" role="radiogroup" aria-label="Picture quality" id="quality">
        <button role="radio" data-q="fast" title="FLUX.2 klein 4B, 1280 px">Standard</button>
        <button role="radio" data-q="best" title="FLUX.2 klein 9B, 1536 px">High detail</button>
      </div>
    </div>
    <button class="phone-reply" id="phoneReply" hidden><span id="phoneReplyText"></span><strong>Reply</strong></button>
    <div class="grid" id="grid"></div>
  </section>
</main>
<dialog id="viewer" aria-label="Slide preview">
  <div class="viewer-top"><span id="viewerLabel"></span><span class="spacer"></span>
    <button class="ghost" data-one="png">PNG</button><button class="ghost" data-one="jpg">JPG</button><button class="ghost" data-one="svg">SVG</button>
    <button class="icon-btn" id="viewerClose" aria-label="Close">${I.x}</button></div>
  <div class="viewer-body"><button class="nav" id="prev" aria-label="Previous slide">${I.left}</button><img id="viewerImg" alt=""><button class="nav" id="next" aria-label="Next slide">${I.right}</button></div>
</dialog>`;

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const grid = $('#grid'), thread = $('#thread'), q = $<HTMLTextAreaElement>('#q');

// ---------- state ----------
let S: Session = { history: [], deck: structuredClone(SAMPLE), started: false, formatId: 'portrait', quality: 'fast', photos: [] };
let svgs: string[] = [];
let busy = false;
let drawing = false;

const fontsReady = loadFonts();
initRenderer(fetch('/resvg.wasm'));

let saveTimer = 0;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => store.save('session', S).catch(() => undefined), 300);
}

// ---------- slides ----------
function syncControls() {
  const fmt = formatById(S.formatId);
  $<HTMLSelectElement>('#format').value = S.formatId;
  document.querySelectorAll<HTMLButtonElement>('#looks button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.look === S.deck.style)));
  const cb = document.querySelector<HTMLButtonElement>('#looks button[data-look=concept]');
  if (cb) { cb.textContent = S.deck.concept?.name?.slice(0, 22) || 'Concept'; cb.title = 'The designer\'s own look for this brand'; }
  document.querySelectorAll<HTMLButtonElement>('#quality button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.q === S.quality)));
  $<HTMLSelectElement>('#photoStyle').value = S.photoStyle ?? '';
  $('#title').textContent = S.started ? S.deck.title : 'Untitled design';
  grid.style.setProperty('--ratio', `${fmt.width} / ${fmt.height}`);
  grid.classList.toggle('wide', fmt.width > fmt.height);
}

function cardFor(i: number) {
  let card = grid.children[i] as HTMLElement | undefined;
  if (!card) {
    card = document.createElement('figure');
    card.className = 'card';
    card.innerHTML = `<button class="shot" aria-label="Open slide ${i + 1}"><img alt="Slide ${i + 1}"></button>
      <figcaption><span class="num">${i + 1}</span><span class="art-state"></span><span class="spacer"></span>
      <button class="icon-btn small redraw" title="Draw this picture again">${I.redo}<span class="sr">Redraw picture</span></button>
      <button class="icon-btn small dl" title="Download PNG">${I.down}<span class="sr">Download</span></button></figcaption>`;
    card.querySelector<HTMLButtonElement>('.shot')!.onclick = () => openViewer(i);
    card.querySelector<HTMLButtonElement>('.dl')!.onclick = () => downloadOne(i, 'png');
    card.querySelector<HTMLButtonElement>('.redraw')!.onclick = () => redraw(i);
    grid.append(card);
  }
  return card;
}

async function renderSlide(i: number) {
  const fmt = formatById(S.formatId);
  const svg = await slideSVG(S.deck, i, fmt, await fontsReady);
  svgs[i] = svg;
  const card = cardFor(i);
  const img = card.querySelector('img')!;
  const old = img.src;
  img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  if (old.startsWith('blob:')) URL.revokeObjectURL(old);
  const art = S.deck.slides[i].art;
  const st = art?.kind === 'image' ? art.status : undefined;
  const label = card.querySelector('.art-state')!;
  card.dataset.state = st && st !== 'done' ? st : '';
  label.textContent = st === 'waiting' ? 'Picture queued' : st === 'drawing' ? 'Drawing picture…' : st === 'failed' ? 'Picture failed' : '';
  card.querySelector<HTMLButtonElement>('.redraw')!.hidden = art?.kind !== 'image' || drawing;
}

async function renderAll() {
  syncControls();
  while (grid.children.length > S.deck.slides.length) grid.lastElementChild!.remove();
  for (let i = 0; i < S.deck.slides.length; i++) await renderSlide(i);
  updateStatus();
}

function updateStatus() {
  const n = pending(S.deck);
  const total = S.deck.slides.filter(s => s.art?.kind === 'image').length;
  const failed = S.deck.slides.filter(s => s.art?.kind === 'image' && s.art.status === 'failed').length;
  const stage = $('#stage');
  const isStory = S.started && S.deck.slides.every(s => s.art?.kind === 'none' || !s.art);
  stage.textContent = !S.started ? 'Example' : isStory ? 'Storyboard' : 'Design';
  stage.dataset.kind = stage.textContent.toLowerCase();
  const fmt = formatById(S.formatId);
  const tc = $('#tabCount');
  tc.textContent = drawing ? `${total - n}/${total}` : String(S.deck.slides.length);
  const bb = $<HTMLButtonElement>('#backupBtn');
  bb.hidden = drawing || !failed || outOfPictures();
  if (!bb.disabled) bb.textContent = needsBackup() ? 'Connect free backup' : 'Redraw failed pictures';
  $('#status').textContent = drawing ? `Drawing pictures · ${total - n} of ${total} ready`
    : failed ? (errorText() || `${failed} picture${failed > 1 ? 's' : ''} failed. Use the redraw button on the slide.`)
    : isStory ? 'Text and colours only. Say “make it” for the finished design.'
    : `${S.deck.slides.length} slide${S.deck.slides.length > 1 ? 's' : ''} · ${fmt.width}×${fmt.height}`;
}

async function runPictures(only?: number[]) {
  if (drawing) return;
  drawing = true;
  updateStatus();
  try {
    await drawPictures(S.deck, i => { if (i !== null) renderSlide(i); else S.deck.slides.forEach((_, k) => renderSlide(k)); updateStatus(); persist(); }, S.quality, only);
  } finally {
    drawing = false;
    persist();
    renderAll();
  }
}

// the backup service: sign in once (a click opens the pop-up), then every failed picture is drawn again
$<HTMLButtonElement>('#backupBtn').onclick = async () => {
  const b = $<HTMLButtonElement>('#backupBtn');
  b.disabled = true;
  b.textContent = 'Connecting…';
  try {
    if (needsBackup() && !(await connectPuter())) throw new Error('not signed in');
    const redo = S.deck.slides.flatMap((sl, i) => (sl.art?.kind === 'image' && sl.art.status === 'failed' ? [i] : []));
    for (const i of redo) { const a = S.deck.slides[i].art; if (a?.kind === 'image') a.status = 'waiting'; }
    await runPictures(redo);
  } catch {
    $('#status').textContent = 'The backup did not connect. Try again, and allow the pop-up if your browser blocks it.';
  } finally {
    b.disabled = false;
    updateStatus();
  }
};

function redraw(i: number) {
  const a = S.deck.slides[i].art;
  if (a?.kind !== 'image' || drawing) return;
  a.status = 'waiting'; // the current picture stays until the new one is ready
  a.seed = Math.floor(Math.random() * 1e9);
  runPictures([i]);
}

// ---------- phone: one panel at a time ----------
function setView(v: 'chat' | 'slides') {
  document.body.dataset.view = v;
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
}
document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach(b => (b.onclick = () => setView(b.dataset.view as 'chat' | 'slides')));
$('#phoneReply').onclick = () => { setView('chat'); q.focus(); };
const phone = () => matchMedia('(max-width: 900px)').matches;

// ---------- viewer ----------
let current = 0;
const viewer = $<HTMLDialogElement>('#viewer');
function openViewer(i: number) {
  current = (i + S.deck.slides.length) % S.deck.slides.length;
  $<HTMLImageElement>('#viewerImg').src = (grid.children[current] as HTMLElement).querySelector('img')!.src;
  $('#viewerLabel').textContent = `Slide ${current + 1} of ${S.deck.slides.length}`;
  if (!viewer.open) viewer.showModal();
}
$('#viewerClose').onclick = () => viewer.close();
$('#prev').onclick = () => openViewer(current - 1);
$('#next').onclick = () => openViewer(current + 1);
viewer.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') openViewer(current - 1); if (e.key === 'ArrowRight') openViewer(current + 1); });
viewer.addEventListener('click', e => { if (e.target === viewer) viewer.close(); });
// swipe left / right between slides on touch screens
let swipeX = 0, swipeY = 0;
const vb = $('.viewer-body');
vb.addEventListener('touchstart', e => { swipeX = e.touches[0].clientX; swipeY = e.touches[0].clientY; }, { passive: true });
vb.addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - swipeX, dy = e.changedTouches[0].clientY - swipeY;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) openViewer(current + (dx < 0 ? 1 : -1));
  else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) viewer.close();
}, { passive: true });

// ---------- export ----------
const slug = () => (S.deck.brand.name || 'design').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design';
async function encode(svg: string, type: string): Promise<Uint8Array> {
  const fmt = formatById(S.formatId);
  if (type === 'svg') return new TextEncoder().encode(svg);
  const png = await svgToPNG(svg, fmt.width, fmt.id === 'a4' ? 1 : 2);
  if (type === 'png') return png;
  const bmp = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }));
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  const out = await c.convertToBlob({ type: type === 'jpg' ? 'image/jpeg' : 'image/webp', quality: 0.92 });
  return new Uint8Array(await out.arrayBuffer());
}
function saveFile(bytes: Uint8Array, name: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function downloadOne(i: number, type: string) {
  saveFile(await encode(svgs[i], type), `${slug()}-${S.formatId}-${i + 1}.${type}`, type === 'svg' ? 'image/svg+xml' : `image/${type === 'jpg' ? 'jpeg' : type}`);
}
const exportBtn = $<HTMLButtonElement>('#exportBtn'), exportMenu = $('#exportMenu');
const closeMenu = () => { exportMenu.hidden = true; exportBtn.setAttribute('aria-expanded', 'false'); };
exportBtn.onclick = e => { e.stopPropagation(); exportMenu.hidden = !exportMenu.hidden; exportBtn.setAttribute('aria-expanded', String(!exportMenu.hidden)); };
document.addEventListener('click', e => { if (!exportMenu.contains(e.target as Node)) closeMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
document.querySelectorAll<HTMLButtonElement>('[data-x]').forEach(b => (b.onclick = async () => {
  const type = b.dataset.x!;
  closeMenu();
  const fmt = formatById(S.formatId);
  const label = exportBtn.querySelector('span')!;
  exportBtn.disabled = true;
  label.textContent = 'Exporting…';
  try {
    if (type === 'pdf') {
      const pngs = [];
      for (const s of svgs) pngs.push(await svgToPNG(s, fmt.width, fmt.id === 'a4' ? 1 : 2));
      saveFile(await deckPDF(pngs, fmt), `${slug()}-${fmt.id}.pdf`, 'application/pdf');
    } else {
      const files: Record<string, Uint8Array> = {};
      for (let i = 0; i < svgs.length; i++) files[`${slug()}-${fmt.id}-${String(i + 1).padStart(2, '0')}.${type}`] = await encode(svgs[i], type);
      saveFile(zipSync(files), `${slug()}-${fmt.id}-${type}.zip`, 'application/zip');
    }
  } finally { exportBtn.disabled = false; label.textContent = 'Export'; }
}));
document.querySelectorAll<HTMLButtonElement>('[data-one]').forEach(b => (b.onclick = () => downloadOne(current, b.dataset.one!)));

// ---------- controls ----------
$<HTMLSelectElement>('#format').onchange = e => { S.formatId = (e.target as HTMLSelectElement).value; persist(); renderAll(); };
document.querySelectorAll<HTMLButtonElement>('#looks button').forEach(b => (b.onclick = () => { S.deck.style = b.dataset.look!; persist(); renderAll(); }));
document.querySelectorAll<HTMLButtonElement>('#quality button').forEach(b => (b.onclick = () => { S.quality = b.dataset.q as Quality; persist(); syncControls(); }));
// a second click within 4 seconds confirms starting over
let newArmed = 0;
function confirmNew() {
  const label = $('#newDesign').querySelector('span')!;
  if (Date.now() - newArmed < 4000) { label.textContent = 'New'; return true; }
  newArmed = Date.now();
  label.textContent = 'Click again to clear';
  setTimeout(() => (label.textContent = 'New'), 4000);
  return false;
}
$('#newDesign').onclick = async () => {
  if (busy || drawing) return;
  if (S.started && !confirmNew()) return;
  setView('chat');
  $('#phoneReply').hidden = true;
  await store.remove('session');
  S = { history: [], deck: structuredClone(SAMPLE), started: false, formatId: S.formatId, quality: S.quality, photos: [], photoStyle: S.photoStyle };
  thread.innerHTML = '';
  welcome();
  renderPhotos();
  renderAll();
};

// ---------- photos ----------
async function addFiles(files: FileList | File[], mood = false) {
  for (const f of [...files].filter(f => f.type.startsWith('image/')).slice(0, Math.max(0, 8 - S.photos.length))) {
    const raw = await blobToDataURL(f);
    const id = 'p' + (Math.max(0, ...S.photos.map(p => +p.id.slice(1) || 0)) + 1);
    // a mood picture is only looked at, never placed: a small copy is enough
    S.photos.push({ id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40), src: mood ? '' : await shrink(raw, 1600), thumb: await shrink(raw, 384), mood: mood || undefined });
  }
  S.deck.photos = S.photos;
  renderPhotos();
  persist();
  void prepPhotos();
}
// each photo is checked once for a person; their cutout lets type sit behind them
let prepping = false;
async function prepPhotos() {
  if (prepping) return;
  prepping = true;
  try {
    for (const p of S.photos) {
      if (p.mood || p.person !== undefined || !p.src) continue;
      try {
        const r = await cutPerson(p.src);
        p.person = !!r;
        if (r) { p.cut = r.cut; p.box = r.box; }
      } catch (e) { console.warn('cutout failed', e); p.person = false; }
      S.deck.photos = S.photos;
      persist();
      renderAll();
    }
  } finally { prepping = false; }
}
function renderPhotos() {
  const box = $('#photos');
  box.innerHTML = '';
  box.hidden = !S.photos.length;
  for (const p of S.photos) {
    const el = document.createElement('div');
    el.className = 'photo' + (p.mood ? ' mood' : '');
    el.title = p.mood ? 'Mood picture: its look is copied, it is never placed on a slide' : 'Your photo: it can appear on your slides';
    el.innerHTML = `<img src="${p.thumb}" alt=""><span>${p.mood ? 'mood' : p.id}</span><button class="icon-btn small" aria-label="Remove photo ${p.id}">${I.x}</button>`;
    el.querySelector('button')!.onclick = () => { S.photos = S.photos.filter(x => x !== p); S.deck.photos = S.photos; renderPhotos(); persist(); renderAll(); };
    box.append(el);
  }
}
$<HTMLInputElement>('#files').onchange = e => { const t = e.target as HTMLInputElement; if (t.files) addFiles(t.files); t.value = ''; };
$<HTMLInputElement>('#moodFiles').onchange = e => {
  const t = e.target as HTMLInputElement;
  if (t.files) addFiles(t.files, true).then(() => { const q = $<HTMLTextAreaElement>('#q'); if (!q.value.trim()) { q.value = S.started ? 'Make the photos feel like my mood picture.' : ''; q.focus(); } });
  t.value = '';
};
// photo style: applies to the next photos; finished photos are redrawn in the new style (the old one stays until then)
$<HTMLSelectElement>('#photoStyle').onchange = e => {
  S.photoStyle = (e.target as HTMLSelectElement).value || undefined;
  if (S.photoStyle) S.deck.photoStyle = S.photoStyle;
  persist();
  if (drawing || !S.started) return;
  const redo = S.deck.slides.flatMap((sl, i) => (sl.art?.kind === 'image' && sl.art.look === 'photo' && sl.art.src ? [i] : []));
  for (const i of redo) { const a = S.deck.slides[i].art; if (a?.kind === 'image') a.status = 'waiting'; }
  if (redo.length) runPictures(redo);
};
const chatPanel = $('.chat');
chatPanel.addEventListener('dragover', e => { e.preventDefault(); chatPanel.classList.add('drop'); });
chatPanel.addEventListener('dragleave', () => chatPanel.classList.remove('drop'));
chatPanel.addEventListener('drop', e => { e.preventDefault(); chatPanel.classList.remove('drop'); if (e.dataTransfer?.files) addFiles(e.dataTransfer.files); });
q.addEventListener('paste', e => { const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { e.preventDefault(); addFiles(f); } });

// ---------- chat ----------
function bubble(role: 'me' | 'ai', text: string) {
  const d = document.createElement('div');
  d.className = 'msg ' + role;
  d.textContent = text;
  thread.append(d);
  thread.scrollTop = thread.scrollHeight;
  return d;
}
function welcome() {
  const w = document.createElement('div');
  w.className = 'welcome';
  w.innerHTML = `<h1>What are we making?</h1>
    <p>Describe your brand and what you need: a carousel, a poster, a flyer, a Status. You get a storyboard first, then the finished design in every size.</p>
    <p class="label">Start from a playbook</p>
    <div class="starters">${PLAYBOOKS.map((p, i) => `<button class="starter" data-i="${i}"><strong>${p.name}</strong><span>${p.blurb}</span></button>`).join('')}</div>`;
  w.querySelectorAll<HTMLButtonElement>('.starter').forEach(b => (b.onclick = () => {
    q.value = PLAYBOOKS[+b.dataset.i!].prompt;
    autosize();
    q.focus();
    const m = /\[[^\]]+\]/.exec(q.value);
    if (m) q.setSelectionRange(m.index, m.index + m[0].length);
  }));
  thread.append(w);
}

function autosize() { q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 220) + 'px'; }
q.addEventListener('input', autosize);
q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $<HTMLFormElement>('#ask').requestSubmit(); } });

$<HTMLFormElement>('#ask').onsubmit = async e => {
  e.preventDefault();
  const text = q.value.trim();
  if (!text || busy) return;
  busy = true;
  q.value = '';
  autosize();
  thread.querySelector('.welcome')?.remove();
  bubble('me', text);
  S.history.push({ role: 'user', text });
  const wait = bubble('ai', '');
  wait.classList.add('wait');
  const first = !S.started;
  const t0 = Date.now();
  const tick = () => (wait.innerHTML = `<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span> ${first ? 'Writing your storyboard' : 'Working on it'} · ${Math.round((Date.now() - t0) / 1000)}s`);
  tick();
  const timer = setInterval(tick, 1000);
  $<HTMLButtonElement>('#sendBtn').disabled = true;
  try {
    const photos = S.photos.map(p => ({ id: p.id, name: p.name, thumb: p.thumb, mood: p.mood, person: p.person, box: p.box }));
    // pictures stay in the browser: the designer gets the deck without them and they are put back afterwards
    const light = S.started ? {
      ...S.deck, photos: undefined, brand: { ...S.deck.brand, logo: undefined },
      cast: S.deck.cast?.map(c => ({ id: c.id, look: c.look })),
      slides: S.deck.slides.map(sl => (sl.art?.kind === 'image' ? { ...sl, art: { ...sl.art, src: '', raw: undefined } } : sl)),
    } : null;
    const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ history: S.history, deck: light, photos, photoStyle: S.photoStyle ?? '' }) });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || r.statusText);
    wait.remove();
    bubble('ai', out.reply);
    S.history.push({ role: 'assistant', text: out.reply });
    if (out.deck) {
      const prev = S.deck;
      S.deck = out.deck;
      S.deck.photos = S.photos;
      S.deck.brand.logo = prev.brand.logo;
      // kept pictures come back empty: take them from the deck we already have
      S.deck.slides.forEach((sl, i) => {
        const was = prev.slides[i]?.art;
        if (sl.art?.kind === 'image' && !sl.art.src && sl.art.status === 'done' && was?.kind === 'image') sl.art = was;
      });
      S.deck.cast?.forEach(c => { c.ref ??= prev.cast?.find(o => o.id === c.id && o.look === c.look)?.ref; });
      S.started = true;
      await renderAll();
      // on a phone, show the slides as soon as they arrive, with the designer's reply on top
      if (phone()) setView('slides');
      $('#phoneReplyText').textContent = out.reply;
      $('#phoneReply').hidden = false;
      if (pending(S.deck)) runPictures();
    }
    persist();
  } catch (err) {
    wait.remove();
    bubble('ai', 'Something went wrong: ' + (err instanceof Error ? err.message : String(err)) + ' Try again.');
    S.history.pop();
  } finally {
    clearInterval(timer);
    busy = false;
    $<HTMLButtonElement>('#sendBtn').disabled = false;
  }
};

// ---------- start ----------
(async () => {
  const saved = await store.load<Session>('session').catch(() => undefined);
  if (saved) S = { ...S, ...saved };
  else {
    // move a session from the first version (localStorage) over once
    const old = JSON.parse(localStorage.getItem('studio-session-v1') || 'null');
    if (old?.started) S = { ...S, history: old.history, deck: old.deck, started: true };
    localStorage.removeItem('studio-session-v1');
  }
  setView(S.started ? 'slides' : 'chat');
  const lastAI = [...S.history].reverse().find(t => t.role === 'assistant');
  if (lastAI && S.started) { $('#phoneReplyText').textContent = lastAI.text; $('#phoneReply').hidden = false; }
  if (!S.history.length) welcome();
  for (const t of S.history) bubble(t.role === 'user' ? 'me' : 'ai', t.text);
  renderPhotos();
  // pictures that were being drawn when the page closed start again
  S.deck.slides.forEach(s => { if (s.art?.kind === 'image' && s.art.status === 'drawing') s.art.status = 'waiting'; });
  await renderAll();
  await recut(S.deck, i => { renderSlide(i); persist(); });
  if (S.started && pending(S.deck)) runPictures();
  void prepPhotos();
})();
