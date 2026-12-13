import { describe, expect, it } from 'vitest';
import { matchScore } from '../../packages/tool-sdk/src/search.ts';

const rank = (q: string, entries: [string, string?][]) =>
  entries
    .map(([l, k]) => ({ l, s: matchScore(q, l, k) }))
    .filter((e) => e.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((e) => e.l);

const tools: [string, string?][] = [
  ['compress', 'shrink reduce size'],
  ['compare', 'diff'],
  ['page numbers', 'number footer'],
  ['pdf to images', 'png jpg export'],
  ['protect', 'password encrypt'],
  ['scrub metadata', 'privacy clean'],
  ['metadata', 'properties author'],
];

describe('matchScore', () => {
  it('puts label prefixes first, shorter ones ahead', () => expect(rank('com', tools)).toEqual(['compare', 'compress']));
  it('finds word starts inside a label', () => expect(rank('numb', tools)[0]).toBe('page numbers'));
  it('ranks an exact label over a longer one containing it', () => expect(rank('metadata', tools)).toEqual(['metadata', 'scrub metadata']));
  it('falls back to keywords', () => expect(rank('password', tools)).toEqual(['protect']));
  it('forgives missing letters', () => expect(rank('cmprs', tools)).toEqual(['compress']));
  it('matches nothing for nonsense', () => expect(rank('zzz', tools)).toEqual([]));
  it('matches everything for an empty query', () => expect(rank('  ', tools)).toHaveLength(tools.length));
});
