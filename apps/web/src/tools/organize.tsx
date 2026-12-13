import { baseName, type FileRef, makeRef, type OptionsProps } from '@panna/tool-sdk';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { PageThumb } from '../components/PageThumb.tsx';
import { toast } from '../components/Toast.tsx';
import { Icon, type IconName } from '../components/ui.tsx';
import { pickFiles } from '../workspace/intake.ts';
import { addFiles } from '../workspace/store.ts';
import { defineTool, type PageSize, PDF, pageSizes } from './kit.tsx';
import {
  commit,
  duplicateSel,
  type History,
  type Item,
  insertAt,
  insertionPoint,
  moveTo,
  pagesOf,
  redo,
  removeSel,
  rotateSel,
  shift,
  undo,
} from './organize-model.ts';

interface Opts extends History {
  /** files whose pages have been added to the canvas once (so deleting them all doesn't re-add) */
  seen: string[];
  selected: string[];
}

const A4: [number, number] = [595.28, 841.89];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function Tool({ icon, label, onClick, disabled }: { icon: IconName; label: string; onClick(): void; disabled?: boolean }) {
  return (
    <button type="button" className="pn-tbtn" onClick={onClick} disabled={disabled} title={label}>
      <Icon name={icon} size={18} />
      <span>{label}</span>
    </button>
  );
}

