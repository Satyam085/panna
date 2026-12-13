import { applyTemplate, baseName, makeRef, parseRanges } from '@panna/tool-sdk';
import type { CSSProperties } from 'react';
import { Input, SegmentedControl, Slider, Toggle } from '../components/ui.tsx';
import { defineTool, PageGrid, PDF } from './kit.tsx';

interface Opts {
  mode: 'ranges' | 'every' | 'bookmarks' | 'extract';
  spec: string;
  n: number;
  pages: number[];
  template: string;
  zip: boolean;
}

export default defineTool<Opts>('split', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  defaultOptions: { mode: 'ranges', spec: '1-1', n: 1, pages: [], template: '{name}_{range}', zip: false },
  validate([f], o) {
    if (!f) return null;
    if (o.mode === 'ranges')
      try {
        parseRanges(o.spec, f.pageCount ?? 1);
      } catch (e) {
        return (e as Error).message;
      }
    if (o.mode === 'extract' && !o.pages.length) return 'tap the pages to extract';
    return null;
  },
  Canvas({ files: [f], value, onChange }) {
    if (!f || value.mode !== 'extract') return <p className="np-body">{f?.pageCount} pages. choose how to split on the right.</p>;
    return <PageGrid file={f} selected={value.pages} onChange={(pages) => onChange({ ...value, pages })} label="pages to extract" />;
  },
  OptionsPanel({ value, onChange, files: [f] }) {
    const total = f?.pageCount ?? 1;
    return (
      <>
        <SegmentedControl
          label="split by"
          value={value.mode}
          onChange={(mode) => onChange({ ...value, mode })}
          options={[
            ['ranges', 'ranges'],
            ['every', 'every n'],
            ['bookmarks', 'bookmarks'],
            ['extract', 'pick pages'],
          ]}
        />
        {value.mode === 'ranges' && (
          <Input
            label="ranges, one file each: 1-3,5,8-"
            value={value.spec}
            onChange={(e) => onChange({ ...value, spec: e.target.value })}
            hint={`this pdf has ${total} pages`}
          />
        )}
        {value.mode === 'every' && (
          <Slider label="pages per file" min={1} max={Math.max(2, total)} value={value.n} onChange={(n) => onChange({ ...value, n })} />
        )}
        {value.mode === 'bookmarks' && <p className="np-body-sm">a new file starts at every top-level bookmark.</p>}
        <div className="pn-stack" style={{ '--gap': '15px' } as CSSProperties}>
          <Input
            label="file names"
            value={value.template}
            onChange={(e) => onChange({ ...value, template: e.target.value })}
            hint="{name} = original name, {range} = pages, {n} = part number"
          />
          <Toggle label="also bundle as one zip" checked={value.zip} onChange={(zip) => onChange({ ...value, zip })} />
        </div>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const mode =
      o.mode === 'ranges'
        ? { kind: 'ranges' as const, spec: o.spec }
        : o.mode === 'every'
          ? { kind: 'every' as const, n: o.n }
          : o.mode === 'bookmarks'
            ? { kind: 'bookmarks' as const }
            : { kind: 'extract' as const, pages: o.pages };
    const parts = await core.split(f.id, mode, ctx.progress);
    const refs = parts.map((p, i) =>
      makeRef(
        p,
        `${applyTemplate(o.template, { name: baseName(f.name), range: p.label, n: i + 1, tool: 'split' })}.pdf`,
        'application/pdf',
        f.id,
      ),
    );
    if (!o.zip) return refs;
    const zip = await core.zipFiles(refs.map((r) => ({ id: r.id, name: r.name })));
    return [...refs, makeRef(zip, `${baseName(f.name)}-split.zip`, 'application/zip', f.id)];
  },
});
