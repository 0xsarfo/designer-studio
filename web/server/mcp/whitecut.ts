// Server port of the studio's src/art/cutout.ts (that one runs in the browser on a canvas): lifts a picture
// drawn on white off its backdrop. Same rules: the white backdrop goes, a soft floor shadow stays for
// illustrated looks, and a photo that cannot be cut cleanly is returned unchanged (null). Keep the two in step.
import sharp from 'sharp';

export async function whiteCut(bytes: Uint8Array, photo: boolean): Promise<Buffer | null> {
  const { data: px, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, N = W * H;
  const lum = new Float32Array(N), chroma = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    lum[i] = (r + g + b) / 3;
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  const border: number[] = [];
  for (let x = 0; x < W; x += 4) border.push(lum[x], lum[(H - 1) * W + x]);
  for (let y = 0; y < H; y += 4) border.push(lum[y * W], lum[y * W + W - 1]);
  border.sort((a, b) => a - b);
  const backdrop = border[border.length >> 1];
  const minLum = photo ? Math.max(185, backdrop - 30) : 120;
  const maxChroma = photo ? 16 : 22;
  const neutral = new Uint8Array(N);
  const floorY = Math.round(H * 0.55);
  for (let i = 0; i < N; i++) {
    const low = photo ? minLum : (i / W) >= floorY ? minLum : Math.max(minLum, backdrop - 30);
    neutral[i] = chroma[i] < maxChroma && lum[i] > low ? 1 : 0;
  }
  const seen = new Uint8Array(N);
  const q = new Int32Array(N);
  let qh = 0, qt = 0;
  const push = (i: number) => { if (neutral[i] && !seen[i]) { seen[i] = 1; q[qt++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (qh < qt) {
    const i = q[qh++], x = i % W;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (i >= W) push(i - W);
    if (i < N - W) push(i + W);
  }
  if (qt < N * 0.05) return null;

  let holeArea = 0;
  {
    const white = (i: number) => !seen[i] && neutral[i] && lum[i] > backdrop - 14;
    const comp = new Int32Array(N);
    for (let start = 0; start < N; start++) {
      if (!white(start)) continue;
      let h = 0, t = 0;
      comp[t++] = start; seen[start] = 2;
      while (h < t) {
        const i = comp[h++], x = i % W;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
          if (j >= 0 && j < N && white(j)) { seen[j] = 2; comp[t++] = j; }
        }
      }
      const keep = t < N * (photo ? 0.002 : 0.004);
      if (!keep) holeArea += t;
      for (let k = 0; k < t; k++) seen[comp[k]] = keep ? 3 : 1;
    }
    for (let i = 0; i < N; i++) if (seen[i] === 3) seen[i] = 0;
    qt = 0;
    for (let i = 0; i < N; i++) if (seen[i]) qt++;
  }

  if (photo) {
    let subject = 0, pale = 0;
    for (let i = 0; i < N; i++) if (!seen[i]) { subject++; if (lum[i] > backdrop - 45 && chroma[i] < 24) pale++; }
    let edge = 0, edgeN = 0;
    const top = Math.round(H * 0.7);
    for (let x = 0; x < W; x += 2) { edgeN++; if (!seen[x]) edge++; }
    for (let y = 0; y < top; y += 2) { edgeN += 2; if (!seen[y * W]) edge++; if (!seen[y * W + W - 1]) edge++; }
    if (pale > subject * 0.2 || holeArea > subject * 0.03 || edge > edgeN * 0.12) return null;
  }

  const hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) if (seen[i]) hist[Math.min(255, lum[i] | 0)]++;
  let acc = 0, paper = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= qt * 0.9) { paper = Math.max(v, 1); break; } }

  let body = new Float32Array(N);
  for (let i = 0; i < N; i++) body[i] = seen[i] ? 0 : 1;
  const erode = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 1;
    for (let dy = -1; dy <= 1 && m; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = Math.min(H - 1, Math.max(0, y + dy)), xx = Math.min(W - 1, Math.max(0, x + dx));
      if (!body[yy * W + xx]) { m = 0; break; }
    }
    erode[y * W + x] = m;
  }
  body = erode;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < H && xx >= 0 && xx < W) { s += body[yy * W + xx]; n++; }
      }
      out[y * W + x] = s / n;
    }
    body = out;
  }

  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < N; i++) {
    const b = body[i];
    const shadow = seen[i] && !photo ? Math.min(0.55, Math.max(0, ((paper - lum[i]) / paper) * 1.6)) : 0;
    const a = Math.max(b, shadow);
    px[i * 4] = b * px[i * 4] + (1 - b) * 20;
    px[i * 4 + 1] = b * px[i * 4 + 1] + (1 - b) * 20;
    px[i * 4 + 2] = b * px[i * 4 + 2] + (1 - b) * 20;
    px[i * 4 + 3] = Math.round(a * 255);
    if (a > 0.03) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 <= x0 || y1 <= y0) return null;
  return sharp(px, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).png({ compressionLevel: 6 }).toBuffer();
}
