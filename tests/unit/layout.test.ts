import { expect, test } from 'vitest';
import { bookletOrder, GRIDS } from '../../packages/engine-core/src/ops/layout.ts';

test('booklet order: saddle stitch, padded to a multiple of 4', () => {
  expect(bookletOrder(8)).toEqual([
    [7, 0],
    [1, 6],
    [5, 2],
    [3, 4],
  ]);
  expect(bookletOrder(3)).toEqual([
    [3, 0], // 3 is the padding blank
    [1, 2],
  ]);
  // every page appears exactly once
  expect(
    bookletOrder(12)
      .flat()
      .sort((a, b) => a - b),
  ).toEqual(Array.from({ length: 12 }, (_, i) => i));
});

test('n-up grids hold exactly n pages', () => {
  for (const [n, [cols, rows]] of Object.entries(GRIDS)) expect(cols * rows).toBe(Number(n));
});
