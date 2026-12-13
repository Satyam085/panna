/**
 * How well a query matches an entry, for the command palette. 0 = no match, higher is better:
 * whole label > label prefix > word prefix > inside the label > keyword prefix > inside keywords
 * > the query's letters in order ("cmprs" finds compress).
 */
export function matchScore(query: string, label: string, keywords = ''): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const l = label.toLowerCase();
  const shorter = (s: string) => -s.length / 1000; // ties go to the shorter label
  if (l === q) return 100;
  if (l.startsWith(q)) return 90 + shorter(l);
  if (l.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(q))) return 80 + shorter(l);
  if (l.includes(q)) return 70 + shorter(l);
  const k = keywords.toLowerCase();
  if (k.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(q))) return 60 + shorter(l);
  if (k.includes(q)) return 50 + shorter(l);
  let i = 0;
  for (const ch of l) if (ch === q[i]) i++;
  return i === q.length ? 30 + shorter(l) : 0;
}
