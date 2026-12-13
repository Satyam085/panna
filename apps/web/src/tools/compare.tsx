import type { Comparison, Mark } from '@panna/engine-core';
import { type FileRef, makeRef } from '@panna/tool-sdk';
import { type CSSProperties, Fragment, useEffect, useRef, useState } from 'react';
import { ProgressBar, Toggle } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { defineTool, outName, PagePreview, PDF } from './kit.tsx';

const cache = new Map<string, Comparison>();
const RED = '#ff426f';
const GREEN = '#06c270';

function Marks({ marks, kind }: { marks: Mark[]; kind: '-' | '+' }) {
  return marks.map((m, i) => (
    <span
      key={i}
      className="pn-mark"
      data-kind={kind}
      style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` } as CSSProperties}
    />
  ));
}

/** Pink pixels where the two pages differ; computed when the row scrolls near. */
function PixelDiff({ a, b, index }: { a: FileRef; b: FileRef; index: number }) {
  const ref = useRef<HTMLImageElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    let made: string | undefined;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        io.disconnect();
        engines
          .get('core')
          .then((c) => c.pixelDiff(a.id, b.id, index, 640))
          .then(
            (r) => {
              if (!live) return;
              made = URL.createObjectURL(r.png);
              setUrl(made);
            },
            () => {},
          );
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [a.id, b.id, index]);
  return <img ref={ref} className="pn-pixdiff" src={url} alt="" />;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default defineTool<{ visual: boolean }>('compare', {
  engines: ['core'],
  accepts: PDF,
  multiInput: true,
  defaultOptions: { visual: false },
  validate: (files) => (files.length === 2 ? null : files.length < 2 ? 'add the old version and the new one' : 'compare takes two files'),
  Canvas({ files: [a, b], value: o }) {
    const key = a && b ? `${a.id}:${b.id}` : '';
    const [res, setRes] = useState(() => cache.get(key));
    useEffect(() => {
      setRes(cache.get(key));
      if (!a || !b || cache.has(key)) return;
      const ctl = new AbortController();
      engines
        .job('core', ctl.signal)
        .then((c) => c.compare(a.id, b.id))
        .then(
          (r) => {
            cache.set(key, r);
            setRes(r);
          },
          () => {},
        );
      return () => ctl.abort();
    }, [a, b, key]);
    if (!a || !b) return <p className="np-body">add the old version first, then the new one. you can swap them in the file list.</p>;
    if (!res) return <ProgressBar value={null} label="reading both files" />;
    const out = res.removed.length;
    const inn = res.added.length;
    const rows = Math.max(...res.pages);
    return (
      <div className="pn-stack">
        <p className="np-body" aria-live="polite">
          {res.tooDifferent
            ? 'these are too different to compare word by word. the pixel view still shows what changed.'
            : res.changes.length
              ? `${plural(res.changes.length, 'change')}: ${plural(out, 'word')} out, ${inn} in.`
              : 'same words on every page.'}
          {res.pages[0] !== res.pages[1] && ` the new one has ${plural(res.pages[1], 'page')}, the old one ${res.pages[0]}.`}
        </p>
        {res.changes.length > 0 && (
          <details className="pn-changes-box" open={res.changes.length <= 12}>
            <summary className="np-eyebrow">every change</summary>
            <ol className="pn-changes">
              {res.changes.map((c, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className="pn-change"
                    onClick={() => document.getElementById(`cmp-${c.pageB}`)?.scrollIntoView({ block: 'start' })}
                  >
                    <span className="mono">p{c.pageB + 1}</span>
                    {c.old && <del>{c.old}</del>}
                    {c.new && <ins>{c.new}</ins>}
                  </button>
                </li>
              ))}
            </ol>
          </details>
        )}
        <div className="pn-compare">
          <p className="np-eyebrow pn-compare-head">old · {a.name}</p>
          <p className="np-eyebrow pn-compare-head">new · {b.name}</p>
          {Array.from({ length: rows }, (_, i) => (
            <Fragment key={i}>
              {[a, b].map((f, side) =>
                i < (res.pages[side] ?? 0) ? (
                  <div key={f.id} id={side ? undefined : `cmp-${i}`} className="pn-compare-page">
                    <PagePreview file={f} index={i} width={640}>
                      <Marks marks={(side ? res.added : res.removed).filter((m) => m.page === i)} kind={side ? '+' : '-'} />
                      {o.visual && side === 1 && i < Math.min(...res.pages) && <PixelDiff a={a} b={b} index={i} />}
                    </PagePreview>
                  </div>
                ) : (
                  <p key={f.id} className="pn-hint pn-compare-none">
                    no page {i + 1}
                  </p>
                ),
              )}
            </Fragment>
          ))}
        </div>
      </div>
    );
  },
  OptionsPanel({ value, onChange }) {
    return (
      <>
        <p className="np-body">
          <span className="pn-swatch" style={{ background: RED }} /> removed from the old one
          <br />
          <span className="pn-swatch" style={{ background: GREEN }} /> added in the new one
        </p>
        <Toggle label="show pixel differences" checked={value.visual} onChange={(visual) => onChange({ visual })} />
        <p className="pn-hint">
          pixel differences catch what words can’t: moved images, colours, signatures. pink marks every changed pixel.
        </p>
        <p className="pn-hint">process saves both files with the changes highlighted.</p>
      </>
    );
  },
  async run([a, b], _o, ctx) {
    if (!a || !b) return [];
    const core = await ctx.engines.get('core');
    const r = cache.get(`${a.id}:${b.id}`) ?? (await core.compare(a.id, b.id));
    if (r.tooDifferent) throw new Error('these are too different to highlight word by word');
    const boxes = (marks: Mark[], fill: string) => marks.map((m) => ({ kind: 'rect' as const, ...m, fill, opacity: 0.35 }));
    ctx.progress(0.3, 'highlighting');
    const [outA, outB] = await Promise.all([core.stamp(a.id, boxes(r.removed, RED)), core.stamp(b.id, boxes(r.added, GREEN))]);
    return [makeRef(outA, outName(a, 'removed'), 'application/pdf', a.id), makeRef(outB, outName(b, 'added'), 'application/pdf', b.id)];
  },
});
