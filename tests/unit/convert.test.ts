import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFContext, PDFDict, PDFName, PDFNumber } from 'pdf-lib';
import { expect, test } from 'vitest';
import { jpegOrientation, unpredict } from '../../packages/engine-core/src/ops/convert.ts';
import { OUT, withOrientation } from '../corpus/generate.ts';

test('jpegOrientation reads the EXIF tag (and 1 when absent)', () => {
  const jpg = new Uint8Array(readFileSync(join(OUT, 'photo.jpg')));
  expect(jpegOrientation(jpg)).toBe(1);
  for (const o of [3, 6, 8]) expect(jpegOrientation(withOrientation(jpg, o))).toBe(o);
  expect(jpegOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
});

const parms = (p: Record<string, number>) => {
  const d = PDFDict.withContext(PDFContext.create());
  for (const [k, v] of Object.entries(p)) d.set(PDFName.of(k), PDFNumber.of(v));
  return d;
};

test('unpredict: PNG filters (sub, up, average, paeth) round-trip', () => {
  // 2 rows × 3 RGB-ish 1-channel columns; encode with each PNG filter type by hand
  const rows = [
    [10, 20, 30],
    [15, 15, 40],
  ];
  const enc = (type: number, r: number, i: number) => {
    const raw = rows[r]?.[i] as number;
    const a = i > 0 ? (rows[r]?.[i - 1] as number) : 0;
    const b = r > 0 ? (rows[r - 1]?.[i] as number) : 0;
    const c = r > 0 && i > 0 ? (rows[r - 1]?.[i - 1] as number) : 0;
    const p = a + b - c;
    const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
    return (raw - ([0, a, b, (a + b) >> 1, paeth][type] ?? 0)) & 255;
  };
  for (const type of [0, 1, 2, 3, 4]) {
    const data = new Uint8Array(rows.flatMap((row, r) => [type, ...row.map((_, i) => enc(type, r, i))]));
    expect([...unpredict(data, parms({ Predictor: 15, Columns: 3 }))]).toEqual(rows.flat());
  }
});

test('unpredict: TIFF predictor 2 and pass-through', () => {
  const data = new Uint8Array([10, 5, 5, 1, 1, 1]); // 2 rows × 3 cols, 1 colour
  expect([...unpredict(data, parms({ Predictor: 2, Columns: 3 }))]).toEqual([10, 15, 20, 1, 2, 3]);
  expect(unpredict(data, undefined)).toBe(data);
  expect(unpredict(data, parms({ Predictor: 1 }))).toBe(data);
});
