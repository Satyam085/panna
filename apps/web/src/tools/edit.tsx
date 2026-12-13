import type { StampItem } from '@panna/engine-core';
import { makeRef, type OptionsProps } from '@panna/tool-sdk';
import { type CSSProperties, useRef } from 'react';
import { toast } from '../components/Toast.tsx';
import { Icon, PlunkButton, Slider } from '../components/ui.tsx';
import { defineTool, outName, PagePreview, PageStepper, PDF, usePageSizes } from './kit.tsx';

type Kind = 'text' | 'highlight' | 'whiteout' | 'rect' | 'ellipse' | 'line' | 'image';
/** Page fractions, origin top-left. A line runs from (x, y) to (x + w, y + h). */
interface Item {
  key: string;
  kind: Kind;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  text?: string;
  size?: number;
  png?: Uint8Array;
  url?: string;
}
interface Opts {
  items: Item[];
  page: number;
  active: string | null;
}

const NEW: Record<Exclude<Kind, 'image'>, [label: string, Omit<Item, 'key' | 'kind' | 'page'>]> = {
  text: ['text', { x: 0.1, y: 0.1, w: 0, h: 0, color: '#0d0d0d', text: 'your text', size: 14 }],
  highlight: ['highlight', { x: 0.1, y: 0.2, w: 0.4, h: 0.03, color: '#ffe14d' }],
  whiteout: ['whiteout', { x: 0.1, y: 0.3, w: 0.3, h: 0.05, color: '#ffffff' }],
  rect: ['box', { x: 0.3, y: 0.4, w: 0.3, h: 0.15, color: '#ee4d37' }],
  ellipse: ['circle', { x: 0.5, y: 0.55, w: 0.25, h: 0.15, color: '#ee4d37' }],
  line: ['line', { x: 0.1, y: 0.6, w: 0.5, h: 0, color: '#ee4d37' }],
};
const NAME: Record<Kind, string> = {
  text: 'text',
  highlight: 'highlight',
  whiteout: 'whiteout',
  rect: 'box',
  ellipse: 'circle',
  line: 'line',
  image: 'image',
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** PNG or JPEG bytes for any image the browser can open. */
async function imageBytes(file: File) {
  const b = new Uint8Array(await file.arrayBuffer());
  if ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8)) return b;
  const bmp = await createImageBitmap(file);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  (c.getContext('2d') as OffscreenCanvasRenderingContext2D).drawImage(bmp, 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

function Canvas({ files: [f], value: o, onChange }: OptionsProps<Opts>) {
  const sizes = usePageSizes(f?.id);
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'move' | 'size' | 'start' | 'end'; pointer: number; x: number; y: number; it: Item } | null>(null);
  if (!f) return null;
  const page = Math.min(o.page, (f.pageCount ?? 1) - 1);
  const s = sizes?.[page];
  const update = (key: string, patch: Partial<Item>) =>
    onChange({ ...o, items: o.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
  const add = (item: Omit<Item, 'key' | 'page'>) => {
    const it = { ...item, key: crypto.randomUUID(), page };
    onChange({ ...o, items: [...o.items, it], active: it.key });
  };
  const remove = (key: string) => onChange({ ...o, items: o.items.filter((i) => i.key !== key), active: null });

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const r = layer.current?.getBoundingClientRect();
    if (!d || !r || d.pointer !== e.pointerId) return;
    const dx = (e.clientX - d.x) / r.width;
    const dy = (e.clientY - d.y) / r.height;
    const it = d.it;
    if (d.mode === 'move') update(it.key, { x: clamp(it.x + dx, -0.05, 0.98), y: clamp(it.y + dy, -0.05, 0.98) });
    else if (d.mode === 'start') update(it.key, { x: it.x + dx, y: it.y + dy, w: it.w - dx, h: it.h - dy });
    else if (d.mode === 'end') update(it.key, { w: it.w + dx, h: it.h + dy });
    else if (it.kind === 'text' && s) update(it.key, { size: clamp((it.size ?? 14) + (dy * s.h) / 1.2, 5, 96) });
    else if (it.kind === 'image') {
      const w = clamp(it.w + dx, 0.03, 1);
      update(it.key, { w, h: (it.h / it.w) * w });
    } else update(it.key, { w: clamp(it.w + dx, 0.01, 1), h: clamp(it.h + dy, 0.005, 1) });
  };

  const active = o.items.find((i) => i.key === o.active);
  return (
    <div className="pn-stack" style={{ '--gap': '15px', maxWidth: 620 } as CSSProperties}>
      <div className="pn-edit-bar" role="toolbar" aria-label="add to the page">
        {(Object.keys(NEW) as (keyof typeof NEW)[]).map((k) => (
          <button key={k} type="button" className="pn-tbtn" onClick={() => add({ kind: k, ...NEW[k][1] })}>
            + {NEW[k][0]}
          </button>
        ))}
        <label className="pn-tbtn">
          <input
            type="file"
            accept="image/*"
            className="vh"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file || !s) return;
              const png = await imageBytes(file).catch(() => null);
              if (!png) return toast.error('that image won’t open here');
              const bmp = await createImageBitmap(new Blob([png]));
              const w = 0.3;
              add({
                kind: 'image',
                x: 0.35,
                y: 0.35,
                w,
                h: (w * s.w * bmp.height) / (bmp.width * s.h),
                color: '',
                png,
                url: URL.createObjectURL(file),
              });
            }}
          />
          + image
        </label>
      </div>
      <div className="pn-row">
        <PageStepper index={page} total={f.pageCount ?? 1} onChange={(p) => onChange({ ...o, page: p, active: null })} />
        <span className="pn-spacer" />
        {active && (
          <>
            <PlunkButton
              size="sm"
              kind="flat"
              icon={<Icon name="duplicate" size={14} />}
              onClick={() => {
                const copies = Array.from({ length: f.pageCount ?? 1 }, (_, p) => p)
                  .filter((p) => p !== active.page)
                  .map((p) => ({ ...active, key: crypto.randomUUID(), page: p }));
                onChange({ ...o, items: [...o.items, ...copies] });
                toast.ok(`copied to ${copies.length} more page${copies.length === 1 ? '' : 's'}`);
              }}
            >
              every page
            </PlunkButton>
            <PlunkButton size="sm" kind="flat" icon={<Icon name="trash" size={14} />} onClick={() => remove(active.key)}>
              remove
            </PlunkButton>
          </>
        )}
      </div>
      <PagePreview
        file={f}
        index={page}
        overlayProps={{
          ref: layer,
          onPointerMove: onMove,
          onPointerUp: () => (drag.current = null),
          onPointerCancel: () => (drag.current = null),
          onPointerDown: (e) => e.target === e.currentTarget && onChange({ ...o, active: null }),
        }}
      >
        {o.items
          .filter((i) => i.page === page)
          .map((it) => {
            const start = (mode: 'move' | 'size' | 'start' | 'end') => (e: React.PointerEvent) => {
              e.stopPropagation();
              layer.current?.setPointerCapture(e.pointerId);
              drag.current = { mode, pointer: e.pointerId, x: e.clientX, y: e.clientY, it };
              if (o.active !== it.key) onChange({ ...o, active: it.key });
            };
            const keys = (e: React.KeyboardEvent) => {
              if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                return remove(it.key);
              }
              const step = e.shiftKey ? 0.05 : 0.005;
              const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
              if (!d) return;
              e.preventDefault();
              const [dx = 0, dy = 0] = d;
              // alt + arrows resizes; plain arrows move
              if (e.altKey)
                update(
                  it.key,
                  it.kind === 'text' ? { size: clamp((it.size ?? 14) - dy * 40 + dx * 40, 5, 96) } : { w: it.w + dx, h: it.h + dy },
                );
              else update(it.key, { x: it.x + dx, y: it.y + dy });
            };
            const line = it.kind === 'line';
            const box = line
              ? { left: Math.min(it.x, it.x + it.w), top: Math.min(it.y, it.y + it.h), width: Math.abs(it.w), height: Math.abs(it.h) }
              : { left: it.x, top: it.y, width: it.w, height: it.h };
            const pct = (v: number) => `${v * 100}%`;
            return [
              <div
                key={it.key}
                className="pn-placed"
                data-kind={it.kind}
                data-active={o.active === it.key || undefined}
                style={
                  {
                    left: pct(box.left),
                    top: pct(box.top),
                    ...(it.kind === 'text' ? {} : { width: pct(box.width), height: pct(box.height) }),
                    '--c': it.color,
                  } as CSSProperties
                }
              >
                <button
                  type="button"
                  className="pn-placed-body"
                  aria-label={`${it.kind === 'text' ? it.text : NAME[it.kind]}: drag or arrow keys to move, alt + arrows to resize, delete to remove`}
                  onPointerDown={start('move')}
                  onKeyDown={keys}
                  onFocus={() => o.active !== it.key && onChange({ ...o, active: it.key })}
                >
                  {it.kind === 'text' && <span style={{ fontSize: `calc(${it.size} * var(--pt))`, color: it.color }}>{it.text}</span>}
                  {it.kind === 'image' && <img src={it.url} alt="" draggable={false} />}
                  {line && (
                    <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                      <line x1={it.w < 0 ? 1 : 0} y1={it.h < 0 ? 1 : 0} x2={it.w < 0 ? 0 : 1} y2={it.h < 0 ? 0 : 1} />
                    </svg>
                  )}
                </button>
                {!line && <span className="pn-handle" data-corner="se" aria-hidden="true" onPointerDown={start('size')} />}
              </div>,
              ...(line && o.active === it.key
                ? (['start', 'end'] as const).map((end) => (
                    <span
                      key={`${it.key}-${end}`}
                      className="pn-handle pn-line-end"
                      aria-hidden="true"
                      style={{ left: pct(end === 'start' ? it.x : it.x + it.w), top: pct(end === 'start' ? it.y : it.y + it.h) }}
                      onPointerDown={start(end)}
                    />
                  ))
                : []),
            ];
          })}
      </PagePreview>
    </div>
  );
}

