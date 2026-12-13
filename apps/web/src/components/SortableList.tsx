// Vertical reorderable list: drag the grip (mouse, pen, or touch), or focus the grip and use
// ↑/↓. Moves are announced in a polite live region.
import { type ReactNode, useRef, useState } from 'react';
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
  const [drag, setDrag] = useState<{ from: number; to: number; pointer: number } | null>(null);
  const [said, say] = useState('');

  const targetFor = (clientY: number) => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    let to = rows.length - 1;
    for (const [i, el] of rows.entries()) {
      const r = el.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) {
        to = i;
        break;
      }
    }
    return to;
  };

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    onMove(from, to);
    const it = items[from];
    if (it) say(`${nameOf(it)} moved to position ${to + 1} of ${items.length}`);
  };

  return (
    <>
      <ol ref={listRef} className="pn-files" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {items.map((it, i) => (
          <li
            key={keyOf(it)}
            style={{
              display: 'grid',
              gridTemplateColumns: 'auto minmax(0, 1fr)',
              alignItems: 'center',
              gap: 10,
              opacity: drag?.from === i ? 0.4 : 1,
              boxShadow:
                drag && drag.to === i && drag.from !== i ? `inset 0 ${drag.to < drag.from ? 3 : -3}px 0 var(--np-focus)` : undefined,
            }}
          >
            <button
              type="button"
              className="pn-iconbtn"
              aria-label={`move ${nameOf(it)}, position ${i + 1} of ${items.length}. use arrow keys`}
              style={{ cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp') move(i, i - 1);
                else if (e.key === 'ArrowDown') move(i, i + 1);
                else return;
                e.preventDefault();
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ from: i, to: i, pointer: e.pointerId });
              }}
              onPointerMove={(e) => {
                if (drag?.pointer !== e.pointerId) return;
                setDrag({ ...drag, to: targetFor(e.clientY) });
              }}
              onPointerUp={(e) => {
                if (drag?.pointer !== e.pointerId) return;
                move(drag.from, drag.to);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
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
