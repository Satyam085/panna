import { describe, expect, it } from 'vitest';
import { detectQuad, quadSize, squareToQuad } from '../../packages/tool-sdk/src/scan.ts';

/** A dark frame with a bright quad (tl, tr, br, bl in px) painted by point-in-polygon. */
function frame(w: number, h: number, quad: number[]) {
  const g = new Uint8Array(w * h).fill(40);
  const pts = [0, 1, 2, 3].map((i) => [quad[2 * i] ?? 0, quad[2 * i + 1] ?? 0] as const);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let inside = true;
      for (let i = 0; i < 4; i++) {
        const [ax, ay] = pts[i] ?? [0, 0];
        const [bx, by] = pts[(i + 1) % 4] ?? [0, 0];
        if ((bx - ax) * (y + 0.5 - ay) - (by - ay) * (x + 0.5 - ax) < 0) inside = false;
      }
      if (inside) g[y * w + x] = 225;
    }
  // some "text" inside and a bright speck outside, which must not win
  for (let x = 70; x < 110; x++) g[60 * w + x] = 20;
  g[5 * w + 5] = 255;
  return g;
}

describe('scan geometry', () => {
  it('finds a tilted sheet on a dark desk', () => {
    const [w, h] = [200, 150];
    const truth = [40, 20, 170, 32, 160, 140, 30, 128];
    const q = detectQuad(frame(w, h, truth), w, h);
    expect(q).not.toBeNull();
    for (const [i, v] of (q ?? []).entries()) expect(Math.abs(v * (i % 2 ? h : w) - (truth[i] ?? 0))).toBeLessThan(3);
  });

  it('gives up on an empty frame and on paper filling the whole frame', () => {
    expect(detectQuad(new Uint8Array(100 * 80).fill(50), 100, 80)).toBeNull();
    expect(detectQuad(frame(100, 80, [-5, -5, 105, -5, 105, 85, -5, 85]), 100, 80)).toBeNull();
  });

  it('maps the unit square onto the quad', () => {
    const q = [10, 10, 110, 20, 100, 160, 5, 150];
    const m = squareToQuad(q);
    for (const [i, [u, v]] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].entries()) {
      const [x, y] = m(u ?? 0, v ?? 0);
      expect(x).toBeCloseTo(q[2 * i] ?? 0, 6);
      expect(y).toBeCloseTo(q[2 * i + 1] ?? 0, 6);
    }
    expect(squareToQuad([0, 0, 10, 0, 10, 20, 0, 20])(0.5, 0.5)).toEqual([5, 10]); // rectangles stay affine
  });

  it('sizes the output from the longer sides, capped', () => {
    expect(quadSize([0, 0, 100, 0, 100, 200, 0, 190], 1000)).toEqual([100, 200]);
    expect(quadSize([0, 0, 1000, 0, 1000, 2000, 0, 2000], 500)).toEqual([250, 500]);
  });
});
