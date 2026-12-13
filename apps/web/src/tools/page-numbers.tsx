import { makeRef } from '@panna/tool-sdk';
import type { CSSProperties } from 'react';
import { Input, Select, Slider, TextButton, Toggle } from '../components/ui.tsx';
import { defineTool, FONT_CSS, FONT_OPTIONS, outName, PagePreview, PDF, PositionGrid, usePageSizes } from './kit.tsx';

type FontName = (typeof FONT_OPTIONS)[number][0];
interface Opts {
  position: string;
  format: string;
  start: number;
  skipFirst: boolean;
  fontSize: number;
  margin: number;
  color: string;
  font: FontName;
}

const PRESETS = ['{n}', 'page {n}', 'page {n} of {total}', '{n} / {total}', '– {n} –'];
export const label = (o: Pick<Opts, 'format' | 'start' | 'skipFirst'>, page: number, pages: number) => {
  const first = o.skipFirst ? 1 : 0;
  const total = pages - first + o.start - 1;
  return o.format.replaceAll('{n}', String(o.start + page - first)).replaceAll('{total}', String(total));
};

export default defineTool<Opts>('page-numbers', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: {
    position: 'bc',
    format: 'page {n} of {total}',
    start: 1,
    skipFirst: false,
    fontSize: 11,
    margin: 24,
    color: '#0d0d0d',
    font: 'helvetica',
  },
  validate: (_f, o) => (o.format.includes('{n}') ? null : 'the format needs {n} somewhere'),
  Canvas({ files: [f], value: o }) {
    const s = usePageSizes(f?.id)?.[o.skipFirst ? 1 : 0];
    if (!f || !s) return null;
    const page = o.skipFirst && (f.pageCount ?? 0) > 1 ? 1 : 0;
    const col = o.position[1];
    const top = o.position[0] === 't';
    return (
      <div style={{ maxWidth: 560 }}>
        <PagePreview file={f} index={page}>
          <span
            className="pn-overlay"
            style={
              {
                font: FONT_CSS[o.font],
                fontSize: `calc(${o.fontSize} * var(--pt))`,
                color: o.color,
                whiteSpace: 'pre',
                [top ? 'top' : 'bottom']: `calc(${o.margin} * var(--pt))`,
                ...(col === 'l'
                  ? { left: `calc(${o.margin} * var(--pt))` }
                  : col === 'r'
                    ? { right: `calc(${o.margin} * var(--pt))` }
                    : { left: '50%', transform: 'translateX(-50%)' }),
              } as CSSProperties
            }
          >
            {label(o, page, f.pageCount ?? 1)}
          </span>
        </PagePreview>
        <p className="pn-hint" style={{ marginTop: 10 }}>
          preview of page {page + 1}
        </p>
      </div>
    );
  },
  OptionsPanel({ value: o, onChange }) {
    const set = (p: Partial<Opts>) => onChange({ ...o, ...p });
    return (
      <>
        <Input
          label="format"
          value={o.format}
          onChange={(e) => set({ format: e.target.value })}
          hint="{n} = page number, {total} = page count"
        />
        <div className="pn-row" style={{ '--gap': '15px' } as CSSProperties}>
          {PRESETS.map((p) => (
            <TextButton key={p} onClick={() => set({ format: p })} aria-pressed={o.format === p}>
              {p.replace('{n}', '3').replace('{total}', '12')}
            </TextButton>
          ))}
        </div>
        <PositionGrid value={o.position} onChange={(position) => set({ position })} rows="tb" />
        <div className="pn-grid2">
          <Input
            label="start at"
            type="number"
            min={0}
            inputMode="numeric"
            value={o.start}
            onChange={(e) => set({ start: Math.max(0, Number(e.target.value) || 0) })}
          />
          <Select label="font" value={o.font} onChange={(e) => set({ font: e.target.value as FontName })}>
            {FONT_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </div>
        <Slider label="size" min={6} max={36} value={o.fontSize} format={(v) => `${v} pt`} onChange={(fontSize) => set({ fontSize })} />
        <Slider
          label="distance from edge"
          min={6}
          max={72}
          value={o.margin}
          format={(v) => `${v} pt`}
          onChange={(margin) => set({ margin })}
        />
        <Toggle label="skip the first page (cover)" checked={o.skipFirst} onChange={(skipFirst) => set({ skipFirst })} />
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.pageNumbers(f.id, o);
    return [makeRef(out, outName(f, 'numbered'), 'application/pdf', f.id)];
  },
});