function Canvas({ files, setFiles, value, onChange }: OptionsProps<Opts>) {
  const v = value;
  const sel = useMemo(() => new Set(v.selected), [v.selected]);
  const [sizes, setSizes] = useState<Record<string, PageSize[]>>({});
  const grid = useRef<HTMLDivElement>(null);
  const latest = useRef(v);
  latest.current = v;
  const set = (patch: Partial<Opts>) => onChange({ ...latest.current, ...patch });
  const edit = (next: Item[], selected = latest.current.selected) =>
    onChange({ ...latest.current, ...commit(latest.current, next), selected });

  // new input files → append their pages
  useEffect(() => {
    const fresh = files.filter((f) => !v.seen.includes(f.id) && f.pageCount);
    if (!fresh.length) return;
    onChange({
      ...v,
      items: [...v.items, ...fresh.flatMap((f) => pagesOf(f.id, f.pageCount ?? 0))],
      seen: [...v.seen, ...fresh.map((f) => f.id)],
    });
  }, [files, v, onChange]);

  useEffect(() => {
    for (const f of files)
      if (!sizes[f.id])
        pageSizes(f.id).then(
          (s) => setSizes((cur) => ({ ...cur, [f.id]: s })),
          () => {},
        );
  }, [files, sizes]);

  const letter = (id: string) => (files.length > 1 ? LETTERS[files.findIndex((f) => f.id === id)] : undefined);

  const actions = {
    rotate: (deg: number) => sel.size && edit(rotateSel(v.items, sel, deg)),
    remove: () => sel.size && edit(removeSel(v.items, sel), []),
    duplicate: () => sel.size && edit(duplicateSel(v.items, sel)),
    shift: (d: -1 | 1) => sel.size && edit(shift(v.items, sel, d)),
    blank: async () => {
      const at = insertionPoint(v.items, sel);
      const nb = v.items[at - 1] ?? v.items[at];
      let size = A4;
      if (nb && 'file' in nb) {
        const s = (await pageSizes(nb.file))[nb.index];
        if (s) size = nb.rotate % 180 ? [s.h, s.w] : [s.w, s.h];
      }
      edit(insertAt(v.items, at, [{ key: crypto.randomUUID(), blank: size, rotate: 0 }]));
    },
    insertFile: async () => {
      const picked = await pickFiles('application/pdf,.pdf', true);
      if (!picked.length) return;
      const added = (await addFiles(picked)).filter((f) => f.pageCount && !f.encrypted && !f.damaged);
      if (!added.length) return toast.error('couldn’t add those pages', 'pick a readable, unlocked pdf');
      const cur = latest.current;
      const at = insertionPoint(cur.items, new Set(cur.selected));
      const pages = added.flatMap((f) => pagesOf(f.id, f.pageCount ?? 0));
      onChange({
        ...cur,
        ...commit(cur, insertAt(cur.items, at, pages)),
        seen: [...cur.seen, ...added.map((f) => f.id)],
        selected: pages.map((p) => p.key),
      });
      setFiles?.([...files, ...added]);
    },
    undo: () => onChange({ ...v, ...undo(v), selected: [] }),
    redo: () => onChange({ ...v, ...redo(v), selected: [] }),
    all: () => set({ selected: v.items.map((i) => i.key) }),
    none: () => set({ selected: [] }),
  };
  const act = useRef(actions);
  act.current = actions;

  // keyboard: Del, R / Shift+R, Ctrl+D, Alt+←/→, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, Ctrl+A, Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('dialog[open]')) return;
      const a = act.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === 'Delete' || e.key === 'Backspace') a.remove();
      else if (k === 'r' && !mod) a.rotate(e.shiftKey ? -90 : 90);
      else if (k === 'd' && mod) a.duplicate();
      else if (e.altKey && e.key === 'ArrowLeft') a.shift(-1);
      else if (e.altKey && e.key === 'ArrowRight') a.shift(1);
      else if ((k === 'z' && mod && e.shiftKey) || (k === 'y' && mod)) a.redo();
      else if (k === 'z' && mod) a.undo();
      else if (k === 'a' && mod) a.all();
      else if (e.key === 'Escape') a.none();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- pointer drag (mouse: after 6px; touch/pen: after a 350ms hold) ----
  const drag = useRef<{
    pointer: number;
    key: string;
    x: number;
    y: number;
    started: boolean;
    timer?: number;
    moving?: Set<string>;
  } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [moving, setMoving] = useState<Set<string> | null>(null);
  const suppressClick = useRef(false);

  const targetFor = (x: number, y: number) => {
    const els = [...(grid.current?.querySelectorAll<HTMLElement>('[data-key]') ?? [])];
    let best = els.length;
    let bestD = Number.POSITIVE_INFINITY;
    for (const [i, el] of els.entries()) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const d = Math.hypot(x - cx, y - (r.top + r.height / 2));
      if (d < bestD) {
        bestD = d;
        best = x < cx ? i : i + 1;
      }
    }
    return best;
  };

  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    // touch drags must stop the page from scrolling: only a non-passive listener can
    const stop = (e: TouchEvent) => drag.current?.started && e.preventDefault();
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  useEffect(() => {
    if (!moving) return;
    let raf = 0;
    let y = 0;
    const track = (e: PointerEvent) => {
      y = e.clientY;
    };
    const tick = () => {
      if (y && y < 80) window.scrollBy(0, -14);
      else if (y > window.innerHeight - 80) window.scrollBy(0, 14);
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', track);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', track);
    };
  }, [moving]);

  const begin = (d: NonNullable<typeof drag.current>, el: Element) => {
    d.started = true;
    d.moving = sel.has(d.key) ? new Set(sel) : new Set([d.key]);
    if (!sel.has(d.key)) set({ selected: [d.key] });
    setMoving(d.moving);
    el.setPointerCapture?.(d.pointer);
    navigator.vibrate?.(10);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-key]');
    if (!card || e.button !== 0) return;
    const d = { pointer: e.pointerId, key: card.dataset.key as string, x: e.clientX, y: e.clientY, started: false } as NonNullable<
      typeof drag.current
    >;
    drag.current = d;
    if (e.pointerType !== 'mouse') {
      const target = e.currentTarget;
      d.timer = window.setTimeout(() => drag.current === d && begin(d, target), 350);
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.started) {
      const far = Math.hypot(e.clientX - d.x, e.clientY - d.y) > (e.pointerType === 'mouse' ? 6 : 10);
      if (!far) return;
      if (e.pointerType !== 'mouse') {
        clearTimeout(d.timer); // it's a scroll, not a drag
        drag.current = null;
        return;
      }
      begin(d, e.currentTarget);
    }
    setDropAt(targetFor(e.clientX, e.clientY));
  };
  const end = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    clearTimeout(d.timer);
    drag.current = null;
    if (d.started) {
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false));
      const to = dropAt;
      if (!cancelled && to !== null && d.moving) edit(moveTo(latest.current.items, d.moving, to), [...d.moving]);
    }
    setMoving(null);
    setDropAt(null);
  };

  const [anchor, setAnchor] = useState<string | null>(null);
  const click = (key: string, e: React.MouseEvent) => {
    if (suppressClick.current) return;
    if (e.shiftKey && anchor) {
      const keys = v.items.map((i) => i.key);
      const [a, b] = [keys.indexOf(anchor), keys.indexOf(key)].sort((x, y) => x - y) as [number, number];
      set({ selected: [...new Set([...v.selected, ...keys.slice(a, b + 1)])] });
    } else set({ selected: sel.has(key) ? v.selected.filter((k) => k !== key) : [...v.selected, key] });
    setAnchor(key);
  };

  const none = !sel.size;
  return (
    <div className="pn-stack" style={{ '--gap': '15px' } as CSSProperties}>
      <div className="pn-toolbar pn-sticky" role="toolbar" aria-label="page actions">
        <Tool icon="rotateLeft" label="left" onClick={() => actions.rotate(-90)} disabled={none} />
        <Tool icon="rotate" label="right" onClick={() => actions.rotate(90)} disabled={none} />
        <Tool icon="duplicate" label="copy" onClick={actions.duplicate} disabled={none} />
        <Tool icon="trash" label="delete" onClick={actions.remove} disabled={none} />
        <Tool icon="blank" label="blank" onClick={actions.blank} />
        <Tool icon="plus" label="add pdf" onClick={actions.insertFile} />
        <span className="pn-spacer" />
        <Tool icon="undo" label="undo" onClick={actions.undo} disabled={!v.past.length} />
        <Tool icon="redo" label="redo" onClick={actions.redo} disabled={!v.future.length} />
      </div>
      <p className="np-body-sm" aria-live="polite">
        <span className="mono">{v.items.length}</span> pages · <span className="mono">{sel.size}</span> selected ·{' '}
        <button type="button" className="np-link" onClick={sel.size === v.items.length ? actions.none : actions.all}>
          {sel.size === v.items.length ? 'select none' : 'select all'}
        </button>
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset can't be this grid's drag surface */}
      <div
        ref={grid}
        className="pn-pages"
        role="group"
        aria-label="pages. drag to reorder, or select and press alt + arrow keys"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => end(e)}
        onPointerCancel={(e) => end(e, true)}
        onContextMenu={(e) => drag.current && e.preventDefault()}
      >
        {v.items.map((it, i) => {
          const common = {
            'data-key': it.key,
            'data-drop': dropAt === i ? 'before' : dropAt === v.items.length && i === v.items.length - 1 ? 'after' : undefined,
            selected: sel.has(it.key),
            lifted: moving?.has(it.key),
            onClick: (e: React.MouseEvent) => click(it.key, e),
          };
          if ('blank' in it)
            return (
              <button
                type="button"
                key={it.key}
                className="pn-thumb"
                aria-pressed={common.selected}
                data-key={it.key}
                data-drop={common['data-drop']}
                data-lifted={common.lifted || undefined}
                onClick={common.onClick}
              >
                <div
                  className="pn-thumb-frame pn-blank"
                  style={{ '--ar': it.rotate % 180 ? it.blank[1] / it.blank[0] : it.blank[0] / it.blank[1] } as CSSProperties}
                />
                <span className="pn-thumb-num">{i + 1} · blank</span>
              </button>
            );
          const s = sizes[it.file]?.[it.index];
          return (
            <PageThumb
              key={it.key}
              {...common}
              fileId={it.file}
              index={it.index}
              aspect={s ? s.w / s.h : Math.SQRT1_2}
              rotation={it.rotate}
              label={`${i + 1}`}
              badge={letter(it.file) && `${letter(it.file)}${it.index + 1}`}
              aria-label={`page ${i + 1}${letter(it.file) ? ` (file ${letter(it.file)}, page ${it.index + 1})` : ''}${it.rotate ? `, rotated ${it.rotate}°` : ''}`}
            />
          );
        })}
      </div>
    </div>
  );
}

