import { describe, expect, it } from 'vitest';
import { diff } from '../../packages/tool-sdk/src/diff.ts';

/** Rebuild both sides from the runs and count edits. */
function replay<T>(a: T[], b: T[]) {
  const runs = diff(a, b);
  if (!runs) throw new Error('no diff');
  const ra: T[] = [];
  const rb: T[] = [];
  let edits = 0;
  for (const r of runs) {
    if (r.op !== '+') ra.push(...a.slice(r.a, r.a + r.n));
    if (r.op !== '-') rb.push(...b.slice(r.b, r.b + r.n));
    if (r.op === '=') expect(a.slice(r.a, r.a + r.n)).toEqual(b.slice(r.b, r.b + r.n));
    else edits += r.n;
  }
  expect(ra).toEqual(a);
  expect(rb).toEqual(b);
  return { runs, edits };
}

// classic LCS length, to check the edit count is minimal
function lcs<T>(a: T[], b: T[]) {
  const w = b.length + 1;
  const t = new Int32Array((a.length + 1) * w);
  const at = (i: number, j: number) => t[i * w + j] ?? 0;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) t[i * w + j] = a[i - 1] === b[j - 1] ? at(i - 1, j - 1) + 1 : Math.max(at(i - 1, j), at(i, j - 1));
  return at(a.length, b.length);
}

describe('diff', () => {
  it('finds a one-word change', () => {
    const { runs } = replay('the quick brown fox'.split(' '), 'the quick red fox'.split(' '));
    expect(runs.filter((r) => r.op !== '=')).toEqual([
      { op: '-', a: 2, b: 2, n: 1 },
      { op: '+', a: 3, b: 2, n: 1 },
    ]);
  });

  it('handles empty and identical inputs', () => {
    expect(diff([], [])).toEqual([]);
    expect(diff(['a'], ['a'])).toEqual([{ op: '=', a: 0, b: 0, n: 1 }]);
    expect(replay([], ['a', 'b']).edits).toBe(2);
    expect(replay(['a', 'b'], []).edits).toBe(2);
  });

  it('is minimal and consistent on random input', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let t = 0; t < 300; t++) {
      const a = Array.from({ length: Math.floor(rnd() * 30) }, () => 'abcd'[Math.floor(rnd() * 4)] as string);
      const b = Array.from({ length: Math.floor(rnd() * 30) }, () => 'abcd'[Math.floor(rnd() * 4)] as string);
      expect(replay(a, b).edits).toBe(a.length + b.length - 2 * lcs(a, b));
    }
  });

  it('gives up past maxEdits', () => {
    expect(diff(['a', 'b', 'c'], ['x', 'y', 'z'], 2)).toBeNull();
  });
});
