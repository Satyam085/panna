import { describe, expect, test } from 'vitest';
import { everyN, indexesToSpec, parseRanges, rangeIndexes, scopePages } from '../../packages/tool-sdk/src/index.ts';

describe('parseRanges', () => {
  test('ranges, singles, open ends', () => {
    expect(parseRanges('1-3, 5,8-', 10)).toEqual([
      [1, 3],
      [5, 5],
      [8, 10],
    ]);
    expect(parseRanges('-3', 10)).toEqual([[1, 3]]);
    expect(parseRanges('2-99', 10)).toEqual([[2, 10]]); // end clamps
  });
  test.each(['0', '11', '3-1', 'abc', '', ' , ', '-'])('rejects %j', (s) => {
    expect(() => parseRanges(s, 10)).toThrow(RangeError);
  });
  test('indexes keep order and duplicates', () => {
    expect(rangeIndexes(parseRanges('3,1-2,3', 5))).toEqual([2, 0, 1, 2]);
  });
});

test('indexesToSpec compresses, sorts and dedupes', () => {
  expect(indexesToSpec([4, 0, 1, 2, 2])).toBe('1-3,5');
  expect(indexesToSpec([])).toBe('');
  expect(parseRanges(indexesToSpec([0, 2, 3, 9]), 10)).toEqual([
    [1, 1],
    [3, 4],
    [10, 10],
  ]);
});

test('scopePages: odd/even are 1-based page numbers', () => {
  expect(scopePages('odd', 5)).toEqual([0, 2, 4]);
  expect(scopePages('even', 5)).toEqual([1, 3]);
  expect(scopePages('range', 5, '2-3,3')).toEqual([1, 2]);
  expect(scopePages('all', 3)).toEqual([0, 1, 2]);
});

test('everyN', () => {
  expect(everyN(7, 3)).toEqual([
    [1, 3],
    [4, 6],
    [7, 7],
  ]);
  expect(everyN(2, 0)).toEqual([
    [1, 1],
    [2, 2],
  ]);
});
