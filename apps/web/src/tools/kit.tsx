// Shared bits for tool modules.
import { baseName, type FileRef, type PageScope, parseRanges, scopePages, type Tool, type ToolMeta } from '@panna/tool-sdk';
import { type CSSProperties, type ReactNode, useEffect, useId, useState } from 'react';
import { PageThumb } from '../components/PageThumb.tsx';
import { Icon, Input, SegmentedControl, TextButton } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { useThumb } from '../workspace/thumbs.ts';
import { toolById } from './registry.ts';

export const PDF = ['application/pdf'];
export const IMAGES = ['image/*'];

export function defineTool<O>(id: string, t: Omit<Tool<O>, keyof ToolMeta>): Tool<O> {
  const meta = toolById(id);
  if (!meta) throw new Error(`tool ${id} isn't registered`);
  const { load: _load, ...rest } = meta;
  return { ...rest, ...t };
}

export const outName = (f: Pick<FileRef, 'name'>, suffix: string, ext = 'pdf') => `${baseName(f.name)}-${suffix}.${ext}`;

export interface PageSize {
  w: number;
  h: number;
  rotate: number;
}
const sizeCache = new Map<string, Promise<PageSize[]>>();
export function pageSizes(fileId: string) {
  let p = sizeCache.get(fileId);
  if (!p) {
    p = engines.get('core').then((c) => c.pageSizes(fileId));
    sizeCache.set(fileId, p);
    p.catch(() => sizeCache.delete(fileId));
  }
  return p;
}

export function usePageSizes(fileId?: string) {
  const [sizes, setSizes] = useState<PageSize[]>();
  useEffect(() => {
    if (!fileId) return;
    let live = true;
    pageSizes(fileId).then((s) => live && setSizes(s));
    return () => {
      live = false;
    };
  }, [fileId]);
  return sizes;
}

/** Selectable grid of one file's pages. */
export function PageGrid({
  file,
  selected,
  onChange,
  rotation,
  dim,
  label = 'pages',
}: {
  file: FileRef;
  selected: number[];
  onChange(sel: number[]): void;
  rotation?(i: number): number;
  dim?(i: number): boolean;
  label?: string;
}) {
  const sizes = usePageSizes(file.id);
  const n = file.pageCount ?? sizes?.length ?? 0;
  const set = new Set(selected);
  const [anchor, setAnchor] = useState<number | null>(null);
  return (
    <div className="pn-stack" style={{ '--gap': '15px' } as CSSProperties}>
      <div className="pn-row" style={{ '--gap': '20px' } as CSSProperties}>
        <p className="np-eyebrow">
          {label} · <span className="mono">{selected.length}</span>/<span className="mono">{n}</span> selected
        </p>
        <span className="pn-spacer" />
        <TextButton onClick={() => onChange(Array.from({ length: n }, (_, i) => i))}>all</TextButton>
        <TextButton onClick={() => onChange([])}>none</TextButton>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of toggle buttons; fieldset breaks the grid */}
      <div className="pn-pages" role="group" aria-label={label}>
        {Array.from({ length: n }, (_, i) => (
          <PageThumb
            key={i}
            fileId={file.id}
            index={i}
            aspect={sizes?.[i] ? sizes[i].w / sizes[i].h : Math.SQRT1_2}
            rotation={rotation?.(i) ?? 0}
            selected={set.has(i)}
            dim={dim?.(i)}
            aria-label={`page ${i + 1}`}
            onClick={(e) => {
              if (e.shiftKey && anchor !== null) {
                const [a, b] = anchor < i ? [anchor, i] : [i, anchor];
                const range = Array.from({ length: b - a + 1 }, (_, k) => a + k);
                onChange([...new Set([...selected, ...range])].sort((x, y) => x - y));
              } else onChange(set.has(i) ? selected.filter((x) => x !== i) : [...selected, i].sort((x, y) => x - y));
              setAnchor(i);
            }}
          />
        ))}
      </div>
    </div>
  );
}

export type Scope = PageScope | 'selected';
export interface ScopeValue {
  scope: Scope;
  spec: string;
}

/** all / odd / even / custom range (/ selected, when the tool has a page grid). */
export function ScopeField({
  value,
  onChange,
  total,
  allowSelected = false,
  label = 'apply to',
}: {
  value: ScopeValue;
  onChange(v: ScopeValue): void;
  total?: number;
  allowSelected?: boolean;
  label?: string;
}) {
  const opts: [Scope, string][] = [
    ['all', 'all'],
    ...(allowSelected ? ([['selected', 'selected']] as [Scope, string][]) : []),
    ['odd', 'odd'],
    ['even', 'even'],
    ['range', 'range'],
  ];
  let err: string | null = null;
  if (value.scope === 'range' && total)
    try {
      parseRanges(value.spec, total);
    } catch (e) {
      err = (e as Error).message;
    }
  return (
    <div className="pn-stack" style={{ '--gap': '15px' } as CSSProperties}>
      <SegmentedControl label={label} value={value.scope} onChange={(scope) => onChange({ ...value, scope })} options={opts} />
      {value.scope === 'range' && (
        <Input
          label="pages, e.g. 1-3,5,8-"
          error={value.spec ? err : null}
          value={value.spec}
          inputMode="numeric"
          onChange={(e) => onChange({ ...value, spec: e.target.value })}
        />
      )}
    </div>
  );
}

