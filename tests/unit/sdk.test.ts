import { expect, test } from 'vitest';
import { applyTemplate, baseName, formatBytes, gridPoint, safeFileName, tileCentres } from '../../packages/tool-sdk/src/index.ts';

test('applyTemplate leaves unknown keys alone', () => {
  expect(applyTemplate('{name}_{range}_{x}', { name: 'deck', range: '2-3' })).toBe('deck_2-3_{x}');
});

test('safeFileName strips characters no OS allows', () => {
  expect(safeFileName('a/b:c*?"<>|.pdf')).toBe('a_b_c_.pdf');
  expect(safeFileName('tab\there')).toBe('tab_here');
  expect(safeFileName('   ')).toBe('file');
  expect(safeFileName('x'.repeat(300))).toHaveLength(200);
});

test('baseName drops only the last extension', () => {
  expect(baseName('report.final.pdf')).toBe('report.final');
  expect(baseName('.hidden')).toBe('');
  expect(baseName('noext')).toBe('noext');
});

test('formatBytes', () => {
  expect(formatBytes(0)).toBe('0 B');
  expect(formatBytes(1023)).toBe('1023 B');
  expect(formatBytes(1536)).toBe('1.5 KB');
  expect(formatBytes(12.4 * 1024 * 1024)).toBe('12.4 MB');
});

test('gridPoint centres the box inside the margins (origin bottom-left)', () => {
  // 100×50 box on a 600×800 page, 20pt margin
  expect(gridPoint('tl', 600, 800, 100, 50, 20)).toEqual({ cx: 70, cy: 755 });
  expect(gridPoint('br', 600, 800, 100, 50, 20)).toEqual({ cx: 530, cy: 45 });
  expect(gridPoint('cc', 600, 800, 100, 50, 20)).toEqual({ cx: 300, cy: 400 });
});

test('tileCentres covers every corner of the page', () => {
  const pts = tileCentres(200, 100, 600, 800);
  for (const [x, y] of [
    [0, 0],
    [600, 0],
    [0, 800],
    [600, 800],
  ] as const)
    expect(pts.some((p) => Math.abs(p.cx - x) < 320 && Math.abs(p.cy - y) < 220)).toBe(true);
});