function OptionsPanel({ value: o, onChange }: OptionsProps<Opts>) {
  const it = o.items.find((i) => i.key === o.active);
  const update = (patch: Partial<Item>) => it && onChange({ ...o, items: o.items.map((i) => (i.key === it.key ? { ...i, ...patch } : i)) });
  return (
    <>
      {it ? (
        <>
          <p className="pn-opt-label">{NAME[it.kind]}</p>
          {it.kind === 'text' && (
            <>
              <div className="np-field">
                <label htmlFor="edit-text">text</label>
                <textarea
                  id="edit-text"
                  className="np-input pn-textarea"
                  rows={3}
                  value={it.text}
                  onChange={(e) => update({ text: e.target.value })}
                />
              </div>
              <Slider
                label="size"
                min={5}
                max={96}
                step={1}
                value={it.size ?? 14}
                onChange={(size) => update({ size })}
                format={(v) => `${v} pt`}
              />
            </>
          )}
          {it.kind !== 'whiteout' && it.kind !== 'image' && (
            <label className="pn-color">
              <input type="color" value={it.color} onChange={(e) => update({ color: e.target.value })} />
              <span className="np-body">colour</span>
            </label>
          )}
          {it.kind === 'whiteout' && (
            <p className="pn-hint">covers what’s under it. the text underneath is still in the file: use redact to remove it for real.</p>
          )}
          {it.kind === 'highlight' && <p className="pn-hint">mixes with the page like a highlighter pen, so the text stays readable.</p>}
        </>
      ) : (
        <p className="np-body">
          add something from the bar above the page. drag to move it; the corner square resizes. arrow keys nudge, alt + arrows resize,
          delete removes.
        </p>
      )}
      <p className="pn-hint">
        {o.items.length} thing{o.items.length === 1 ? '' : 's'} on {new Set(o.items.map((i) => i.page)).size} page
        {new Set(o.items.map((i) => i.page)).size === 1 ? '' : 's'}. text can be english, gujarati or hindi. the pdf’s own text isn’t
        editable here.
      </p>
    </>
  );
}

