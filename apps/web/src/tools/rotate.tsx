import { makeRef } from '@panna/tool-sdk';
import { SegmentedControl } from '../components/ui.tsx';
import { defineTool, outName, PageGrid, PDF, ScopeField, type ScopeValue, scopeError, scopeIndexes, usePageSizes } from './kit.tsx';

interface Opts extends ScopeValue {
  angle: 90 | 180 | 270;
  selected: number[];
}

export default defineTool<Opts>('rotate', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { angle: 90, scope: 'all', spec: '', selected: [] },
  validate: ([f], o) => (f ? scopeError(o, f.pageCount ?? 0, o.selected) : null),
  Canvas({ files: [f], value, onChange }) {
    const sizes = usePageSizes(f?.id);
    if (!f) return null;
    let chosen = new Set<number>();
    try {
      chosen = new Set(scopeIndexes(value, f.pageCount ?? sizes?.length ?? 0, value.selected));
    } catch {}
    return (
      <PageGrid
        file={f}
        selected={value.selected}
        onChange={(selected) => onChange({ ...value, selected, scope: 'selected' })}
        rotation={(i) => (chosen.has(i) ? value.angle : 0)}
        label="tap pages to rotate just those"
      />
    );
  },
  OptionsPanel({ value, onChange, files: [f] }) {
    return (
      <>
        <SegmentedControl
          label="turn"
          value={value.angle}
          onChange={(angle) => onChange({ ...value, angle })}
          options={[
            [90, '90° right'],
            [180, '180°'],
            [270, '90° left'],
          ]}
        />
        <ScopeField value={value} onChange={(v) => onChange({ ...value, ...v })} total={f?.pageCount} allowSelected />
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.rotate(f.id, scopeIndexes(o, f.pageCount ?? 0, o.selected), o.angle);
    return [makeRef(out, outName(f, 'rotated'), 'application/pdf', f.id)];
  },
});
