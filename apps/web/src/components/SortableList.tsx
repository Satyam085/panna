// Vertical reorderable list: drag the grip (mouse, pen, or touch), or focus the grip and use ↑/↓.
// The dragged row follows the pointer and the others slide aside (FLIP), so the gap shows where it
// lands; release and it glides in, Escape puts it back. Moves are announced in a polite live region.
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useFlip } from './flip.ts';
import { Icon } from './ui.tsx';

export function SortableList<T>({
  items,
  keyOf,
  nameOf,
  render,
  onMove,
}: {
  items: T[];
  keyOf(item: T): string;
  nameOf(item: T): string;
  render(item: T, index: number): ReactNode;
  onMove(from: number, to: number): void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const flip = useFlip(listRef, 220);
  const [drag, setDrag] = useState<{ from: number; to: number; pointer: number } | null>(null);
  /** the pointer now, and where on the row it holds it */
  const hold = useRef({ cy: 0, gy: 0 });
  const [said, say] = useState('');
  const shown = drag ? moved(items, drag.from, drag.to) : items;
  const dragged = drag && items[drag.from] !== undefined ? keyOf(items[drag.from] as T) : null;
  const rowOf = (key: string) => listRef.current?.querySelector<HTMLElement>(`:scope > [data-key="${CSS.escape(key)}"]`);

  // keep the dragged row under the pointer, also right after its slot changed
  useLayoutEffect(() => {
    const row = dragged && rowOf(dragged);
    const list = listRef.current;
    if (row && list) row.style.translate = `0 ${hold.current.cy - hold.current.gy - list.getBoundingClientRect().top - row.offsetTop}px`;
  });

  /** the dragged row's new index: how many other rows have their middle above the pointer (layout, not paint) */
  const slotFor = (clientY: number) => {
    const list = listRef.current;
    if (!list) return 0;
    const py = clientY - list.getBoundingClientRect().top;
    let n = 0;
    for (const el of list.children as HTMLCollectionOf<HTMLElement>)
      if (el.dataset.key !== dragged && el.offsetTop + el.offsetHeight / 2 < py) n++;
    return n;
  };

  const commit = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    onMove(from, to);
    const it = items[from];
    if (it) say(`${nameOf(it)} moved to position ${to + 1} of ${items.length}`);
  };

  const drop = (cancelled: boolean) => {
    if (!drag || !dragged) return;
    flip.capture([dragged]); // from where the row hangs under the pointer
    const row = rowOf(dragged);
    if (row) row.style.translate = '';
    setDrag(null);
    if (cancelled) say('move cancelled');
    else commit(drag.from, drag.to);
  };

  return (
    <>
      {/* pointer handlers live on the list: React moves the dragged row's node, which would drop a capture held by its grip */}
      <ol
        ref={listRef}
        className="pn-files pn-sortable"
        onPointerDown={(e) => {
          const grip = (e.target as Element).closest<HTMLElement>('.pn-grip');
          const row = grip?.closest('li');
          const from = items.findIndex((it) => keyOf(it) === row?.dataset.key);
          if (e.button !== 0 || drag || !grip || !row || from < 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          grip.focus(); // so Escape reaches it in every browser
          hold.current = { cy: e.clientY, gy: e.clientY - e.currentTarget.getBoundingClientRect().top - row.offsetTop };
          setDrag({ from, to: from, pointer: e.pointerId });
        }}
        onPointerMove={(e) => {
          if (drag?.pointer !== e.pointerId) return;
          hold.current.cy = e.clientY;
          const to = slotFor(e.clientY);
          if (to === drag.to) {
            const row = dragged && rowOf(dragged);
            if (row)
              row.style.translate = `0 ${e.clientY - hold.current.gy - e.currentTarget.getBoundingClientRect().top - row.offsetTop}px`;
            return;
          }
          flip.capture();
          setDrag({ ...drag, to });
        }}
        onPointerUp={(e) => drag?.pointer === e.pointerId && drop(false)}
        onPointerCancel={(e) => drag?.pointer === e.pointerId && drop(true)}
      >
        {shown.map((it, i) => (
          <li key={keyOf(it)} data-key={keyOf(it)} data-lifted={dragged === keyOf(it) || undefined}>
            <button
              type="button"
              className="pn-iconbtn pn-grip"
              aria-label={`move ${nameOf(it)}, position ${i + 1} of ${items.length}. use arrow keys`}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && drag) drop(true);
                else if (!drag && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                  const to = e.key === 'ArrowUp' ? i - 1 : i + 1;
                  if (to >= 0 && to < items.length) flip.capture([keyOf(it)], keyOf(it));
                  commit(i, to);
                } else return;
                e.preventDefault();
              }}
            >
              <Icon name="grip" />
            </button>
            <div style={{ minWidth: 0 }}>{render(it, i)}</div>
          </li>
        ))}
      </ol>
      <p className="vh" aria-live="polite">
        {said}
      </p>
    </>
  );
}

export const moved = <T,>(arr: T[], from: number, to: number) => {
  const next = arr.slice();
  const [it] = next.splice(from, 1);
  if (it !== undefined) next.splice(to, 0, it);
  return next;
};
