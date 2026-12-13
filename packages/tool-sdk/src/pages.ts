/** 1-based inclusive page range. */
export type PageRange = [start: number, end: number];

/**
 * Parse "1-3,5,8-" into ranges. "-3" means 1-3, "8-" means 8 to the last page.
 * Ends past the last page are clamped; a start past it is an error.
 */
export function parseRanges(spec: string, total: number): PageRange[] {
  const out: PageRange[] = [];
  for (const raw of spec.split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(\d*)\s*(-)?\s*(\d*)$/.exec(part);
    if (!m || (!m[1] && !m[3])) throw new RangeError(`can't read "${part}"`);
    const start = m[1] ? Number(m[1]) : 1;
    const end = m[2] ? (m[3] ? Number(m[3]) : total) : start;
    if (start < 1 || start > total) throw new RangeError(`page ${start} doesn't exist (1–${total})`);
    if (end < start) throw new RangeError(`"${part}" runs backwards`);
    out.push([start, Math.min(end, total)]);
  }
  if (!out.length) throw new RangeError('no pages given');
  return out;
}

/** Ranges → 0-based page indexes, in the order given (duplicates kept). */
export const rangeIndexes = (ranges: PageRange[]) => ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));

/** Compress 0-based indexes back into a spec string: [0,1,2,4] → "1-3,5". */
export function indexesToSpec(indexes: number[]): string {
  const s = [...new Set(indexes)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === (s[j] ?? 0) + 1) j++;
    const a = (s[i] ?? 0) + 1;
    const b = (s[j] ?? 0) + 1;
    parts.push(a === b ? `${a}` : `${a}-${b}`);
    i = j + 1;
  }
  return parts.join(',');
}

export type PageScope = 'all' | 'odd' | 'even' | 'range';

/** Which 0-based pages a "scope" picks. `range` uses the spec string. */
export function scopePages(scope: PageScope, total: number, spec = ''): number[] {
  const all = Array.from({ length: total }, (_, i) => i);
  if (scope === 'odd') return all.filter((i) => i % 2 === 0);
  if (scope === 'even') return all.filter((i) => i % 2 === 1);
  if (scope === 'range') return [...new Set(rangeIndexes(parseRanges(spec, total)))];
  return all;
}

/** Split points for "every N pages". */
export function everyN(total: number, n: number): PageRange[] {
  const k = Math.max(1, Math.floor(n) || 1);
  return Array.from({ length: Math.ceil(total / k) }, (_, i) => [i * k + 1, Math.min(total, (i + 1) * k)]);
}
