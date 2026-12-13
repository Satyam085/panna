import { gridPoint, indexesToSpec, makeRef, tileCentres } from '@panna/tool-sdk';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { FileThumb } from '../components/FileRow.tsx';
import { Input, PlunkButton, SegmentedControl, Select, Slider, Toggle } from '../components/ui.tsx';
import { pickFiles } from '../workspace/intake.ts';
import { addFiles, useWorkspace } from '../workspace/store.ts';
import { imageUrl } from '../workspace/thumbs.ts';
import {
  defineTool,
  FONT_CSS,
  FONT_OPTIONS,
  outName,
  PagePreview,
  PDF,
  PositionGrid,
  ScopeField,
  type ScopeValue,
  scopeError,
  scopeIndexes,
  usePageSizes,
} from './kit.tsx';

type FontName = (typeof FONT_OPTIONS)[number][0];
interface Opts extends ScopeValue {
  kind: 'text' | 'image';
  text: string;
  font: FontName;
  fontSize: number;
  color: string;
  imageId?: string;
  imageScale: number;
  opacity: number;
  rotation: number;
  position: string;
  tile: boolean;
}

function useImageUrl(id?: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (id) imageUrl(id).then(setUrl, () => setUrl(undefined));
  }, [id]);
  return url;
}

export default defineTool<Opts>('watermark', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: {
    kind: 'text',
    text: 'confidential',
    font: 'helvetica-bold',
    fontSize: 60,
    color: '#ff426f',
    imageScale: 0.4,
    opacity: 0.3,
    rotation: 45,
    position: 'mc',
    tile: false,
    scope: 'all',
    spec: '',
  },
  validate([f], o) {
    if (o.kind === 'text' && !o.text.trim()) return 'type the watermark text';
    if (o.kind === 'image' && !o.imageId) return 'pick an image';
    return f ? scopeError(o, f.pageCount ?? 0) : null;
  },
  Canvas({ files: [f], value: o }) {
    const sizes = usePageSizes(f?.id);
    const img = useImageUrl(o.kind === 'image' ? o.imageId : undefined);
    const [ar, setAr] = useState(1);
    const s = sizes?.[0];
    if (!f || !s) return null;
    // same geometry as the engine, in points; text width is estimated for the preview
    const w = o.kind === 'text' ? o.text.length * o.fontSize * 0.56 : s.w * o.imageScale;
    const h = o.kind === 'text' ? o.fontSize * 0.72 : w * ar;
    const centres = o.tile ? tileCentres(w, h, s.w, s.h) : [gridPoint(o.position, s.w, s.h, w, h, 36)];
    return (
      <div style={{ maxWidth: 560 }}>
        <PagePreview file={f} index={0}>
          {centres.map(({ cx, cy }, i) => (
            <div
              key={i}
              className="pn-overlay"
              style={
                {
                  left: `${(cx / s.w) * 100}%`,
                  top: `${(1 - cy / s.h) * 100}%`,
                  opacity: o.opacity,
                  transform: `translate(-50%, -50%) rotate(${-o.rotation}deg)`,
                } as CSSProperties
              }
            >
              {o.kind === 'text' ? (
                <span style={{ font: FONT_CSS[o.font], fontSize: `calc(${o.fontSize} * var(--pt))`, color: o.color, whiteSpace: 'pre' }}>
                  {o.text}
                </span>
              ) : img ? (
                <img
                  src={img}
                  alt=""
                  style={{ width: `calc(${w} * var(--pt))`, display: 'block' }}
                  onLoad={(e) => setAr(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)}
                />
              ) : null}
            </div>
          ))}
        </PagePreview>
        <p className="pn-hint" style={{ marginTop: 10 }}>
          preview of page 1
        </p>
      </div>
    );
  },
  OptionsPanel({ value: o, onChange, files: [f] }) {
    const set = (p: Partial<Opts>) => onChange({ ...o, ...p });
    const all = useWorkspace((s) => s.files);
    const images = useMemo(() => all.filter((x) => /^image\/(png|jpeg)$/.test(x.type)), [all]);
    return (
      <>
        <SegmentedControl
          label="watermark"
          value={o.kind}
          onChange={(kind) => set({ kind })}
          options={[
            ['text', 'text'],
            ['image', 'image'],
          ]}
        />
        {o.kind === 'text' ? (
          <>
            <Input label="text" value={o.text} onChange={(e) => set({ text: e.target.value })} />
            <div className="pn-grid2">
              <Select label="font" value={o.font} onChange={(e) => set({ font: e.target.value as FontName })}>
                {FONT_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
              <div className="pn-opt">
                <label className="pn-opt-label" htmlFor="wm-color">
                  colour
                </label>
                <input id="wm-color" className="pn-color" type="color" value={o.color} onChange={(e) => set({ color: e.target.value })} />
              </div>
            </div>
            <Slider
              label="size"
              min={8}
              max={200}
              value={o.fontSize}
              format={(v) => `${v} pt`}
              onChange={(fontSize) => set({ fontSize })}
            />
          </>
        ) : (
          <>
            <div className="pn-row">
              {images.map((im) => (
                <button
                  type="button"
                  key={im.id}
                  className="pn-pick"
                  aria-pressed={o.imageId === im.id}
                  aria-label={`use ${im.name}`}
                  onClick={() => set({ imageId: im.id })}
                >
                  <FileThumb file={im} width={64} />
                </button>
              ))}
              <PlunkButton
                size="sm"
                kind="flat"
                onClick={async () => {
                  const added = await addFiles(await pickFiles('image/png,image/jpeg', false));
                  if (added[0]) set({ imageId: added[0].id });
                }}
              >
                upload png / jpg
              </PlunkButton>
            </div>
            <Slider
              label="width"
              min={0.05}
              max={1}
              step={0.01}
              value={o.imageScale}
              format={(v) => `${Math.round(v * 100)}% of page`}
              onChange={(imageScale) => set({ imageScale })}
            />
          </>
        )}
        <Slider
          label="opacity"
          min={0.05}
          max={1}
          step={0.05}
          value={o.opacity}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(opacity) => set({ opacity })}
        />
        <Slider
          label="rotation"
          min={-90}
          max={90}
          step={5}
          value={o.rotation}
          format={(v) => `${v}°`}
          onChange={(rotation) => set({ rotation })}
        />
        <Toggle label="tile across the page" checked={o.tile} onChange={(tile) => set({ tile })} />
        {!o.tile && <PositionGrid value={o.position} onChange={(position) => set({ position })} />}
        <ScopeField value={o} onChange={(v) => set(v)} total={f?.pageCount} />
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const pages = indexesToSpec(scopeIndexes(o, f.pageCount ?? 0));
    const { scope: _s, spec: _p, ...rest } = o;
    const out = await core.watermark(f.id, { ...rest, imageScale: o.imageScale, pages }, ctx.progress);
    return [makeRef(out, outName(f, 'watermarked'), 'application/pdf', f.id)];
  },
});
