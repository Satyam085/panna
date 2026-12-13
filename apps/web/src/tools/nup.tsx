import type { SheetSize } from '@panna/engine-core';
import { makeRef } from '@panna/tool-sdk';
import { SegmentedControl, Select, Slider, Toggle } from '../components/ui.tsx';
import { defineTool, outName, PDF } from './kit.tsx';

interface Opts {
  mode: 'nup' | 'booklet';
  perSheet: number;
  sheet: SheetSize;
  order: 'row' | 'col';
  margin: number;
  border: boolean;
}

export default defineTool<Opts>('nup', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { mode: 'nup', perSheet: 2, sheet: 'a4', order: 'row', margin: 18, border: false },
  validate: ([f]) => (f ? null : 'add a pdf first'),
  OptionsPanel({ value, onChange, files: [f] }) {
    const set = (p: Partial<Opts>) => onChange({ ...value, ...p });
    const pages = f?.pageCount ?? 0;
    return (
      <>
        <SegmentedControl
          label="layout"
          value={value.mode}
          onChange={(mode) => set({ mode })}
          options={[
            ['nup', 'pages per sheet'],
            ['booklet', 'booklet'],
          ]}
        />
        {value.mode === 'nup' ? (
          <>
            <SegmentedControl
              label="pages per sheet"
              value={value.perSheet}
              onChange={(perSheet) => set({ perSheet })}
              options={[2, 4, 6, 8, 9, 16].map((n) => [n, String(n)] as const)}
            />
            <SegmentedControl
              label="order"
              value={value.order}
              onChange={(order) => set({ order })}
              options={[
                ['row', 'across, then down'],
                ['col', 'down, then across'],
              ]}
            />
            <Toggle label="thin border around each page" checked={value.border} onChange={(border) => set({ border })} />
          </>
        ) : (
          <p className="np-body">
            print double-sided (flip on the short edge), fold the stack in half, staple the spine.
            {pages % 4 ? ` ${4 - (pages % 4)} blank page${4 - (pages % 4) > 1 ? 's' : ''} get added at the end.` : ''}
          </p>
        )}
        <Select label="sheet" value={value.sheet} onChange={(e) => set({ sheet: e.target.value as SheetSize })}>
          <option value="a4">a4</option>
          <option value="letter">us letter</option>
          <option value="source">same as the first page</option>
        </Select>
        <Slider label="margin" min={0} max={48} value={value.margin} format={(v) => `${v} pt`} onChange={(margin) => set({ margin })} />
        {pages > 0 && (
          <p className="pn-hint">
            <span className="mono">{pages}</span> pages →{' '}
            <span className="mono">{value.mode === 'nup' ? Math.ceil(pages / value.perSheet) : Math.ceil(pages / 4) * 2}</span> sides
          </p>
        )}
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out =
      o.mode === 'booklet'
        ? await core.booklet(f.id, { sheet: o.sheet, margin: o.margin }, ctx.progress)
        : await core.nup(f.id, o, ctx.progress);
    return [makeRef(out, outName(f, o.mode === 'booklet' ? 'booklet' : `${o.perSheet}-up`), 'application/pdf', f.id)];
  },
});
