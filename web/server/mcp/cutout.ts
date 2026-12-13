// Cuts the person out of a photo on the server, for free: MODNet portrait matting (Apache-2.0, ONNX, 26 MB)
// on the CPU through onnxruntime-node. Same output as the studio's browser cutout (src/art/person.ts): a PNG the
// photo's size, transparent around the person, plus the person's bounds, so the engine's "behind" and "cutout"
// layouts (giant type behind the person) work in the connector too.
import sharp from 'sharp';
import * as ort from 'onnxruntime-node';

let session: Promise<ort.InferenceSession> | null = null;
let modelPath = '';
export function initCutout(path: string) { modelPath = path; }
function model() {
  session ??= ort.InferenceSession.create(modelPath, { intraOpNumThreads: 1, interOpNumThreads: 1, graphOptimizationLevel: 'all' })
    .catch(e => { session = null; throw e; });
  return session;
}

export interface Prepared { src: string; cut?: string; box?: { x: number; y: number; w: number; h: number }; crowd?: boolean; soft?: number; noPerson?: boolean; odd?: boolean }

const MAX_SIDE = 1400;

/** A logo or flat graphic rather than a photo (news pages often share their logo): few distinct colours. */
export async function isGraphic(bytes: Uint8Array) {
  const px = await sharp(bytes).resize(64, 64, { fit: 'fill' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const seen = new Set<number>();
  for (let i = 0; i < px.length; i += 3) seen.add(((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3));
  return seen.size < 220;
}

/** Resizes any photo (JPEG, PNG, WebP) to a sane size and, when asked, cuts the person out. */
export async function preparePhoto(bytes: Uint8Array, wantCut: boolean): Promise<Prepared> {
  const { data: jpg, info } = await sharp(bytes, { failOn: 'error' }).rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .removeAlpha().jpeg({ quality: 86 }).toBuffer({ resolveWithObject: true });
  const src = 'data:image/jpeg;base64,' + jpg.toString('base64');
  if (!wantCut || !modelPath) return { src };
  try {
    const W = info.width, H = info.height;
    // MODNet sees the photo with its short side at 512 and both sides a multiple of 32
    const s = 512 / Math.min(W, H);
    const w = Math.max(32, Math.min(1024, Math.round((W * s) / 32) * 32));
    const h = Math.max(32, Math.min(1024, Math.round((H * s) / 32) * 32));
    const raw = await sharp(jpg).resize(w, h, { fit: 'fill' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
    const plane = w * h, input = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      input[i] = raw[i * 3] / 127.5 - 1;
      input[plane + i] = raw[i * 3 + 1] / 127.5 - 1;
      input[2 * plane + i] = raw[i * 3 + 2] / 127.5 - 1;
    }
    const sess = await model();
    const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) });
    const matte = out[sess.outputNames[0]].data as Float32Array;
    const a8 = Buffer.alloc(plane);
    for (let i = 0; i < plane; i++) a8[i] = Math.max(0, Math.min(255, Math.round(matte[i] * 255)));
    const crowd = keepMainPerson(a8, w, h) > 0.35; // a second person a fifth the size of the main one or more
    const alpha = await sharp(a8, { raw: { width: w, height: h, channels: 1 } }).resize(W, H, { fit: 'fill' }).extractChannel(0).raw().toBuffer(); // one channel: sharp would widen it to sRGB
    // the person's bounds: rows and columns with enough solid pixels (ignores stray specks)
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y += 2) {
      let n = 0, first = -1, last = -1;
      for (let x = 0; x < W; x += 2) if (alpha[y * W + x] > 160) { n++; if (first < 0) first = x; last = x; }
      if (n > 3) { y0 = Math.min(y0, y); y1 = y; x0 = Math.min(x0, first); x1 = Math.max(x1, last); }
    }
    if (x1 < 0 || (x1 - x0) * (y1 - y0) < W * H * 0.02) return { src, noPerson: true };
    // a clean matte is nearly all solid or clear; backdrop graphics and props it is unsure of come out
    // half see-through. soft = half-see-through pixels per solid pixel.
    let solid = 0, half = 0;
    for (let i = 0; i < plane; i++) { if (a8[i] > 217) solid++; else if (a8[i] > 38) half++; }
    const soft = solid ? half / solid : 1;
    // a person is narrow at the top (head, then shoulders): a cut that is wide in its top fifth has picked up
    // something behind them (backdrop letters, a banner). Measured on the model's matte.
    let mx0 = w, my0 = h, mx1 = -1, my1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a8[y * w + x] > 128) { if (x < mx0) mx0 = x; if (x > mx1) mx1 = x; if (y < my0) my0 = y; my1 = y; }
    const rowW = (y: number) => { let l = -1, r = -1; for (let x = mx0; x <= mx1; x++) if (a8[y * w + x] > 128) { if (l < 0) l = x; r = x; } return l < 0 ? 0 : r - l; };
    const span = my1 - my0;
    let topW = 0, midW = 0;
    for (let y = my0; y <= my0 + Math.round(span * 0.15); y++) topW = Math.max(topW, rowW(y));
    for (let y = my0 + Math.round(span * 0.4); y <= my0 + Math.round(span * 0.6); y++) midW = Math.max(midW, rowW(y));
    const odd = midW > 0 && topW > midW * 0.68;
    if (process.env.CUT_DEBUG) console.log(`[cut-shape] top=${topW} mid=${midW}`);
    const cut = await sharp(jpg).joinChannel(alpha, { raw: { width: W, height: H, channels: 1 } }).png({ compressionLevel: 6 }).toBuffer();
    return { src, crowd, soft, odd, cut: 'data:image/png;base64,' + cut.toString('base64'), box: { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H } };
  } catch (e) {
    console.log('[cutout] failed:', String((e as Error).message).slice(0, 160));
    return { src };
  }
}

/** Keeps only the biggest shape in the matte (the main person): bystanders at the edge of the photo go.
 *  Returns the size of the second-biggest shape relative to the biggest (0 = one person alone). */
function keepMainPerson(a: Buffer, w: number, h: number): number {
  const lab = new Int32Array(w * h);
  let best = 0, bestSize = 0, second = 0, n = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (lab[i] || a[i] < 128) continue;
    n++; let size = 0; lab[i] = n; stack.push(i);
    while (stack.length) {
      const j = stack.pop()!; size++;
      const x = j % w, y = (j / w) | 0;
      if (x > 0 && !lab[j - 1] && a[j - 1] >= 128) { lab[j - 1] = n; stack.push(j - 1); }
      if (x < w - 1 && !lab[j + 1] && a[j + 1] >= 128) { lab[j + 1] = n; stack.push(j + 1); }
      if (y > 0 && !lab[j - w] && a[j - w] >= 128) { lab[j - w] = n; stack.push(j - w); }
      if (y < h - 1 && !lab[j + w] && a[j + w] >= 128) { lab[j + w] = n; stack.push(j + w); }
    }
    if (size > bestSize) { second = bestSize; bestSize = size; best = n; } else if (size > second) second = size;
  }
  if (!best) return 0;
  // soft edge pixels (below 128) take the label of a solid neighbour within 3 px, otherwise they go
  const near = (i: number) => {
    const x = i % w, y = (i / w) | 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && lab[yy * w + xx] === best) return true;
    }
    return false;
  };
  for (let i = 0; i < w * h; i++) {
    if (lab[i] === best) continue;
    if (lab[i] || (a[i] > 0 && !near(i))) a[i] = 0;
  }
  return second / bestSize;
}
