import type { PageSpec } from '@panna/engine-core';
import { indexesToSpec, makeRef } from '@panna/tool-sdk';
import { useEffect, useState } from 'react';
import { ProgressBar, Slider } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { defineTool, outName, PageGrid, PDF } from './kit.tsx';

interface Opts {
  /** pages to remove */
  selected: number[];
  /** ink share below which a page counts as blank, in percent */
  threshold: number;
}

// ink coverage per file, shared by the canvas (which measures) and the panel (which re-thresholds)
const coverage = new Map<string, number[]>();
const blanks = (cov: number[], threshold: number) => cov.flatMap((c, i) => (c * 100 < threshold ? [i] : []));

export default defineTool<Opts>('remove-blank', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { selected: [], threshold: 0.5 },
  validate: ([f], o) =>
    !f
      ? 'add a pdf first'
      : !o.selected.length
        ? 'no blank pages picked'
        : o.selected.length >= (f.pageCount ?? 0)
          ? 'that would remove every page'
          : null,
  Canvas({ files: [f], value, onChange }) {
    const [progress, setProgress] = useState<number | null>(null);
    const [error, setError] = useState<string>();
    useEffect(() => {
      if (!f) return;
      const known = coverage.get(f.id);
      if (known) return onChange({ ...value, selected: blanks(known, value.threshold) });
      const ctl = new AbortController();
      setProgress(0);
      engines
        .job('core', ctl.signal)
        .then((core) => core.inkCoverage(f.id, (p: number) => setProgress(p)))
        .then((cov) => {
          coverage.set(f.id, cov);
          setProgress(null);
          onChange({ ...value, selected: blanks(cov, value.threshold) });
        })
        .catch((e) => (e as Error).name !== 'AbortError' && setError((e as Error).message));
      return () => ctl.abort();
    }, [f?.id]);
    if (!f) return null;
    if (error) return <p className="pn-hint">couldn’t check the pages: {error}</p>;
    if (progress !== null) return <ProgressBar value={progress} label="looking for blank pages…" />;
    return (
      <PageGrid
        file={f}
        selected={value.selected}
        onChange={(selected) => onChange({ ...value, selected })}
        label="marked pages get removed. tap to change"
      />
    );
  },
  OptionsPanel({ value, onChange, files: [f] }) {
    const cov = f && coverage.get(f.id);
    return (
      <>
        <Slider
          label="blank means less ink than"
          min={0.1}
          max={3}
          step={0.1}
          value={value.threshold}
          format={(v) => `${v.toFixed(1)}%`}
          onChange={(threshold) => onChange({ ...value, threshold, selected: cov ? blanks(cov, threshold) : value.selected })}
        />
        <p className="np-body">
          <span className="mono">{value.selected.length}</span> of <span className="mono">{f?.pageCount ?? 0}</span> pages marked
          {value.selected.length ? `: ${indexesToSpec(value.selected)}` : ''}. scans with specks need a higher value.
        </p>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    // nothing picked only happens in a workflow (the page refuses it): find the blank pages here
    const picked = o.selected.length ? o.selected : blanks(await core.inkCoverage(f.id, (p: number) => ctx.progress(p / 2)), o.threshold);
    if (picked.length >= (f.pageCount ?? 0)) throw new Error('every page looks blank, so nothing was removed');
    const drop = new Set(picked);
    const pages: PageSpec[] = Array.from({ length: f.pageCount ?? 0 }, (_, index) => ({ file: f.id, index })).filter(
      (p) => !drop.has(p.index),
    );
    const out = await core.assemble(pages, ctx.progress);
    return [makeRef(out, outName(f, 'no-blanks'), 'application/pdf', f.id)];
  },
});
