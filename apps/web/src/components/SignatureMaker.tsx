// Make a signature by drawing, typing or uploading. Always ends as a trimmed, transparent PNG.
import './signature-fonts.css';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { pickFiles } from '../workspace/intake.ts';
import { Input, PlunkButton, SegmentedControl, TextButton, Toggle } from './ui.tsx';

export const SCRIPT_FONTS = ['Great Vibes', 'Dancing Script', 'Caveat'] as const;
const INKS = [
  ['#0d0d0d', 'black'],
  ['#1b3fa0', 'blue'],
] as const;

export interface MadeSignature {
  png: Blob;
  w: number;
  h: number;
}

/** Crop to the inked area (alpha > 8) plus a little padding. */
export async function trim(c: HTMLCanvasElement | OffscreenCanvas): Promise<MadeSignature | null> {
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const { width: W, height: H } = c;
  const d = ctx.getImageData(0, 0, W, H).data;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if ((d[(y * W + x) * 4 + 3] as number) > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad);
  y1 = Math.min(H - 1, y1 + pad);
  const out = new OffscreenCanvas(x1 - x0 + 1, y1 - y0 + 1);
  (out.getContext('2d') as OffscreenCanvasRenderingContext2D).drawImage(c, -x0, -y0);
  return { png: await out.convertToBlob({ type: 'image/png' }), w: out.width, h: out.height };
}

function DrawPad({ ink, onReady }: { ink: string; onReady(get: (() => Promise<MadeSignature | null>) | null): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [empty, setEmpty] = useState(true);
  useEffect(() => {
    const c = ref.current as HTMLCanvasElement;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);
  useEffect(() => onReady(empty ? null : () => trim(ref.current as HTMLCanvasElement)), [empty, onReady]);

  const last = useRef<{ x: number; y: number; mx: number; my: number } | null>(null);
  const point = (e: PointerEvent | React.PointerEvent) => {
    const r = (ref.current as HTMLCanvasElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure || 0.5 };
  };
  return (
    <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
      <canvas
        ref={ref}
        className="pn-pad"
        aria-label="signature pad: draw with a finger, pen or mouse"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const { x, y } = point(e);
          last.current = { x, y, mx: x, my: y };
        }}
        onPointerMove={(e) => {
          const l = last.current;
          if (!l) return;
          const ctx = (ref.current as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D;
          ctx.strokeStyle = ink;
          // coalesced events give the full-rate path; draw quadratic curves through midpoints
          for (const ev of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
            const { x, y, p } = point(ev);
            const mx = (l.x + x) / 2;
            const my = (l.y + y) / 2;
            ctx.lineWidth = e.pointerType === 'pen' ? 1.2 + p * 2.6 : 2.6;
            ctx.beginPath();
            ctx.moveTo(l.mx, l.my);
            ctx.quadraticCurveTo(l.x, l.y, mx, my);
            ctx.stroke();
            Object.assign(l, { x, y, mx, my });
          }
          setEmpty(false);
        }}
        onPointerUp={() => (last.current = null)}
        onPointerCancel={() => (last.current = null)}
      />
      <div className="pn-row">
        <span className="pn-hint">sign above</span>
        <span className="pn-spacer" />
        <TextButton
          onClick={() => {
            const c = ref.current as HTMLCanvasElement;
            (c.getContext('2d') as CanvasRenderingContext2D).clearRect(0, 0, c.width, c.height);
            setEmpty(true);
          }}
        >
          clear
        </TextButton>
      </div>
    </div>
  );
}

async function typed(text: string, font: string, ink: string) {
  await document.fonts.load(`96px "${font}"`, text);
  const c = new OffscreenCanvas(10, 10);
  let ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.font = `96px "${font}"`;
  const m = ctx.measureText(text);
  c.width = Math.ceil(m.width + 80);
  c.height = 200;
  ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.font = `96px "${font}"`;
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 40, 100);
  return trim(c);
}

/** Uploaded photo/scan of a signature: optionally knock out the paper. */
async function uploaded(file: File, knockout: boolean) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / bmp.width);
  const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  if (knockout) {
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * (d[i] as number) + 0.587 * (d[i + 1] as number) + 0.114 * (d[i + 2] as number);
      // paper → transparent, ink stays, soft ramp between to keep edges smooth
      d[i + 3] = Math.round(Math.min(d[i + 3] as number, lum > 215 ? 0 : lum < 150 ? 255 : ((215 - lum) / 65) * 255));
    }
    ctx.putImageData(img, 0, 0);
  }
  return trim(c);
}

export function SignatureMaker({ onDone, onCancel }: { onDone(s: MadeSignature): void; onCancel(): void }) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [ink, setInk] = useState<string>(INKS[0][0]);
  const [name, setName] = useState('');
  const [font, setFont] = useState<string>(SCRIPT_FONTS[0]);
  const [file, setFile] = useState<File | null>(null);
  const [knockout, setKnockout] = useState(true);
  const [drawn, setDrawn] = useState<(() => Promise<MadeSignature | null>) | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = tab === 'draw' ? !!drawn : tab === 'type' ? !!name.trim() : !!file;

  const done = async () => {
    setBusy(true);
    try {
      const s =
        tab === 'draw' ? await drawn?.() : tab === 'type' ? await typed(name.trim(), font, ink) : file && (await uploaded(file, knockout));
      if (s) onDone(s);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pn-stack">
      <SegmentedControl
        label="how"
        value={tab}
        onChange={setTab}
        options={[
          ['draw', 'draw'],
          ['type', 'type'],
          ['upload', 'upload'],
        ]}
      />
      {tab !== 'upload' && <SegmentedControl label="ink" value={ink} onChange={setInk} options={INKS} />}
      {tab === 'draw' && <DrawPad ink={ink} onReady={(g) => setDrawn(() => g)} />}
      {tab === 'type' && (
        <>
          <Input label="your name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <fieldset className="pn-opt">
            <legend>style</legend>
            <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
              {SCRIPT_FONTS.map((f) => (
                <label key={f} className="np-option np-radio pn-fontpick">
                  <input type="radio" name="sigfont" checked={font === f} onChange={() => setFont(f)} />
                  <span className="np-radio__dot" />
                  <span style={{ fontFamily: `"${f}"`, fontSize: 30, color: 'inherit' }}>{name.trim() || 'your name'}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      {tab === 'upload' && (
        <>
          <div className="pn-row">
            <PlunkButton
              kind="flat"
              onClick={async () => {
                const [f] = await pickFiles('image/*', false);
                if (f) setFile(f);
              }}
            >
              {file ? 'pick another image' : 'pick an image'}
            </PlunkButton>
            {file && <span className="np-body-sm">{file.name}</span>}
          </div>
          <Toggle label="remove the white paper background" checked={knockout} onChange={setKnockout} />
        </>
      )}
      <div className="pn-row" style={{ justifyContent: 'flex-end' }}>
        <PlunkButton kind="flat" onClick={onCancel}>
          cancel
        </PlunkButton>
        <PlunkButton color="cat" disabled={!ready || busy} onClick={done}>
          save signature
        </PlunkButton>
      </div>
    </div>
  );
}
