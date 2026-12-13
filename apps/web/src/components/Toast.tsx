// NeoPOP toasts: drop from the top, solid status colour, auto-close after 3s.
// Progress toasts (engine downloads) stay until they're dismissed by code.
import { useEffect } from 'react';
import { create } from 'zustand';
import { Icon, ProgressBar } from './ui.tsx';

export interface ToastItem {
  id: string;
  kind: 'info' | 'success' | 'error' | 'warning';
  title: string;
  body?: string;
  /** 0..1, or null for indeterminate; undefined = not a progress toast */
  progress?: number | null;
  sticky?: boolean;
}

const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));

export const toast = {
  show(t: Omit<ToastItem, 'id'> & { id?: string }) {
    const id = t.id ?? crypto.randomUUID();
    useToasts.setState((s) => ({ items: [...s.items.filter((x) => x.id !== id), { ...t, id }] }));
    return id;
  },
  update(id: string, patch: Partial<ToastItem>) {
    useToasts.setState((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  },
  dismiss(id: string) {
    useToasts.setState((s) => ({ items: s.items.filter((x) => x.id !== id) }));
  },
  error(title: string, body?: string) {
    return toast.show({ kind: 'error', title, ...(body ? { body } : {}) });
  },
  ok(title: string, body?: string) {
    return toast.show({ kind: 'success', title, ...(body ? { body } : {}) });
  },
};

function Toast({ t }: { t: ToastItem }) {
  useEffect(() => {
    if (t.sticky || t.progress !== undefined) return;
    const timer = setTimeout(() => toast.dismiss(t.id), t.kind === 'error' ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [t]);
  return (
    <div className="pn-toast" data-kind={t.kind}>
      <div className="pn-toast-body">
        <p className="np-toast__title">{t.title}</p>
        {t.body && <p className="np-toast__body">{t.body}</p>}
        {t.progress !== undefined && <ProgressBar value={t.progress} />}
      </div>
      <button type="button" className="pn-iconbtn" aria-label="dismiss" onClick={() => toast.dismiss(t.id)}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

export function Toasts() {
  const items = useToasts((s) => s.items);
  return (
    <div className="pn-toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <Toast key={t.id} t={t} />
      ))}
    </div>
  );
}
