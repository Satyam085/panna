/** A page outline in a photo: tl, tr, br, bl as [x, y] fractions of the photo. */
export type Quad = [number, number, number, number, number, number, number, number];
export const FULL_FRAME: Quad = [0, 0, 1, 0, 1, 1, 0, 1];

/** Luma of RGBA pixels. */
export function grayOf(rgba: Uint8ClampedArray): Uint8Array {
  const g = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = ((rgba[j] ?? 0) * 77 + (rgba[j + 1] ?? 0) * 150 + (rgba[j + 2] ?? 0) * 29) >> 8;
  return g;
}

function otsu(gray: Uint8Array) {
  const hist = new Float64Array(256);
  for (const v of gray) hist[v] = (hist[v] ?? 0) + 1;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * (hist[i] ?? 0);
  let [sumB, wB, best, t] = [0, 0, -1, 127];
  for (let i = 0; i < 256; i++) {
    const n = hist[i] ?? 0;
    wB += n;
    const wF = gray.length - wB;
    if (!wB || !wF) continue;
    sumB += i * n;
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) [best, t] = [between, i];
  }
  return t;
}

/**
 * Find a sheet of paper in a small grey frame: the biggest region brighter than the Otsu
 * threshold that doesn't fill the whole frame, cornered by its extreme points along x±y
 * (the corner rule jscanify uses on OpenCV contours, without the 10 MB of OpenCV).
 * ponytail: assumes paper lighter than what it lies on; on a white desk it finds nothing and the
 * user drags the corners. An edge-based detector is the upgrade if that proves common.
 */
export function detectQuad(gray: Uint8Array, w: number, h: number): Quad | null {
  const t = otsu(gray);
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let best: { n: number; c: number[] } | null = null;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || (gray[s] ?? 0) <= t) continue;
    seen[s] = 1;
    let top = 0;
    stack[top++] = s;
    let n = 0;
    let edges = 0;
    // [min x+y, max x-y, max x+y, min x-y] → tl, tr, br, bl
    const ext = [Infinity, -Infinity, -Infinity, Infinity];
    const at = [s, s, s, s];
    while (top) {
      const p = stack[--top] ?? 0;
      const x = p % w;
      const y = (p - x) / w;
      n++;
      if (x === 0) edges |= 1;
      if (x === w - 1) edges |= 2;
      if (y === 0) edges |= 4;
      if (y === h - 1) edges |= 8;
      const [sp, sm] = [x + y, x - y];
      if (sp < (ext[0] ?? 0)) [ext[0], at[0]] = [sp, p];
      if (sm > (ext[1] ?? 0)) [ext[1], at[1]] = [sm, p];
      if (sp > (ext[2] ?? 0)) [ext[2], at[2]] = [sp, p];
      if (sm < (ext[3] ?? 0)) [ext[3], at[3]] = [sm, p];
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= w * h || seen[q] || (gray[q] ?? 0) <= t) continue;
        seen[q] = 1;
        stack[top++] = q;
      }
    }
    if (edges !== 15 && (!best || n > best.n)) best = { n, c: at };
  }
  if (!best || best.n < 0.12 * w * h) return null;
  return best.c.flatMap((p) => [((p % w) + 0.5) / w, (Math.floor(p / w) + 0.5) / h]) as Quad;
}

/** Projective map from the unit square (u, v) to a quad in pixels (Heckbert's square-to-quad). */
export function squareToQuad(q: readonly number[]) {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0] = q;
  const [dx1, dx2, dx3] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3];
  const [dy1, dy2, dy3] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  const [a, b, c, d, e, f] = [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0];
  return (u: number, v: number): [number, number] => {
    const z = g * u + h * v + 1;
    return [(a * u + b * v + c) / z, (d * u + e * v + f) / z];
  };
}

/** Output size for a quad in pixels: its longer opposite sides, scaled so the long side ≤ max. */
export function quadSize(q: readonly number[], max: number): [number, number] {
  const len = (i: number, j: number) => Math.hypot((q[2 * j] ?? 0) - (q[2 * i] ?? 0), (q[2 * j + 1] ?? 0) - (q[2 * i + 1] ?? 0));
  const w = Math.max(len(0, 1), len(3, 2));
  const h = Math.max(len(0, 3), len(1, 2));
  const k = Math.min(1, max / Math.max(w, h, 1));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}
