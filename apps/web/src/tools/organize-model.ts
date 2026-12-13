// Pure page-list edits for the organize canvas. Every edit returns a new list (undo = keep the old one).
export type Item =
  | { key: string; file: string; index: number; rotate: number }
  | { key: string; blank: [w: number, h: number]; rotate: number };

let seq = 0;
export const newKey = () => `p${++seq}`;

export const pagesOf = (file: string, count: number): Item[] =>
  Array.from({ length: count }, (_, index) => ({ key: newKey(), file, index, rotate: 0 }));

/** Move the selected items so they start at insertion point `target` (0…length, in the current list). */
/** Drag preview: the pages in `keys` travel together, in order, so that `grabbed` sits at index `slot`. */
export function moveGrabbed(items: Item[], keys: Set<string>, grabbed: string, slot: number): Item[] {
  const moving = items.filter((i) => keys.has(i.key));
  const rest = items.filter((i) => !keys.has(i.key));
  const at = Math.max(0, Math.min(rest.length, slot - moving.findIndex((i) => i.key === grabbed)));
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

export function moveTo(items: Item[], keys: Set<string>, target: number): Item[] {
  const moving = items.filter((i) => keys.has(i.key));
  const rest = items.filter((i) => !keys.has(i.key));
  const at = items.slice(0, target).filter((i) => !keys.has(i.key)).length;
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** Nudge the selection one place left (-1) or right (+1). */
export function shift(items: Item[], keys: Set<string>, dir: -1 | 1): Item[] {
  const idx = items.flatMap((it, i) => (keys.has(it.key) ? [i] : []));
  if (!idx.length) return items;
  const first = idx[0] as number;
  const last = idx.at(-1) as number;
  if (dir < 0) return first === 0 ? items : moveTo(items, keys, first - 1);
  return last === items.length - 1 ? items : moveTo(items, keys, last + 2);
}

export const rotateSel = (items: Item[], keys: Set<string>, deg: number): Item[] =>
  items.map((i) => (keys.has(i.key) ? { ...i, rotate: (((i.rotate + deg) % 360) + 360) % 360 } : i));

export const removeSel = (items: Item[], keys: Set<string>) => items.filter((i) => !keys.has(i.key));

export const duplicateSel = (items: Item[], keys: Set<string>): Item[] =>
  items.flatMap((i) => (keys.has(i.key) ? [i, { ...i, key: newKey() }] : [i]));

export const insertAt = (items: Item[], at: number, add: Item[]) => [...items.slice(0, at), ...add, ...items.slice(at)];

/** Where inserts go: after the last selected page, else at the end. */
export function insertionPoint(items: Item[], keys: Set<string>) {
  for (let i = items.length - 1; i >= 0; i--) if (keys.has((items[i] as Item).key)) return i + 1;
  return items.length;
}

export interface History {
  items: Item[];
  past: Item[][];
  future: Item[][];
}
const LIMIT = 100;
export const commit = (h: History, next: Item[]): History =>
  next === h.items ? h : { items: next, past: [...h.past, h.items].slice(-LIMIT), future: [] };
export const undo = (h: History): History =>
  h.past.length ? { items: h.past.at(-1) as Item[], past: h.past.slice(0, -1), future: [h.items, ...h.future] } : h;
export const redo = (h: History): History =>
  h.future.length ? { items: h.future[0] as Item[], past: [...h.past, h.items], future: h.future.slice(1) } : h;