/** 0-based pages a scope picks (selected = the grid selection). */
export function scopeIndexes(v: ScopeValue, total: number, selected: number[] = []) {
  if (v.scope === 'selected') return selected;
  return scopePages(v.scope, total, v.spec);
}

export function scopeError(v: ScopeValue, total: number, selected: number[] = []) {
  try {
    if (!scopeIndexes(v, total, selected).length) return v.scope === 'selected' ? 'select some pages' : 'no pages match';
  } catch (e) {
    return (e as Error).message;
  }
  return null;
}

const ROW_NAMES: Record<string, string> = { t: 'top', m: 'middle', b: 'bottom' };
const COL_NAMES: Record<string, string> = { l: 'left', c: 'centre', r: 'right' };

/** Position picker: a 3×3 (or 2×3) grid of radio buttons, "tl" … "br". */
export function PositionGrid({
  value,
  onChange,
  rows = 'tmb',
  label = 'position',
}: {
  value: string;
  onChange(v: string): void;
  rows?: 'tmb' | 'tb';
  label?: string;
}) {
  const name = useId();
  return (
    <fieldset className="pn-opt">
      <legend>{label}</legend>
      <div className="pn-posgrid" style={{ '--rows': rows.length } as CSSProperties}>
        {[...rows].flatMap((r) =>
          [...'lcr'].map((c) => (
            <label key={r + c} title={`${ROW_NAMES[r]} ${COL_NAMES[c]}`}>
              <input
                type="radio"
                name={name}
                checked={value === r + c}
                onChange={() => onChange(r + c)}
                aria-label={`${ROW_NAMES[r]} ${COL_NAMES[c]}`}
              />
              <span />
            </label>
          )),
        )}
      </div>
    </fieldset>
  );
}

/**
 * One page drawn large with an overlay layer. Children are positioned in page fractions;
 * inside, `--pt` is one PDF point in CSS length (container units), so sizes stay true to scale.
 */
export function PagePreview({
  file,
  index,
  width = 720,
  children,
  overlayProps,
}: {
  file: FileRef;
  index: number;
  width?: number;
  children?: ReactNode;
  overlayProps?: React.HTMLAttributes<HTMLDivElement> & { ref?: React.Ref<HTMLDivElement> };
}) {
  const sizes = usePageSizes(file.id);
  const s = sizes?.[index];
  const [ref, url] = useThumb<HTMLDivElement>(file.id, index, width);
  return (
    <div
      className="pn-preview"
      ref={ref}
      style={{ '--ar': s ? s.w / s.h : Math.SQRT1_2, '--pt': s ? `${100 / s.w}cqw` : '0.17cqw' } as CSSProperties}
    >
      {url && <img src={url} alt={`page ${index + 1}`} draggable={false} />}
      <div className="pn-preview-layer" {...overlayProps}>
        {children}
      </div>
    </div>
  );
}

/** Page picker for single-page previews: ‹ 3 / 12 ›. */
export function PageStepper({ index, total, onChange }: { index: number; total: number; onChange(i: number): void }) {
  return (
    <div className="pn-row" style={{ '--gap': '10px' } as CSSProperties}>
      <button type="button" className="pn-iconbtn" aria-label="previous page" disabled={index <= 0} onClick={() => onChange(index - 1)}>
        <span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>
          <Icon name="chevron" />
        </span>
      </button>
      <span className="mono np-body-sm" aria-live="polite">
        page {index + 1} / {total}
      </span>
      <button type="button" className="pn-iconbtn" aria-label="next page" disabled={index >= total - 1} onClick={() => onChange(index + 1)}>
        <Icon name="chevron" />
      </button>
    </div>
  );
}

export const FONT_OPTIONS = [
  ['helvetica', 'sans'],
  ['helvetica-bold', 'sans bold'],
  ['times', 'serif'],
  ['courier', 'mono'],
] as const;
export const FONT_CSS: Record<string, string> = {
  helvetica: '400 1em Helvetica, Arial, sans-serif',
  'helvetica-bold': '700 1em Helvetica, Arial, sans-serif',
  times: '400 1em "Times New Roman", Times, serif',
  courier: '400 1em "Courier New", Courier, monospace',
};
