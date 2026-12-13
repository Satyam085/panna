import { makeRef } from '@panna/tool-sdk';
import { Input, Slider } from '../components/ui.tsx';
import { defineTool, outName, PDF, PositionGrid } from './kit.tsx';

interface Opts {
  prefix: string;
  suffix: string;
  digits: number;
  start: number;
  position: string;
  fontSize: number;
}

const label = (o: Pick<Opts, 'prefix' | 'suffix' | 'digits'>, n: number) => `${o.prefix}${String(n).padStart(o.digits, '0')}${o.suffix}`;

export default defineTool<Opts>('bates', {
  engines: ['core'],
  accepts: PDF,
  multiInput: true,
  defaultOptions: { prefix: 'PANNA', suffix: '', digits: 6, start: 1, position: 'br', fontSize: 9 },
  validate: (files, o) => (!files.length ? 'add some pdfs first' : o.start < 0 || !Number.isFinite(o.start) ? 'start at 0 or more' : null),
  OptionsPanel({ value, onChange, files }) {
    const set = (p: Partial<Opts>) => onChange({ ...value, ...p });
    const total = files.reduce((n, f) => n + (f.pageCount ?? 0), 0);
    return (
      <>
        <div className="pn-grid2">
          <Input label="prefix" value={value.prefix} onChange={(e) => set({ prefix: e.target.value })} />
          <Input label="suffix" value={value.suffix} onChange={(e) => set({ suffix: e.target.value })} />
          <Input
            label="start at"
            type="number"
            min={0}
            value={value.start}
            onChange={(e) => set({ start: Math.max(0, Number(e.target.value) || 0) })}
          />
          <Input
            label="digits"
            type="number"
            min={1}
            max={12}
            value={value.digits}
            onChange={(e) => set({ digits: Math.min(12, Math.max(1, Number(e.target.value) || 1)) })}
          />
        </div>
        <PositionGrid value={value.position} onChange={(position) => set({ position })} rows="tb" />
        <Slider label="size" min={6} max={18} value={value.fontSize} format={(v) => `${v} pt`} onChange={(fontSize) => set({ fontSize })} />
        <p className="np-body">
          <span className="mono">{label(value, value.start)}</span>
          {total > 1 && (
            <>
              {' '}
              → <span className="mono">{label(value, value.start + total - 1)}</span>
            </>
          )}
          . numbering runs across the files in the order listed.
        </p>
      </>
    );
  },
  async run(files, o, ctx) {
    const core = await ctx.engines.get('core');
    const out = [];
    let next = o.start;
    for (const [i, f] of files.entries()) {
      ctx.progress(i / files.length, `numbering ${f.name}`);
      const first = next;
      const r = await core.bates(f.id, { ...o, start: next, margin: 24, color: '#000000' });
      next = r.next;
      out.push(makeRef(r, outName(f, `${label(o, first)}-${label(o, next - 1)}`), 'application/pdf', f.id));
    }
    return out;
  },
});
