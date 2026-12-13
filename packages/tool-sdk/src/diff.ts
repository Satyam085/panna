/** A run of the edit script: `=` kept, `-` only in a, `+` only in b. `a`/`b` are start indexes. */
export interface DiffRun {
  op: '=' | '-' | '+';
  a: number;
  b: number;
  n: number;
}

/**
 * Myers' O(ND) diff of two sequences (words, lines). Returns runs covering both in order, or
 * null when more than `maxEdits` insertions + deletions would be needed.
 * ponytail: keeps every V row, O(D²) memory; maxEdits bounds it (3000 ≈ 36 MB). Linear-space
 * middle-snake splitting is the upgrade if wildly different files must diff in full.
 */
export function diff<T>(a: readonly T[], b: readonly T[], maxEdits = 3000): DiffRun[] | null {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const n = a.length - s - e;
  const m = b.length - s - e;
  const trace: Int32Array[] = []; // trace[d][k + d] = furthest x on diagonal k after d edits
  let end = -1;
  for (let d = 0; d <= Math.min(n + m, maxEdits) && end < 0; d++) {
    const prev = trace[d - 1] ?? new Int32Array(1);
    const cur = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (prev[k + d - 2] ?? 0) < (prev[k + d] ?? 0));
      let x = d === 0 ? 0 : down ? (prev[k + d] ?? 0) : (prev[k + d - 2] ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[s + x] === b[s + y]) {
        x++;
        y++;
      }
      cur[k + d] = x;
      if (x >= n && y >= m) {
        end = d;
        break;
      }
    }
    trace.push(cur);
  }
  if (end < 0) return null;

  const rev: DiffRun[] = [];
  const push = (op: DiffRun['op'], x: number, y: number, len: number) => len > 0 && rev.push({ op, a: s + x, b: s + y, n: len });
  let x = n;
  let y = m;
  for (let d = end; d > 0; d--) {
    const prev = trace[d - 1] as Int32Array;
    const k = x - y;
    const down = k === -d || (k !== d && (prev[k + d - 2] ?? 0) < (prev[k + d] ?? 0));
    const px = (down ? prev[k + d] : prev[k + d - 2]) ?? 0;
    const py = px - (down ? k + 1 : k - 1);
    const [sx, sy] = down ? [px, py + 1] : [px + 1, py];
    push('=', sx, sy, x - sx);
    push(down ? '+' : '-', px, py, 1);
    x = px;
    y = py;
  }
  push('=', 0, 0, x);

  const runs: DiffRun[] = s ? [{ op: '=', a: 0, b: 0, n: s }] : [];
  for (const r of rev.reverse()) {
    const last = runs.at(-1);
    if (last && last.op === r.op && last.a + (r.op === '+' ? 0 : last.n) === r.a && last.b + (r.op === '-' ? 0 : last.n) === r.b)
      last.n += r.n;
    else runs.push(r);
  }
  if (e) {
    const last = runs.at(-1);
    if (last?.op === '=') last.n += e;
    else runs.push({ op: '=', a: a.length - e, b: b.length - e, n: e });
  }
  return runs;
}
