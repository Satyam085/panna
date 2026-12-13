import { describe, expect, test } from 'vitest';
import {
  commit,
  duplicateSel,
  type History,
  type Item,
  insertionPoint,
  moveGrabbed,
  moveTo,
  pagesOf,
  redo,
  removeSel,
  rotateSel,
  shift,
  undo,
} from '../../apps/web/src/tools/organize-model.ts';

const order = (items: Item[]) => items.map((i) => ('file' in i ? `${i.file}${i.index + 1}` : 'blank'));
const keysAt = (items: Item[], ...at: number[]) => new Set(at.map((i) => (items[i] as Item).key));

describe('moves', () => {
  const base = pagesOf('a', 5); // a1..a5
  test('moveTo keeps the selection together at the insertion point', () => {
    expect(order(moveTo(base, keysAt(base, 0, 2), 4))).toEqual(['a2', 'a4', 'a1', 'a3', 'a5']);
    expect(order(moveTo(base, keysAt(base, 4), 0))).toEqual(['a5', 'a1', 'a2', 'a3', 'a4']);
    expect(order(moveTo(base, keysAt(base, 1), 5))).toEqual(['a1', 'a3', 'a4', 'a5', 'a2']);
  });
  test('a drag puts the grabbed page in the slot under the pointer; its selection travels with it', () => {
    const [a1, , , , a5] = base as [Item, Item, Item, Item, Item];
    expect(order(moveGrabbed(base, keysAt(base, 0), a1.key, 3))).toEqual(['a2', 'a3', 'a4', 'a1', 'a5']);
    expect(order(moveGrabbed(base, keysAt(base, 4), a5.key, 1))).toEqual(['a1', 'a5', 'a2', 'a3', 'a4']);
    // a1 and a3 selected, a3 grabbed: a1 rides just before it, and the slot clamps at the ends
    const sel = keysAt(base, 0, 2);
    const a3 = (base[2] as Item).key;
    expect(order(moveGrabbed(base, sel, a3, 4))).toEqual(['a2', 'a4', 'a5', 'a1', 'a3']);
    expect(order(moveGrabbed(base, sel, a3, 0))).toEqual(['a1', 'a3', 'a2', 'a4', 'a5']);
    expect(order(moveGrabbed(base, sel, a3, 2))).toEqual(['a2', 'a1', 'a3', 'a4', 'a5']);
  });
  test('shift nudges by one and stops at the ends', () => {
    expect(order(shift(base, keysAt(base, 1, 2), 1))).toEqual(['a1', 'a4', 'a2', 'a3', 'a5']);
    expect(order(shift(base, keysAt(base, 1), -1))).toEqual(['a2', 'a1', 'a3', 'a4', 'a5']);
    expect(shift(base, keysAt(base, 0), -1)).toBe(base);
    expect(shift(base, keysAt(base, 4), 1)).toBe(base);
  });
});

test('rotate wraps both ways, remove and duplicate act on the selection', () => {
  const base = pagesOf('a', 3);
  const sel = keysAt(base, 1);
  expect(rotateSel(base, sel, -90).map((i) => i.rotate)).toEqual([0, 270, 0]);
  expect(rotateSel(rotateSel(base, sel, 270), sel, 180).map((i) => i.rotate)).toEqual([0, 90, 0]);
  expect(order(removeSel(base, sel))).toEqual(['a1', 'a3']);
  const dup = duplicateSel(base, sel);
  expect(order(dup)).toEqual(['a1', 'a2', 'a2', 'a3']);
  expect(new Set(dup.map((i) => i.key)).size).toBe(4); // copies get their own keys
  expect(insertionPoint(base, sel)).toBe(2);
  expect(insertionPoint(base, new Set())).toBe(3);
});

test('history: undo/redo, new edits drop the future, unchanged edits are no-ops', () => {
  const a = pagesOf('a', 2);
  let h: History = { items: a, past: [], future: [] };
  expect(commit(h, a)).toBe(h);
  h = commit(h, removeSel(a, keysAt(a, 0)));
  h = commit(h, rotateSel(h.items, keysAt(h.items, 0), 90));
  expect(order(undo(h).items)).toEqual(['a2']);
  expect(order(undo(undo(h)).items)).toEqual(['a1', 'a2']);
  expect(redo(undo(h)).items).toBe(h.items);
  const branched = commit(undo(h), a);
  expect(branched.future).toEqual([]);
  let long: History = { items: a, past: [], future: [] };
  for (let i = 0; i < 150; i++) long = commit(long, rotateSel(long.items, keysAt(long.items, 0), 90));
  expect(long.past).toHaveLength(100);
});
