// Native <dialog> (modal): the browser handles focus, Esc/back and inert page.
// closedby="any" adds light dismiss; Safari lacks it, so we add the pointer fallback.
import { type ReactNode, useEffect, useId, useRef } from 'react';

function useModal(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d || 'closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e: PointerEvent) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let downOutside = false;
    const down = (e: PointerEvent) => {
      downOutside = outside(e);
    };
    const up = (e: PointerEvent) => {
      if (downOutside && outside(e)) d.close();
    };
    d.addEventListener('pointerdown', down);
    d.addEventListener('pointerup', up);
    return () => {
      d.removeEventListener('pointerdown', down);
      d.removeEventListener('pointerup', up);
    };
  }, []);
  const props = { ref, onClose, ...({ closedby: 'any' } as object) };
  return props;
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  actions,
}: {
  open: boolean;
  onClose(): void;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const id = useId();
  const modal = useModal(open, onClose);
  return (
    <dialog className="pn-dialog" aria-labelledby={id} {...modal}>
      <h1 id={id} className="np-title">
        {title}
      </h1>
      {children}
      {actions && <div className="pn-dialog-actions">{actions}</div>}
    </dialog>
  );
}

/** NeoPOP bottom sheet: light surface with the top-centre roof. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose(): void; title: string; children: ReactNode }) {
  const id = useId();
  const modal = useModal(open, onClose);
  return (
    <dialog className="pn-sheet" data-np-theme="light" aria-labelledby={id} {...modal}>
      <span className="np-sheet__notch" />
      <div className="pn-sheet-body pn-stack">
        <h1 id={id} className="np-heading" style={{ color: '#0d0d0d' }}>
          {title}
        </h1>
        {children}
      </div>
    </dialog>
  );
}
