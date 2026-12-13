// Ctrl+K: jump to any tool or action. Modal <dialog> + combobox/listbox pattern.
import { matchScore } from '@panna/tool-sdk';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CATEGORY_LABEL, recentTools, TOOLS, toolById } from '../tools/registry.ts';
import { PRESETS } from '../workflows/presets.ts';
import { db, type Workflow } from '../workspace/db.ts';
import { pickAndAdd } from '../workspace/intake.ts';
import { Icon } from './ui.tsx';

interface Item {
  id: string;
  label: string;
  hint: string;
  /** searched too, never shown */
  keywords?: string;
  cat?: string;
  run(): void;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [flows, setFlows] = useState<Workflow[]>([]);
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
      db.then((x) => x.getAll('workflows')).then((w) => setFlows([...w.sort((a, b) => b.createdAt - a.createdAt), ...PRESETS]));
    }
    if (!open && d.open) d.close();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const go = (to: string) => () => {
      setOpen(false);
      navigate({ to });
    };
    const recent = recentTools();
    const tools = TOOLS.map((t) => ({
      id: t.id,
      label: t.name,
      hint: `${recent.includes(t.id) ? 'recent · ' : ''}${CATEGORY_LABEL[t.category]} · ${t.blurb}`,
      keywords: `${t.id} ${t.keywords?.join(' ') ?? ''} ${t.blurb}`,
      cat: t.category,
      run: go(`/${t.id}`),
    }));
    const all: Item[] = [
      ...recent.flatMap((id) => tools.filter((t) => t.id === id)),
      ...tools.filter((t) => !recent.includes(t.id)),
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
      ...flows.map((w) => ({
        id: `flow-${w.id}`,
        label: w.name,
        hint: `workflow · ${w.steps.map((s) => toolById(s.toolId)?.name ?? s.toolId).join(' → ')}`,
        keywords: 'workflow batch run',
        run: go(`/workflows/${w.id}`),
      })),
    ];
    if (!q.trim()) return all;
    return all
      .map((it, i) => ({ it, s: matchScore(q, it.label, `${it.keywords ?? ''} ${it.hint}`), i }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((x) => x.it);
  }, [q, navigate, flows]);

  // keep the highlighted row in view while arrowing through a long list
  useEffect(() => {
    const id = items[active]?.id;
    if (id) document.getElementById(`${listId}-${id}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, items, listId]);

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
          placeholder="search tools, workflows…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setActive((a) => (a + 1) % Math.max(1, items.length));
            else if (e.key === 'ArrowUp') setActive((a) => (a - 1 + items.length) % Math.max(1, items.length));
            else if (e.key === 'PageDown') setActive((a) => Math.min(items.length - 1, a + 8));
            else if (e.key === 'PageUp') setActive((a) => Math.max(0, a - 8));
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
        {!items.length && (
          <p className="pn-palette-empty" role="status">
            nothing matches “{q}”
          </p>
        )}
      </div>
    </dialog>
  );
}
