import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { useThumb } from '../workspace/thumbs.ts';

/** One page: lazily rendered, selectable, rotatable (rotation is visual until processed). */
export function PageThumb({
  fileId,
  index,
  label,
  aspect = Math.SQRT1_2,
  rotation = 0,
  selected,
  dim,
  lifted,
  badge,
  width = 200,
  children,
  ...rest
}: {
  fileId: string;
  index: number;
  label?: ReactNode;
  /** width / height of the page as displayed (before extra rotation) */
  aspect?: number;
  rotation?: number;
  selected?: boolean;
  dim?: boolean;
  lifted?: boolean;
  badge?: ReactNode;
  width?: number;
  children?: ReactNode;
} & HTMLAttributes<HTMLButtonElement>) {
  const [ref, url] = useThumb<HTMLDivElement>(fileId, index, width);
  const sideways = rotation % 180 !== 0;
  const ar = sideways ? 1 / aspect : aspect;
  return (
    <button
      type="button"
      className="pn-thumb"
      aria-pressed={selected}
      data-dim={dim || undefined}
      data-lifted={lifted || undefined}
      {...rest}
    >
      {badge && <span className="pn-thumb-badge">{badge}</span>}
      <div
        ref={ref}
        className="pn-thumb-frame"
        data-sideways={sideways || undefined}
        style={{ '--ar': ar, '--rot': `${rotation}deg` } as CSSProperties}
      >
        {url ? <img src={url} alt="" draggable={false} /> : null}
      </div>
      <span className="pn-thumb-num">{label ?? index + 1}</span>
      {children}
    </button>
  );
}
