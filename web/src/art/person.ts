// Cuts the person out of an uploaded photo, in the browser and for free (Google's MediaPipe selfie
// segmenter, Apache-2.0). The cutout has the photo's exact size, so drawn over the photo with the same crop
// it lines up pixel for pixel: type can then sit BEHIND the person, the way music and fan edits are made.
//
// Two passes: the model sees 256×256, so a person who fills half the photo gets a coarse, stepped edge.
// The first pass finds the person; the second runs on a tight crop around them, so they fill the model's
// whole view and the edge is several times finer.
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';

export interface PersonCut {
  cut: string;                                         // PNG, photo size, transparent around the person
  box: { x: number; y: number; w: number; h: number }; // the person's bounds, as fractions of the photo
}

let seg: Promise<ImageSegmenter> | null = null;
function segmenter() {
  seg ??= FilesetResolver.forVisionTasks(WASM).then(files => ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' },
    runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
  })).catch(e => { seg = null; throw e; });
  return seg;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
}

interface Mask { w: number; h: number; a: Float32Array }

/** How sure the model is that each pixel is the person. Its classes are background, hair, body skin,
 *  face skin, clothes and "other": "other" is where glowing floors, reflections and props land, so it
 *  does not count. */
function personProb(s: ImageSegmenter, source: TexImageSource): Mask {
  const res = s.segment(source as HTMLCanvasElement);
  const ms = res.confidenceMasks ?? [];
  const w = ms[0]?.width ?? 0, h = ms[0]?.height ?? 0;
  const a = new Float32Array(w * h);
  if (ms.length >= 6) {
    const parts = [1, 2, 3, 4].map(k => ms[k].getAsFloat32Array());
    const other = ms[5].getAsFloat32Array();
    for (let i = 0; i < a.length; i++) a[i] = Math.min(1, parts[0][i] + parts[1][i] + parts[2][i] + parts[3][i]);
    // "other" (shoes, a watch, a mic, but also glowing floor) counts only right against the body:
    // a short walk out from the hair/skin/clothes edge
    const reach = Math.max(3, Math.round(Math.max(w, h) * 0.035));
    const dist = new Int16Array(w * h).fill(-1);
    let q: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] > 0.5) { dist[i] = 0; q.push(i); }
    for (let d = 1; d <= reach && q.length; d++) {
      const next: number[] = [];
      for (const k of q) {
        const x = k % w, y = (k / w) | 0;
        for (const j of [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, y > 0 ? k - w : -1, y < h - 1 ? k + w : -1]) {
          if (j >= 0 && dist[j] === -1 && other[j] > 0.4) { dist[j] = d; next.push(j); a[j] = Math.min(1, a[j] + other[j]); }
        }
      }
      q = next;
    }
  } else if (ms.length >= 5) {
    const parts = [1, 2, 3, 4].map(k => ms[k].getAsFloat32Array());
    for (let i = 0; i < a.length; i++) a[i] = Math.min(1, parts[0][i] + parts[1][i] + parts[2][i] + parts[3][i]);
  } else if (ms[0]) {
    const bg = ms[0].getAsFloat32Array();
    for (let i = 0; i < a.length; i++) a[i] = 1 - bg[i];
  }
  res.close();
  return { w, h, a };
}

/** Keeps the biggest connected shape (stray blobs go), fills holes inside it, and gives a soft edge.
 *  Returns the cleaned mask and the shape's bounds in mask pixels, or null when there is no clear person. */
function clean(m: Mask, minShare: number): { mask: Mask; x0: number; y0: number; x1: number; y1: number } | null {
  const { w, h, a } = m, n = w * h;
  const label = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  const nb = (k: number) => { const x = k % w, y = (k / w) | 0; return [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, y > 0 ? k - w : -1, y < h - 1 ? k + w : -1]; };
  let best = -1, bestSize = 0;
  for (let i = 0; i < n; i++) {
    if (a[i] <= 0.5 || label[i] !== -1) continue;
    let size = 0; stack.push(i); label[i] = i;
    while (stack.length) {
      const k = stack.pop()!; size++;
      for (const j of nb(k)) if (j >= 0 && a[j] > 0.5 && label[j] === -1) { label[j] = i; stack.push(j); }
    }
    if (size > bestSize) { bestSize = size; best = i; }
  }
  if (best < 0 || bestSize < n * minShare) return null;
  // whatever the border can reach without crossing the shape is outside; the rest are holes, filled
  const outside = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0;
    if (!(x === 0 || y === 0 || x === w - 1 || y === h - 1) || label[i] === best || outside[i]) continue;
    outside[i] = 1; stack.push(i);
    while (stack.length) { const k = stack.pop()!; for (const j of nb(k)) if (j >= 0 && label[j] !== best && !outside[j]) { outside[j] = 1; stack.push(j); } }
  }
  const out = new Float32Array(n);
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    if (label[i] === best) v = Math.max(0.5, a[i]);
    else if (!outside[i]) v = 1;
    else if (a[i] > 0.15 && nb(i).some(j => j >= 0 && label[j] === best)) v = a[i]; // soft fringe, not a staircase
    out[i] = v;
    if (v >= 0.5) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { mask: { w, h, a: out }, x0, y0, x1, y1 };
}

