// Lifts a picture drawn on white off its background, in the browser (no paid service).
// The white backdrop becomes transparent; the grey floor shadow under the subject becomes a soft
// see-through shadow, so the cutout sits naturally on any slide colour.

async function bitmap(src: string) {
  return createImageBitmap(await (await fetch(src)).blob());
}

/**
 * photo: true for real-looking people and things. Skin highlights and white clothes are close to the
 * backdrop colour, so only pixels almost as bright as the backdrop count, there is no floor shadow,
 * and big white pockets enclosed by the body (between an arm and the waist) are removed too.
 */
export async function cutout(src: string, o: { photo?: boolean; holes?: boolean } = {}): Promise<string> {
  const photo = !!o.photo;
  const img = await bitmap(src);
  const W = img.width, H = img.height, N = W * H;
  const cv = new OffscreenCanvas(W, H);
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  cx.drawImage(img, 0, 0);
  const id = cx.getImageData(0, 0, W, H);
  const px = id.data;

  // 1. neutral, light pixels (white backdrop and grey shadow) joined to the border = background
  const lum = new Float32Array(N);
  const chroma = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    lum[i] = (r + g + b) / 3;
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  // backdrop brightness from the border (median)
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
  if (qt < N * 0.05) return src; // no clear backdrop: keep the picture as it is

  // photos of people: white gaps enclosed by the body (between an arm and the waist) are backdrop too.
  // Only big, very white pockets count, so eye whites, teeth and highlights stay.
  let holeArea = 0;
  if (o.holes ?? true) {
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
      const keep = t < N * (photo ? 0.002 : 0.004); // small pockets (eye whites, teeth, highlights) stay
      if (!keep) holeArea += t;
      for (let k = 0; k < t; k++) seen[comp[k]] = keep ? 3 : 1;
    }
    for (let i = 0; i < N; i++) if (seen[i] === 3) seen[i] = 0;
    qt = 0;
    for (let i = 0; i < N; i++) if (seen[i]) qt++;
  }

  // A photo that cannot be cut out cleanly stays a whole picture (a white gown on a white backdrop,
  // a grey wall instead of a clean backdrop): a cutout full of holes or scraps looks broken.
  if (photo) {
    let subject = 0, pale = 0;
    for (let i = 0; i < N; i++) if (!seen[i]) { subject++; if (lum[i] > backdrop - 45 && chroma[i] < 24) pale++; }
    let edge = 0, edgeN = 0;
    const top = Math.round(H * 0.7);
    for (let x = 0; x < W; x += 2) { edgeN++; if (!seen[x]) edge++; }
    for (let y = 0; y < top; y += 2) { edgeN += 2; if (!seen[y * W]) edge++; if (!seen[y * W + W - 1]) edge++; }
    if (pale > subject * 0.2 || holeArea > subject * 0.03 || edge > edgeN * 0.12) return src;
  }

  // 2. paper brightness (90th percentile of the backdrop)
  const hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) if (seen[i]) hist[Math.min(255, lum[i] | 0)]++;
  let acc = 0, paper = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= qt * 0.9) { paper = Math.max(v, 1); break; } }

  // 3. subject mask: shrink 1px (kills the white fringe), then soften the edge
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

  // 4. compose: subject colour where the mask is, a soft dark shadow where the backdrop was darker than paper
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
  cx.putImageData(id, 0, 0);
  if (x1 <= x0 || y1 <= y0) return src;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const crop = new OffscreenCanvas(cw, ch);
  crop.getContext('2d')!.drawImage(cv, x0, y0, cw, ch, 0, 0, cw, ch);
  return blobToDataURL(await crop.convertToBlob({ type: 'image/png' }));
}

/** A small JPEG copy (under 512px) to show the picture model what a character looks like. */
export async function shrink(src: string, max = 496, type = 'image/jpeg'): Promise<string> {
  const img = await bitmap(src);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const cv = new OffscreenCanvas(Math.round(img.width * k), Math.round(img.height * k));
  const cx = cv.getContext('2d')!;
  cx.fillStyle = '#fff';
  cx.fillRect(0, 0, cv.width, cv.height);
  cx.drawImage(img, 0, 0, cv.width, cv.height);
  return blobToDataURL(await cv.convertToBlob({ type, quality: 0.9 }));
}

export function blobToDataURL(b: Blob): Promise<string> {
  return new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = fail; r.readAsDataURL(b); });
}
