import { baseName, type FileRef, makeRef, type OptionsProps } from '@panna/tool-sdk';
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFlip } from '../components/flip.ts';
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
  moveGrabbed,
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

type Drag = {
  pointer: number;
  key: string;
  /** where the pointer went down, where it is, and where on the page it holds it */
  x: number;
  y: number;
  cx: number;
  cy: number;
  gx: number;
  gy: number;
  started: boolean;
  timer?: number;
  moving?: Set<string>;
  slot: number;
  el?: HTMLElement;
};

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
  const flip = useFlip(grid);
  const set = (patch: Partial<Opts>) => onChange({ ...latest.current, ...patch });
  /** every change of order animates: pages slide from where they were */
  const edit = (next: Item[], selected = latest.current.selected, show?: string) => {
    flip.capture(selected, show);
    onChange({ ...latest.current, ...commit(latest.current, next), selected });
  };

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
    shift: (d: -1 | 1) => {
      if (!sel.size) return;
      const keys = v.items.filter((i) => sel.has(i.key)).map((i) => i.key);
      edit(shift(v.items, sel, d), v.selected, d < 0 ? keys[0] : keys.at(-1));
    },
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
      flip.capture();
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
    undo: () => {
      flip.capture();
      onChange({ ...v, ...undo(v), selected: [] });
    },
    redo: () => {
      flip.capture();
      onChange({ ...v, ...redo(v), selected: [] });
    },
    cancelDrag: () => finish(true),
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
      else if (e.key === 'Escape') drag.current?.started ? a.cancelDrag() : a.none();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- pointer drag (mouse: after 6px; touch/pen: after a 350ms hold) ----
  // The page under the pointer is lifted and follows it. Hovering another page moves the lifted one into
  // that slot: the pages in between slide aside (FLIP), so the gap shows where it lands, and the numbers
  // update. Selected pages travel together. Release and it glides into the gap; Escape puts it back.
  const drag = useRef<Drag | null>(null);
  const [moving, setMoving] = useState<{ keys: Set<string>; grabbed: string; slot: number } | null>(null);
  const suppressClick = useRef(false);
  const shown = moving ? moveGrabbed(v.items, moving.keys, moving.grabbed, moving.slot) : v.items;

  /** index (in the order on screen) of the page whose slot holds the point. Layout boxes, not painted
   *  ones: a page mid-slide or the lifted page itself must not move the target. */
  const slotAt = (x: number, y: number) => {
    const g = grid.current;
    if (!g) return null;
    const box = g.getBoundingClientRect();
    const [px, py] = [x - box.left, y - box.top];
    const kids = g.querySelectorAll<HTMLElement>(':scope > [data-key]');
    for (let i = 0; i < kids.length; i++) {
      const el = kids[i] as HTMLElement;
      if (px >= el.offsetLeft && px < el.offsetLeft + el.offsetWidth && py >= el.offsetTop && py < el.offsetTop + el.offsetHeight) return i;
    }
    return null; // between pages or outside the grid: keep the gap where it is
  };

  /** keep the lifted page under the pointer; its slot may just have changed, or the page scrolled */
  const follow = () => {
    const d = drag.current;
    const g = grid.current;
    if (!d?.started || !d.el || !g) return;
    const box = g.getBoundingClientRect();
    d.el.style.translate = `${d.cx - d.gx - box.left - d.el.offsetLeft}px ${d.cy - d.gy - box.top - d.el.offsetTop}px`;
  };
  useLayoutEffect(follow);

  /** the pointer moved (or the page scrolled under it): over another page, the lifted one takes its slot */
  const track = () => {
    const d = drag.current;
    if (!d?.started || !d.moving) return;
    follow();
    const slot = slotAt(d.cx, d.cy);
    if (slot === null || slot === d.slot) return;
    d.slot = slot;
    flip.capture();
    setMoving({ keys: d.moving, grabbed: d.key, slot });
  };
  const trackRef = useRef(track);
  trackRef.current = track;

  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    // touch drags must stop the page from scrolling: only a non-passive listener can
    const stop = (e: TouchEvent) => drag.current?.started && e.preventDefault();
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  // near the top or bottom edge, scroll the page; the lifted page stays under the pointer
  useEffect(() => {
    if (!moving) return;
    let raf = 0;
    const tick = () => {
      const y = drag.current?.cy ?? innerHeight / 2;
      // only while there are pages that way: the lifted page, hanging under the pointer, would otherwise
      // keep stretching the document and the page would scroll forever
      const g = grid.current?.getBoundingClientRect();
      const step = !g ? 0 : y < 80 && g.top < 80 ? -14 : y > innerHeight - 80 && g.bottom > innerHeight - 80 ? 14 : 0;
      if (step) {
        scrollBy(0, step);
        trackRef.current();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [moving]);

  const begin = (d: Drag, surface: Element) => {
    const el = grid.current?.querySelector<HTMLElement>(`:scope > [data-key="${CSS.escape(d.key)}"]`);
    if (!el) return;
    d.started = true;
    d.el = el;
    d.moving = sel.has(d.key) ? new Set(sel) : new Set([d.key]);
    d.slot = v.items.findIndex((i) => i.key === d.key);
    for (const a of el.getAnimations()) if (a.id === 'flip') a.cancel();
    if (!sel.has(d.key)) set({ selected: [d.key] });
    flip.capture(); // other selected pages slide over to ride with it
    setMoving({ keys: d.moving, grabbed: d.key, slot: d.slot });
    surface.setPointerCapture?.(d.pointer);
    navigator.vibrate?.(10);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-key]');
    const box = grid.current?.getBoundingClientRect();
    if (!card || !box || e.button !== 0 || drag.current) return;
    const d: Drag = {
      pointer: e.pointerId,
      key: card.dataset.key as string,
      x: e.clientX,
      y: e.clientY,
      cx: e.clientX,
      cy: e.clientY,
      gx: e.clientX - box.left - card.offsetLeft,
      gy: e.clientY - box.top - card.offsetTop,
      started: false,
      slot: 0,
    };
    drag.current = d;
    if (e.pointerType !== 'mouse') {
      const surface = e.currentTarget;
      d.timer = window.setTimeout(() => drag.current === d && begin(d, surface), 350);
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    d.cx = e.clientX;
    d.cy = e.clientY;
    if (!d.started) {
      const far = Math.hypot(e.clientX - d.x, e.clientY - d.y) > (e.pointerType === 'mouse' ? 6 : 10);
      if (!far) return;
      if (e.pointerType !== 'mouse') {
        clearTimeout(d.timer); // it's a scroll, not a drag
        drag.current = null;
        return;
      }
      return begin(d, e.currentTarget);
    }
    track();
  };
  /** drop (or cancel): the lifted page glides from under the pointer into its slot */
  function finish(cancelled: boolean) {
    const d = drag.current;
    if (!d) return;
    clearTimeout(d.timer);
    drag.current = null;
    if (d.started && d.moving) {
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false));
      const cur = latest.current;
      const next = cancelled ? cur.items : moveGrabbed(cur.items, d.moving, d.key, d.slot);
      flip.capture(d.moving); // the lifted page counts where it hangs under the pointer
      if (d.el) d.el.style.translate = '';
      if (next.some((it, i) => it.key !== cur.items[i]?.key)) onChange({ ...cur, ...commit(cur, next), selected: [...d.moving] });
    }
    setMoving(null);
  }
  const end = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (drag.current?.pointer === e.pointerId) finish(cancelled);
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
        {shown.map((it, i) => {
          const common = {
            'data-key': it.key,
            selected: sel.has(it.key),
            lifted: moving?.grabbed === it.key,
            dim: !!moving && moving.grabbed !== it.key && moving.keys.has(it.key),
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
                data-lifted={common.lifted || undefined}
                data-dim={common.dim || undefined}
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
              badge={
                common.lifted && moving && moving.keys.size > 1
                  ? `${moving.keys.size} pages`
                  : letter(it.file) && `${letter(it.file)}${it.index + 1}`
              }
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