export default defineTool<Opts>('organize', {
  engines: ['core'],
  accepts: PDF,
  multiInput: true,
  defaultOptions: { items: [], past: [], future: [], seen: [], selected: [] },
  validate: (_f, o) => (o.items.length ? null : 'no pages left'),
  Canvas,
  OptionsPanel({ value }) {
    return (
      <>
        <p className="np-body">
          tap pages to select, drag to move (hold first on touch). <span className="mono">{value.items.length}</span> pages in the result.
        </p>
        <dl className="pn-keys pn-kbd-only">
          {[
            ['r / shift+r', 'rotate'],
            ['del', 'delete'],
            ['ctrl+d', 'duplicate'],
            ['alt+← →', 'move'],
            ['ctrl+z / ctrl+y', 'undo / redo'],
          ].map(([k, d]) => (
            <div key={k}>
              <dt>
                <kbd className="pn-kbd">{k}</kbd>
              </dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
      </>
    );
  },
  async run(files, o, ctx) {
    const core = await ctx.engines.get('core');
    const pages = o.items.map((it) =>
      'blank' in it
        ? { blank: (it.rotate % 180 ? [it.blank[1], it.blank[0]] : it.blank) as [number, number] }
        : { file: it.file, index: it.index, rotate: it.rotate },
    );
    const out = await core.assemble(pages, ctx.progress);
    const first = files[0] as FileRef;
    return [makeRef(out, files.length === 1 ? `${baseName(first.name)}-organized.pdf` : 'organized.pdf', 'application/pdf', first.id)];
  },
});
