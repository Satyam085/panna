// Ctrl+K: jump to any tool or action. Modal <dialog> + combobox/listbox pattern.
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CATEGORY_LABEL, TOOLS } from '../tools/registry.ts';
import { pickAndAdd } from '../workspace/intake.ts';
import { Icon } from './ui.tsx';

interface Item {
  id: string;
  label: string;
  hint: string;
  cat?: string;
  run(): void;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        pickAndAdd();
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('panna:palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('panna:palette', onOpen);
    };
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setQ('');
      setActive(0);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const go = (to: string) => () => {
      setOpen(false);
      navigate({ to });
    };
    const all: Item[] = [
      ...TOOLS.map((t) => ({
        id: t.id,
        label: t.name,
        hint: `${CATEGORY_LABEL[t.category]} · ${t.blurb}`,
        cat: t.category,
        run: go(`/${t.id}`),
      })),
      {
        id: 'open',
        label: 'open files',
        hint: 'add to workspace · ctrl+o',
        run: () => {
          setOpen(false);
          pickAndAdd();
        },
      },
      { id: 'workspace', label: 'workspace', hint: 'all your files', run: go('/workspace') },
      { id: 'workflows', label: 'workflows', hint: 'saved pipelines', run: go('/workflows') },
      { id: 'settings', label: 'settings', hint: 'offline packs, storage, licenses', run: go('/settings') },
    ];
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((i) => `${i.label} ${i.hint} ${i.id}`.toLowerCase().includes(needle));
  }, [q, navigate]);

  const pick = (i: number) => items[i]?.run();

  return (
    <dialog
      ref={ref}
      className="pn-palette"
      aria-label="command palette"
      onClose={() => setOpen(false)}
      {...({ closedby: 'any' } as object)}
    >
      <div className="np-search">
        <Icon name="search" size={16} />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={items[active] ? `${listId}-${items[active].id}` : undefined}
          aria-label="search tools and actions"
          placeholder="search tools…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setActive((a) => Math.min(items.length - 1, a + 1));
            else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
            else if (e.key === 'Enter') pick(active);
            else return;
            e.preventDefault();
          }}
        />
        <kbd>esc</kbd>
      </div>
      <div id={listId} role="listbox" aria-label="results" className="pn-palette-list">
        {items.map((it, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard handled by the combobox input (aria-activedescendant)
          <div
            key={it.id}
            id={`${listId}-${it.id}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            data-cat={it.cat}
            onMouseMove={() => setActive(i)}
            onClick={() => pick(i)}
          >
            <span style={{ fontWeight: 700 }}>{it.label}</span>
            <span className="pn-muted" style={{ fontSize: 12 }}>
              {it.hint}
            </span>
          </div>
        ))}
        {!items.length && <li aria-disabled="true">nothing matches “{q}”</li>}
      </div>
    </dialog>
  );
}
