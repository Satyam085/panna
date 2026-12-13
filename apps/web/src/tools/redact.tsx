import type { RedactArea } from '@panna/engine-agpl';
import { makeRef, type WrittenFile } from '@panna/tool-sdk';
import { type CSSProperties, useRef, useState } from 'react';
import { toast } from '../components/Toast.tsx';
import { Icon, TextButton, Toggle } from '../components/ui.tsx';
import { defineTool, outName, PagePreview, PageStepper, PDF } from './kit.tsx';

interface Opts {
  items: RedactArea[];
  page: number;
  images: boolean;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

export default defineTool<Opts>('redact', {
  engines: ['agpl'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { items: [], page: 0, images: true },
  validate: ([f], o) => (!f ? 'add a pdf first' : o.items.length ? null : 'draw a box over what should go'),
  Canvas({ files: [f], value: o, onChange }) {
    const layer = useRef<HTMLDivElement>(null);
    const [draft, setDraft] = useState<RedactArea | null>(null);
    const start = useRef<{ x: number; y: number } | null>(null);
    if (!f) return null;
    const at = (e: React.PointerEvent) => {
      const r = (layer.current as HTMLDivElement).getBoundingClientRect();
      return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
    };
    const span = (a: { x: number; y: number }, b: { x: number; y: number }): RedactArea => ({
      page: o.page,
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x),
      h: Math.abs(a.y - b.y),
    });
    const onPage = o.items.flatMap((a, i) => (a.page === o.page ? [[a, i] as const] : []));
    return (
      <div className="pn-stack">
        <div className="pn-row">
          <PageStepper index={o.page} total={f.pageCount ?? 1} onChange={(page) => onChange({ ...o, page })} />
          <span className="pn-spacer" />
          <TextButton
            onClick={() =>
              onChange({ ...o, items: [...o.items.filter((a) => a.page !== o.page), { page: o.page, x: 0, y: 0, w: 1, h: 1 }] })
            }
          >
            whole page
          </TextButton>
        </div>
        <PagePreview
          file={f}
          index={o.page}
          overlayProps={{
            ref: layer,
            className: 'pn-preview-layer pn-redactor',
            onPointerDown: (e) => {
              if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              start.current = at(e);
              setDraft(span(start.current, start.current));
            },
            onPointerMove: (e) => start.current && setDraft(span(start.current, at(e))),
            onPointerUp: (e) => {
              const s = start.current;
              start.current = null;
              setDraft(null);
              if (!s) return;
              const box = span(s, at(e));
              if (box.w > 0.005 && box.h > 0.005) onChange({ ...o, items: [...o.items, box] });
            },
          }}
        >
          {[...onPage, ...(draft ? [[draft, -1] as const] : [])].map(([a, i]) => (
            <div
              key={i < 0 ? 'draft' : `${a.x}-${a.y}-${i}`}
              className="pn-redbox"
              style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%` } as CSSProperties}
            >
              {i >= 0 && (
                <button
                  type="button"
                  className="pn-redbox-del"
                  aria-label={`remove box ${i + 1}`}
                  onClick={() => onChange({ ...o, items: o.items.filter((_, j) => j !== i) })}
                >
                  <Icon name="close" size={12} />
                </button>
              )}
            </div>
          ))}
        </PagePreview>
        <p className="pn-hint">drag over anything that has to go. it gets cut out of the file for real, then blacked out.</p>
      </div>
    );
  },
  OptionsPanel({ value: o, onChange }) {
    const pages = new Set(o.items.map((a) => a.page)).size;
    return (
      <>
        <p className="np-body">
          <span className="mono">{o.items.length}</span> box{o.items.length === 1 ? '' : 'es'} on <span className="mono">{pages}</span> page
          {pages === 1 ? '' : 's'}.
        </p>
        <Toggle label="also cut covered parts of images" checked={o.images} onChange={(images) => onChange({ ...o, images })} />
        <p className="pn-hint">
          uses mupdf (agpl-3.0), a separate 3.6 mb download the first time. text under a box is removed, not hidden: it can’t be copied or
          searched afterwards.
        </p>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    let out: WrittenFile;
    try {
      const agpl = await ctx.engines.get('agpl');
      out = await agpl.redact(f.id, o.items, { images: o.images }, ctx.progress);
    } catch (e) {
      // the engine can't run here (pack not downloaded and no network, or it failed): flatten instead
      if (ctx.signal.aborted || /password/.test(String(e))) throw e;
      const core = await ctx.engines.get('core');
      out = await core.flattenRedact(f.id, o.items, ctx.progress);
      toast.show({
        kind: 'warning',
        title: 'redacted pages were flattened to pictures',
        body: 'the redaction engine isn’t on this device, so each page with a box became an image: nothing under the boxes survives, but the rest of those pages can’t be selected or searched either.',
      });
    }
    return [makeRef(out, outName(f, 'redacted'), 'application/pdf', f.id)];
  },
});
