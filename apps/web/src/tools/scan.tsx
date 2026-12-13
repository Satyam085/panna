import type { ScanFilter } from '@panna/engine-core';
import type { Lang } from '@panna/engine-ocr';
import { detectQuad, FULL_FRAME, grayOf, makeRef, type Quad } from '@panna/tool-sdk';
import * as Comlink from 'comlink';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Checkbox, PlunkButton, SegmentedControl, TextButton, Toggle } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { defineTool } from './kit.tsx';

interface Page {
  key: string;
  photo: Blob;
  src: string;
  quad: Quad | null;
  /** the straightened page, and the settings it was made with */
  out?: Blob;
  preview?: string;
  sig?: string;
}
interface Opts {
  pages: Page[];
  filter: ScanFilter;
  auto: boolean;
  ocr: boolean;
  langs: Lang[];
}

const sigOf = (p: Page, f: ScanFilter) => `${f}:${p.quad?.join() ?? 'full'}`;
const CORNERS = ['top left', 'top right', 'bottom right', 'bottom left'];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const points = (q: Quad) => [0, 1, 2, 3].map((i) => `${q[2 * i]},${q[2 * i + 1]}`).join(' ');

/** Live camera with the page outline drawn over it; captures when the outline holds still. */
function Camera({ auto, onCapture }: { auto: boolean; onCapture(photo: Blob, quad: Quad | null): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'live' | 'denied' | 'none'>('starting');
  const [quad, setQuad] = useState<Quad | null>(null);
  const [flash, setFlash] = useState(0);
  const [ar, setAr] = useState(4 / 3);
  const latest = useRef({ quad, auto, onCapture });
  latest.current = { quad, auto, onCapture };

  const capture = async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const frame = await createImageBitmap(v);
    const q = latest.current.quad;
    setFlash((n) => n + 1);
    navigator.vibrate?.(20);
    const core = await engines.get('core');
    latest.current.onCapture(await core.photo(Comlink.transfer(frame, [frame])), q);
  };
  const shoot = useRef(capture);
  shoot.current = capture;

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return setState('none');
    let stream: MediaStream | undefined;
    let gone = false;
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } })
      .then(async (s) => {
        stream = s;
        const v = video.current;
        if (gone || !v) return;
        v.srcObject = s;
        await v.play();
        setAr(v.videoWidth / v.videoHeight || 4 / 3);
        setState('live');
      })
      .catch((e: Error) => !gone && setState(e.name === 'NotAllowedError' ? 'denied' : 'none'));
    return () => {
      gone = true;
      for (const t of stream?.getTracks() ?? []) t.stop();
    };
  }, []);

  // find the page about 8 times a second on a 192px copy of the frame (a few ms of work)
  useEffect(() => {
    if (state !== 'live') return;
    const ctx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
    let raf = 0;
    let last = 0;
    let steady = 0;
    let prev: Quad | null = null;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const v = video.current;
      if (!v?.videoWidth || t - last < 125) return;
      last = t;
      const w = 192;
      const h = Math.round((w * v.videoHeight) / v.videoWidth);
      if (ctx.canvas.width !== w || ctx.canvas.height !== h) [ctx.canvas.width, ctx.canvas.height] = [w, h];
      ctx.drawImage(v, 0, 0, w, h);
      const q = detectQuad(grayOf(ctx.getImageData(0, 0, w, h).data), w, h);
      setQuad(q);
      const p = prev;
      steady = q && p && q.every((c, i) => Math.abs(c - (p[i] ?? 0)) < 0.012) ? steady + 1 : Math.min(steady, 0);
      prev = q;
      if (latest.current.auto && steady >= 8) {
        steady = -16; // a two-second pause before the next automatic shot
        void shoot.current();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  if (state === 'denied' || state === 'none')
    return (
      <p className="np-body" role="status">
        {state === 'denied'
          ? 'panna isn’t allowed to use the camera. allow it in the browser’s site settings, or use the camera app below.'
          : 'no camera here. use the camera app or pick photos below.'}
      </p>
    );
  return (
    <div className="pn-stack">
      <div className="pn-cam" style={{ aspectRatio: ar } as CSSProperties}>
        <video ref={video} playsInline muted autoPlay aria-label="camera" />
        {quad && (
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={points(quad)} />
          </svg>
        )}
        {flash > 0 && <div key={flash} className="pn-cam-flash" />}
      </div>
      <div className="pn-cam-bar">
        <span className="np-body-sm" aria-live="polite">
          {state === 'starting'
            ? 'starting the camera…'
            : quad
              ? auto
                ? 'page found. hold still…'
                : 'page found'
              : 'looking for the page edges'}
        </span>
        <button type="button" className="pn-shutter" aria-label="capture page" disabled={state !== 'live'} onClick={() => void capture()} />
      </div>
    </div>
  );
}

/** Drag (or arrow-key) the four corners of the page in the photo. */
function Corners({ page, onDone }: { page: Page; onDone(q: Quad): void }) {
  const [q, setQ] = useState<Quad>(page.quad ?? [0.05, 0.05, 0.95, 0.05, 0.95, 0.95, 0.05, 0.95]);
  const [ar, setAr] = useState<number>();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const move = (i: number, x: number, y: number) =>
    setQ((prev) => prev.map((v, k) => (k === 2 * i ? clamp(x) : k === 2 * i + 1 ? clamp(y) : v)) as Quad);
  return (
    <div className="pn-stack">
      <div
        ref={box}
        className="pn-corners"
        style={{ aspectRatio: ar } as CSSProperties}
        onPointerMove={(e) => {
          const r = box.current?.getBoundingClientRect();
          if (drag.current !== null && r) move(drag.current, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <img
          src={page.src}
          alt="your capture, with the page outline"
          draggable={false}
          onLoad={(e) => setAr(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
        />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={points(q)} />
        </svg>
        {CORNERS.map((name, i) => (
          <button
            key={name}
            type="button"
            className="pn-handle pn-corner"
            aria-label={`${name} corner, arrow keys move it`}
            style={{ left: `${(q[2 * i] ?? 0) * 100}%`, top: `${(q[2 * i + 1] ?? 0) * 100}%` }}
            onPointerDown={(e) => {
              box.current?.setPointerCapture(e.pointerId);
              drag.current = i;
            }}
            onKeyDown={(e) => {
              const d = e.shiftKey ? 0.02 : 0.004;
              const step = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
              if (!step) return;
              e.preventDefault();
              move(i, (q[2 * i] ?? 0) + (step[0] ?? 0), (q[2 * i + 1] ?? 0) + (step[1] ?? 0));
            }}
          />
        ))}
      </div>
      <div className="pn-row">
        <TextButton onClick={() => setQ(FULL_FRAME)}>whole photo</TextButton>
        <span className="pn-spacer" />
        <PlunkButton onClick={() => onDone(q)}>done</PlunkButton>
      </div>
    </div>
  );
}

function PhotoInput({ camera, onPick }: { camera?: boolean; onPick(files: File[]): void }) {
  return (
    <label className="pn-filebtn">
      <input
        type="file"
        accept="image/*"
        className="vh"
        multiple={!camera}
        {...(camera ? { capture: 'environment' } : {})}
        onChange={(e) => {
          onPick([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      {camera ? 'use the camera app' : 'pick photos'}
    </label>
  );
}

export default defineTool<Opts>('scan', {
  engines: ['core'],
  accepts: ['image/*'],
  multiInput: true,
  noFiles: true,
  defaultOptions: { pages: [], filter: 'magic', auto: true, ocr: false, langs: ['eng'] },
  validate: (_f, o) =>
    !o.pages.length ? 'capture or pick at least one page' : o.ocr && !o.langs.length ? 'pick a language to read' : null,
  Canvas({ value: o, onChange }) {
    const [view, setView] = useState<string>(o.pages.length ? 'pages' : 'camera');
    const cur = useRef(o);
    cur.current = o;
    const setPages = (fn: (p: Page[]) => Page[]) => onChange({ ...cur.current, pages: fn(cur.current.pages) });
    const add = (photo: Blob, quad: Quad | null) =>
      setPages((ps) => [...ps, { key: crypto.randomUUID(), photo, src: URL.createObjectURL(photo), quad }]);

    // straighten pages whose corners or filter changed since they were last made
    const inflight = useRef(new Set<string>());
    useEffect(() => {
      for (const p of o.pages) {
        const sig = sigOf(p, o.filter);
        const job = `${p.key}:${sig}`;
        if (p.sig === sig || inflight.current.has(job)) continue;
        inflight.current.add(job);
        engines
          .get('core')
          .then((c) => c.scanPage(p.photo, p.quad, o.filter))
          .then((out) => {
            const now = cur.current.pages.find((x) => x.key === p.key);
            if (!now || sigOf(now, cur.current.filter) !== sig) return;
            if (now.preview) URL.revokeObjectURL(now.preview);
            const preview = URL.createObjectURL(out);
            setPages((ps) => ps.map((x) => (x.key === p.key ? { ...x, out, preview, sig } : x)));
          })
          .catch(() => {})
          .finally(() => inflight.current.delete(job));
      }
    }, [o.pages, o.filter]);

    const pickPhotos = async (files: File[]) => {
      const core = await engines.get('core');
      for (const f of files) add(f, await core.findQuad(f).catch(() => null));
      if (files.length) setView('pages');
    };
    const adjusting = o.pages.find((p) => p.key === view);

    if (adjusting)
      return (
        <Corners
          page={adjusting}
          onDone={(quad) => {
            setPages((ps) => ps.map((p) => (p.key === adjusting.key ? { ...p, quad } : p)));
            setView('pages');
          }}
        />
      );
    return (
      <div className="pn-stack">
        {view === 'camera' ? (
          <Camera auto={o.auto} onCapture={add} />
        ) : (
          <ol className="pn-scan-pages">
            {o.pages.map((p, i) => (
              <li key={p.key}>
                {p.preview ? (
                  <img src={p.preview} alt={`page ${i + 1}`} />
                ) : (
                  <div className="pn-scan-wait" role="status">
                    straightening…
                  </div>
                )}
                <div className="pn-row" style={{ '--gap': '12px' } as CSSProperties}>
                  <span className="mono np-body-sm">{i + 1}</span>
                  <span className="pn-spacer" />
                  <TextButton aria-label={`fix the corners of page ${i + 1}`} onClick={() => setView(p.key)}>
                    corners
                  </TextButton>
                  <TextButton
                    aria-label={`remove page ${i + 1}`}
                    onClick={() => {
                      URL.revokeObjectURL(p.src);
                      if (p.preview) URL.revokeObjectURL(p.preview);
                      setPages((ps) => ps.filter((x) => x.key !== p.key));
                    }}
                  >
                    remove
                  </TextButton>
                </div>
              </li>
            ))}
          </ol>
        )}
        <div className="pn-row pn-wrap">
          {view === 'camera' ? (
            o.pages.length > 0 && (
              <PlunkButton onClick={() => setView('pages')}>
                review {o.pages.length} page{o.pages.length === 1 ? '' : 's'}
              </PlunkButton>
            )
          ) : (
            <PlunkButton onClick={() => setView('camera')}>add pages</PlunkButton>
          )}
          <PhotoInput camera onPick={pickPhotos} />
          <PhotoInput onPick={pickPhotos} />
        </div>
      </div>
    );
  },
  OptionsPanel({ value: o, onChange }) {
    return (
      <>
        <SegmentedControl
          label="look"
          value={o.filter}
          onChange={(filter) => onChange({ ...o, filter })}
          options={[
            ['magic', 'magic colour'],
            ['bw', 'b&w'],
            ['original', 'original'],
          ]}
        />
        <Toggle label="capture when the page holds still" checked={o.auto} onChange={(auto) => onChange({ ...o, auto })} />
        <Toggle label="make it searchable (ocr)" checked={o.ocr} onChange={(ocr) => onChange({ ...o, ocr })} />
        {o.ocr && (
          <fieldset className="pn-fieldset">
            <legend className="pn-opt-label">languages</legend>
            {(
              [
                ['eng', 'english'],
                ['guj', 'gujarati · ગુજરાતી'],
                ['hin', 'hindi · हिन्दी'],
              ] as const
            ).map(([l, label]) => (
              <Checkbox
                key={l}
                label={label}
                checked={o.langs.includes(l)}
                onChange={(on) => onChange({ ...o, langs: on ? [...o.langs, l] : o.langs.filter((x) => x !== l) })}
              />
            ))}
          </fieldset>
        )}
        <p className="pn-hint">photos never leave this device. pages are straightened and cleaned here, then saved as one pdf.</p>
      </>
    );
  },
  async run(_files, o, ctx) {
    const core = await ctx.engines.get('core');
    const ids: string[] = [];
    for (const [i, p] of o.pages.entries()) {
      ctx.progress((0.6 * i) / o.pages.length, `page ${i + 1} of ${o.pages.length}`);
      const jpg = p.out && p.sig === sigOf(p, o.filter) ? p.out : await core.scanPage(p.photo, p.quad, o.filter);
      const id = crypto.randomUUID();
      await core.importFile(new File([jpg], `scan-${i + 1}.jpg`, { type: 'image/jpeg' }), id);
      ids.push(id);
    }
    ctx.progress(0.65, 'making the pdf');
    // every page as long as a4, in the sheet's own proportions, whatever the camera's resolution
    let out = await core.imagesToPdf(ids, { pageSize: 'fit', margin: 0, orientation: 'auto', longSide: 842 });
    if (o.ocr) {
      const { ocrFile } = await import('./ocr.tsx');
      out = await ocrFile(
        out.id,
        { langs: o.langs, output: 'pdf', deskew: false, skipText: false },
        {
          ...ctx,
          progress: (p, label) => ctx.progress(0.7 + 0.3 * p, label),
        },
      );
    }
    const when = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
    return [makeRef(out, `scan-${when}.pdf`, 'application/pdf')];
  },
});