function maskCanvas(m: Mask) {
  const c = document.createElement('canvas'); c.width = m.w; c.height = m.h;
  const cx = c.getContext('2d')!;
  const d = cx.createImageData(m.w, m.h);
  for (let i = 0; i < m.a.length; i++) d.data[i * 4 + 3] = Math.round(m.a[i] * 255);
  cx.putImageData(d, 0, 0);
  return c;
}

/** Null when there is no clear person in the photo (a product, a place, a flyer). */
export async function cutPerson(src: string): Promise<PersonCut | null> {
  const [s, img] = await Promise.all([segmenter(), loadImage(src)]);
  const W = img.naturalWidth, H = img.naturalHeight;

  // pass 1: where is the person?
  const first = clean(personProb(s, img), 0.03);
  if (!first) return null;
  const f = first.mask;
  const bx = first.x0 / f.w, by = first.y0 / f.h, bw = (first.x1 - first.x0 + 1) / f.w, bh = (first.y1 - first.y0 + 1) / f.h;
  // the "person" fills the whole frame AND most of its pixels (body paint, a crowd, a texture): not something to cut out.
  // A portrait whose arms or shoulders touch the edges still has background around the body, so it stays.
  let on = 0; for (const v of f.a) if (v > 0.5) on++;
  if (bw > 0.9 && bh > 0.85 && on / f.a.length > 0.62) return null;
  // a body that runs off the top edge has no head in the photo (hands on a laptop, a torso): cut out, it reads as a
  // headless shape, so it stays a plain photo
  let top = 0; for (let x = 0; x < f.w; x++) if (Math.max(f.a[x], f.a[f.w + x]) > 0.5) top++;
  if (top / f.w > 0.18) return null;

  // pass 2: the same, on a tight crop around them
  const padX = 0.06 * W, padY = 0.05 * H;
  const cx0 = Math.max(0, Math.floor(bx * W - padX)), cy0 = Math.max(0, Math.floor(by * H - padY));
  const cx1 = Math.min(W, Math.ceil((bx + bw) * W + padX)), cy1 = Math.min(H, Math.ceil((by + bh) * H + padY));
  const crop = document.createElement('canvas'); crop.width = cx1 - cx0; crop.height = cy1 - cy0;
  crop.getContext('2d')!.drawImage(img, cx0, cy0, crop.width, crop.height, 0, 0, crop.width, crop.height);
  const second = clean(personProb(s, crop), 0.05);

  // the finer mask where pass 2 worked, else the coarse one, placed back at full size
  const alpha = document.createElement('canvas'); alpha.width = W; alpha.height = H;
  const ac = alpha.getContext('2d')!;
  ac.imageSmoothingEnabled = true; ac.imageSmoothingQuality = 'high';
  let box = { x: bx, y: by, w: bw, h: bh };
  if (second) {
    ac.drawImage(maskCanvas(second.mask), 0, 0, second.mask.w, second.mask.h, cx0, cy0, crop.width, crop.height);
    const sx = crop.width / second.mask.w, sy = crop.height / second.mask.h;
    box = { x: (cx0 + second.x0 * sx) / W, y: (cy0 + second.y0 * sy) / H, w: ((second.x1 - second.x0 + 1) * sx) / W, h: ((second.y1 - second.y0 + 1) * sy) / H };
  } else {
    ac.drawImage(maskCanvas(f), 0, 0, f.w, f.h, 0, 0, W, H);
  }
  // sharpen the scaled-up edge: firm, with a 2-3 px soft rim
  const d = ac.getImageData(0, 0, W, H);
  for (let i = 3; i < d.data.length; i += 4) {
    const v = d.data[i] / 255;
    d.data[i] = v <= 0.35 ? 0 : v >= 0.65 ? 255 : Math.round(((v - 0.35) / 0.3) * 255);
  }
  ac.putImageData(d, 0, 0);

  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const cc = c.getContext('2d')!;
  cc.drawImage(img, 0, 0);
  cc.globalCompositeOperation = 'destination-in';
  cc.drawImage(alpha, 0, 0);
  return { cut: c.toDataURL('image/png'), box };
}