const toStamp = (it: Item): StampItem => {
  const at = { page: it.page, x: it.x, y: it.y, w: it.w, h: it.h };
  switch (it.kind) {
    case 'text':
      return { kind: 'text', page: it.page, x: it.x, y: it.y, text: it.text ?? '', size: it.size ?? 14, color: it.color };
    case 'image':
      return { kind: 'image', ...at, png: it.png as Uint8Array };
    case 'line':
      return { kind: 'line', page: it.page, x: it.x, y: it.y, x2: it.x + it.w, y2: it.y + it.h, color: it.color, width: 2 };
    case 'highlight':
      return { kind: 'rect', ...at, fill: it.color, blend: 'multiply' };
    case 'whiteout':
      return { kind: 'rect', ...at, fill: '#ffffff' };
    default:
      return { kind: it.kind, ...at, stroke: it.color, strokeWidth: 2 };
  }
};

export default defineTool<Opts>('edit', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { items: [], page: 0, active: null },
  validate: ([f], o) => (!f ? 'add a pdf first' : o.items.length ? null : 'add something to the page first'),
  Canvas,
  OptionsPanel,
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.stamp(f.id, o.items.map(toStamp), ctx.progress);
    return [makeRef(out, outName(f, 'edited'), 'application/pdf', f.id)];
  },
});
