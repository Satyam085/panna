import { baseName, makeRef } from '@panna/tool-sdk';
import { SegmentedControl, Slider } from '../components/ui.tsx';
import { defineTool, PDF, ScopeField, type ScopeValue, scopeError, scopeIndexes } from './kit.tsx';

interface Opts extends ScopeValue {
  format: 'png' | 'jpeg';
  dpi: number;
  quality: number;
}

export default defineTool<Opts>('pdf-to-img', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  defaultOptions: { format: 'png', dpi: 150, quality: 0.9, scope: 'all', spec: '' },
  validate: ([f], o) => (f ? scopeError(o, f.pageCount ?? 0) : null),
  OptionsPanel({ value, onChange, files: [f] }) {
    return (
      <>
        <SegmentedControl
          label="format"
          value={value.format}
          onChange={(format) => onChange({ ...value, format })}
          options={[
            ['png', 'png'],
            ['jpeg', 'jpg'],
          ]}
        />
        <Slider
          label="resolution"
          min={72}
          max={600}
          step={6}
          value={value.dpi}
          format={(v) => `${v} dpi`}
          onChange={(dpi) => onChange({ ...value, dpi })}
        />
        {value.format === 'jpeg' && (
          <Slider
            label="jpg quality"
            min={0.4}
            max={1}
            step={0.05}
            value={value.quality}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(quality) => onChange({ ...value, quality })}
          />
        )}
        <ScopeField label="pages" value={value} onChange={(v) => onChange({ ...value, ...v })} total={f?.pageCount} />
        <p className="pn-hint">more than one page comes out as a zip.</p>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const pages = scopeIndexes(o, f.pageCount ?? 0);
    const out = await core.pdfToImages(
      f.id,
      pages,
      { format: o.format, dpi: o.dpi, quality: o.quality, baseName: baseName(f.name) },
      ctx.progress,
    );
    const ext = o.format === 'png' ? 'png' : 'jpg';
    return out.zip
      ? [makeRef(out, `${baseName(f.name)}-images.zip`, 'application/zip', f.id)]
      : [makeRef(out, `${baseName(f.name)}-p${(pages[0] ?? 0) + 1}.${ext}`, o.format === 'png' ? 'image/png' : 'image/jpeg', f.id)];
  },
});
