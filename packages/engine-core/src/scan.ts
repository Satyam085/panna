// scan: straighten a photographed page (perspective warp) and clean it up (filters).
import { detectQuad, FULL_FRAME, grayOf, type Quad, quadSize, squareToQuad } from '@panna/tool-sdk';

export type ScanFilter = 'original' | 'bw' | 'magic';
const ctx2d = (c: OffscreenCanvas) => c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;

/** A camera frame as a JPEG (encoded here, off the main thread). */
export async function photo(frame: ImageBitmap) {
  const c = new OffscreenCanvas(frame.width, frame.height);
  ctx2d(c).drawImage(frame, 0, 0);
  frame.close();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
}

/** The page outline in a still photo, or null. */
export async function findQuad(img: Blob): Promise<Quad | null> {
  const bmp = await createImageBitmap(img, { resizeWidth: 256, resizeQuality: 'medium' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  ctx2d(c).drawImage(bmp, 0, 0);
  bmp.close();
  return detectQuad(grayOf(ctx2d(c).getImageData(0, 0, c.width, c.height).data), c.width, c.height);
}

/** Sum of `v` over a (2r+1)² window around each pixel (clipped at the edges), via an integral image. */
function boxSums(v: ArrayLike<number>, w: number, h: number, r: number) {
  const W = w + 1;
  const sat = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += v[y * w + x] ?? 0;
      sat[(y + 1) * W + x + 1] = (sat[y * W + x + 1] ?? 0) + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const [y0, y1] = [Math.max(0, y - r), Math.min(h, y + r + 1)];
    for (let x = 0; x < w; x++) {
      const [x0, x1] = [Math.max(0, x - r), Math.min(w, x + r + 1)];
      out[y * w + x] = (sat[y1 * W + x1] ?? 0) - (sat[y0 * W + x1] ?? 0) - (sat[y1 * W + x0] ?? 0) + (sat[y0 * W + x0] ?? 0);
    }
  }
  return out;
}

function applyFilter(img: ImageData, f: ScanFilter) {
  if (f === 'original') return;
  const { data: d, width: w, height: h } = img;
  const gray = grayOf(d);
  const r = Math.max(8, Math.round(Math.min(w, h) / 24));
  const area = boxSums(new Uint8Array(w * h).fill(1), w, h, r);
  const sum = boxSums(gray, w, h, r);
  const mean = (i: number) => (sum[i] ?? 0) / (area[i] || 1);
  if (f === 'bw') {
    // adaptive threshold: ink is darker than its neighbourhood
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) d[j] = d[j + 1] = d[j + 2] = (gray[i] ?? 0) < mean(i) * 0.86 ? 0 : 255;
    return;
  }
  // "magic colour": estimate the paper's brightness from paper pixels only (ink would darken it
  // and leave halos), divide it out so the sheet turns evenly white, keep the ink's colour
  const isPaper = gray.map((g, i) => (g >= mean(i) * 0.9 ? 1 : 0));
  const paperSum = boxSums(
    gray.map((g, i) => (isPaper[i] ? g : 0)),
    w,
    h,
    r,
  );
  const paperN = boxSums(isPaper, w, h, r);
  // white balance: the paper's average colour becomes neutral
  const tint = [0, 0, 0, 0];
  for (let i = 0, j = 0; i < gray.length; i++, j += 4)
    if (isPaper[i]) for (let c = 0; c < 4; c++) tint[c] = (tint[c] ?? 0) + (c < 3 ? (d[j + c] ?? 0) : (gray[i] ?? 0));
  const gain = [0, 1, 2].map((c) => (tint[3] ?? 1) / Math.max(1, tint[c] ?? 1));
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    const bg = paperN[i] ? (paperSum[i] ?? 0) / (paperN[i] ?? 1) : mean(i);
    const k = 254 / Math.max(bg, 48); // paper lands on white after the contrast step below
    for (let c = 0; c < 3; c++) d[j + c] = Math.min(255, Math.max(0, ((d[j + c] ?? 0) * (gain[c] ?? 1) * k - 18) * 1.08));
  }
}

/** Cut the quad out of the photo, square it up, filter it. Returns a JPEG. */
export async function scanPage(img: Blob, quad: Quad | null, filter: ScanFilter, maxSide = 2400) {
  const bmp = await createImageBitmap(img); // honours EXIF orientation
  const [W, H] = [bmp.width, bmp.height];
  const src = new OffscreenCanvas(W, H);
  ctx2d(src).drawImage(bmp, 0, 0);
  bmp.close();
  const px = ctx2d(src).getImageData(0, 0, W, H).data;
  const q = (quad ?? FULL_FRAME).map((v, i) => v * (i % 2 ? H : W));
  const [w, h] = quadSize(q, maxSide);
  const map = squareToQuad(q);
  const out = new ImageData(w, h);
  const o = out.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [sx, sy] = map((x + 0.5) / w, (y + 0.5) / h);
      // bilinear sample, clamped to the photo
      const fx = Math.min(W - 1, Math.max(0, sx - 0.5));
      const fy = Math.min(H - 1, Math.max(0, sy - 0.5));
      const [x0, y0] = [Math.floor(fx), Math.floor(fy)];
      const [x1, y1] = [Math.min(W - 1, x0 + 1), Math.min(H - 1, y0 + 1)];
      const [ax, ay] = [fx - x0, fy - y0];
      const [i00, i10, i01, i11] = [(y0 * W + x0) * 4, (y0 * W + x1) * 4, (y1 * W + x0) * 4, (y1 * W + x1) * 4];
      const k = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = (px[i00 + c] ?? 0) * (1 - ax) + (px[i10 + c] ?? 0) * ax;
        const bot = (px[i01 + c] ?? 0) * (1 - ax) + (px[i11 + c] ?? 0) * ax;
        o[k + c] = top * (1 - ay) + bot * ay;
      }
      o[k + 3] = 255;
    }
  }
  applyFilter(out, filter);
  const c = new OffscreenCanvas(w, h);
  ctx2d(c).putImageData(out, 0, 0);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}
