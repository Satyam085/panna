import { makeRef } from '@panna/tool-sdk';
import { type CSSProperties, useRef } from 'react';
import { Input, Toggle } from '../components/ui.tsx';
import { defineTool, outName, PagePreview, PageStepper, PDF, ScopeField, type ScopeValue, scopeError, scopeIndexes } from './kit.tsx';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Opts extends ScopeValue {
  box: Box;
  alsoMedia: boolean;
  preview: number;
}

const MIN = 0.02;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Rectangle spanned by a fixed corner and the pointer, kept inside the page and at least MIN wide. */
export function spanBox(fx: number, fy: number, px: number, py: number): Box {
  const x0 = Math.min(fx, clamp(px));
  const x1 = Math.max(fx, clamp(px));
  const y0 = Math.min(fy, clamp(py));
  const y1 = Math.max(fy, clamp(py));
  return { x: x0, y: y0, w: Math.max(MIN, x1 - x0), h: Math.max(MIN, y1 - y0) };
}

type Mode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'new';
const CORNERS = ['nw', 'ne', 'sw', 'se'] as const;

function BoxEditor({ box, onChange }: { box: Box; onChange(b: Box): void }) {
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: Mode; pointer: number; x: number; y: number; box: Box } | null>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = (layer.current as HTMLDivElement).getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const apply = (mode: Mode, start: Box, sx: number, sy: number, px: number, py: number) => {
    if (mode === 'move') return { ...start, x: clamp(start.x + px - sx, 0, 1 - start.w), y: clamp(start.y + py - sy, 0, 1 - start.h) };
    if (mode === 'new') return spanBox(sx, sy, px, py);
    const fx = mode[1] === 'w' ? start.x + start.w : start.x; // the corner that stays put
    const fy = mode[0] === 'n' ? start.y + start.h : start.y;
    return spanBox(fx, fy, px, py);
  };
  const nudge = (mode: Mode, e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.005;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const [dx = 0, dy = 0] = d;
    if (mode === 'move') return onChange(apply('move', box, 0, 0, dx, dy));
    const px = (mode[1] === 'w' ? box.x : box.x + box.w) + dx;
    const py = (mode[0] === 'n' ? box.y : box.y + box.h) + dy;
    onChange(apply(mode, box, 0, 0, px, py));
  };
  return (
    <div
      ref={layer}
      className="pn-cropper"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const mode = ((e.target as HTMLElement).dataset.mode as Mode | undefined) ?? 'new';
        const p = at(e);
        drag.current = { mode, pointer: e.pointerId, x: p.x, y: p.y, box };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.pointer !== e.pointerId) return;
        const p = at(e);
        onChange(apply(d.mode, d.box, d.x, d.y, p.x, p.y));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <div
        className="pn-box"
        style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` } as CSSProperties}
      >
        <button
          type="button"
          className="pn-box-move"
          data-mode="move"
          aria-label="crop area: arrow keys move it"
          onKeyDown={(e) => nudge('move', e)}
        />
        {CORNERS.map((c) => (
          <button
            type="button"
            key={c}
            className="pn-handle"
            data-mode={c}
            data-corner={c}
            aria-label={`${c === 'nw' ? 'top left' : c === 'ne' ? 'top right' : c === 'sw' ? 'bottom left' : 'bottom right'} corner: arrow keys resize`}
            onKeyDown={(e) => nudge(c, e)}
          />
        ))}
      </div>
    </div>
  );
}

const pct = (v: number) => Math.round(v * 1000) / 10;

export default defineTool<Opts>('crop', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { box: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }, alsoMedia: false, preview: 0, scope: 'all', spec: '' },
  validate: ([f], o) => (f ? scopeError(o, f.pageCount ?? 0) : null),
  Canvas({ files: [f], value, onChange }) {
    if (!f) return null;
    const preview = Math.min(value.preview, (f.pageCount ?? 1) - 1);
    return (
      <div className="pn-stack" style={{ '--gap': '15px', maxWidth: 560 } as CSSProperties}>
        <PageStepper index={preview} total={f.pageCount ?? 1} onChange={(p) => onChange({ ...value, preview: p })} />
        <PagePreview file={f} index={preview}>
          <BoxEditor box={value.box} onChange={(box) => onChange({ ...value, box })} />
        </PagePreview>
        <p className="pn-hint">drag the corners, or drag anywhere outside the box to draw a new one.</p>
      </div>
    );
  },
  OptionsPanel({ value, onChange, files: [f] }) {
    const b = value.box;
    const margin = (side: 'top' | 'bottom' | 'left' | 'right', raw: string) => {
      const v = clamp(Number(raw) / 100, 0, 0.98);
      if (Number.isNaN(v)) return;
      const right = 1 - b.x - b.w;
      const bottom = 1 - b.y - b.h;
      const m = { top: b.y, bottom, left: b.x, right, [side]: v };
      if (m.left + m.right > 1 - MIN || m.top + m.bottom > 1 - MIN) return;
      onChange({ ...value, box: { x: m.left, y: m.top, w: 1 - m.left - m.right, h: 1 - m.top - m.bottom } });
    };
    return (
      <>
        <div className="pn-grid2">
          {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
            <Input
              key={side}
              label={`trim ${side} %`}
              type="number"
              min={0}
              max={98}
              step={0.5}
              inputMode="decimal"
              value={pct(side === 'top' ? b.y : side === 'left' ? b.x : side === 'bottom' ? 1 - b.y - b.h : 1 - b.x - b.w)}
              onChange={(e) => margin(side, e.target.value)}
            />
          ))}
        </div>
        <ScopeField label="crop pages" value={value} onChange={(v) => onChange({ ...value, ...v })} total={f?.pageCount} />
        <Toggle
          label="also cut the media box (smaller file for printers; can’t be undone later)"
          checked={value.alsoMedia}
          onChange={(alsoMedia) => onChange({ ...value, alsoMedia })}
        />
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.crop(f.id, scopeIndexes(o, f.pageCount ?? 0), o.box, o.alsoMedia);
    return [makeRef(out, outName(f, 'cropped'), 'application/pdf', f.id)];
  },
});
