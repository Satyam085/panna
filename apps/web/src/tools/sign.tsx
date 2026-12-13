import { makeRef, type OptionsProps } from '@panna/tool-sdk';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { SignatureMaker } from '../components/SignatureMaker.tsx';
import { toast } from '../components/Toast.tsx';
import { Icon, Input, PlunkButton } from '../components/ui.tsx';
import { db, type Signature } from '../workspace/db.ts';
import { defineTool, outName, PagePreview, PageStepper, PDF, usePageSizes } from './kit.tsx';

type Placed =
  | { key: string; kind: 'sig'; sig: number; page: number; x: number; y: number; w: number; h: number }
  | { key: string; kind: 'text'; text: string; page: number; x: number; y: number; size: number };

interface Opts {
  items: Placed[];
  page: number;
  active: string | null;
}

// ---- saved signatures (IndexedDB) with object URLs for display ----
type Saved = Signature & { id: number; url: string };
let cache: Saved[] | null = null;
const listeners = new Set<(s: Saved[]) => void>();
async function loadSigs() {
  if (!cache) {
    const all = (await (await db).getAll('signatures')) as (Signature & { id: number })[];
    cache = all.map((s) => ({ ...s, url: URL.createObjectURL(s.png) }));
  }
  return cache;
}
function emit() {
  for (const l of listeners) l(cache ?? []);
}
function useSigs() {
  const [sigs, setSigs] = useState<Saved[]>(cache ?? []);
  useEffect(() => {
    listeners.add(setSigs);
    loadSigs().then(setSigs);
    return () => void listeners.delete(setSigs);
  }, []);
  return sigs;
}
async function saveSig(s: Omit<Signature, 'id' | 'createdAt'>) {
  const id = (await (await db).add('signatures', { ...s, createdAt: Date.now() } as Signature)) as number;
  (await loadSigs()).push({ ...s, id, createdAt: Date.now(), url: URL.createObjectURL(s.png) });
  emit();
  return id;
}
async function deleteSig(id: number) {
  await (await db).delete('signatures', id);
  const s = cache?.find((x) => x.id === id);
  if (s) URL.revokeObjectURL(s.url);
  cache = (cache ?? []).filter((x) => x.id !== id);
  emit();
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const today = () => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());

function Canvas({ files: [f], value: o, onChange }: OptionsProps<Opts>) {
  const sigs = useSigs();
  const sizes = usePageSizes(f?.id);
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ key: string; mode: 'move' | 'size'; pointer: number; x: number; y: number; it: Placed } | null>(null);
  if (!f) return null;
  const page = Math.min(o.page, (f.pageCount ?? 1) - 1);
  const s = sizes?.[page];
  const active = o.items.find((i) => i.key === o.active);
  const update = (key: string, patch: Partial<Placed>) =>
    onChange({ ...o, items: o.items.map((i) => (i.key === key ? ({ ...i, ...patch } as Placed) : i)) });

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const r = layer.current?.getBoundingClientRect();
    if (!d || !r || d.pointer !== e.pointerId) return;
    const dx = (e.clientX - d.x) / r.width;
    const dy = (e.clientY - d.y) / r.height;
    const it = d.it;
    if (d.mode === 'move') {
      const w = it.kind === 'sig' ? it.w : 0.05;
      const h = it.kind === 'sig' ? it.h : 0.02;
      update(it.key, { x: clamp(it.x + dx, 0, 1 - w), y: clamp(it.y + dy, 0, 1 - h) });
    } else if (it.kind === 'sig') {
      const w = clamp(it.w + dx, 0.03, 1 - it.x);
      update(it.key, { w, h: (it.h / it.w) * w });
    } else if (s) update(it.key, { size: clamp(it.size + (dy * s.h) / 1.2, 5, 72) });
  };

  return (
    <div className="pn-stack" style={{ '--gap': '15px', maxWidth: 560 } as CSSProperties}>
      <div className="pn-row">
        <PageStepper index={page} total={f.pageCount ?? 1} onChange={(p) => onChange({ ...o, page: p, active: null })} />
        <span className="pn-spacer" />
        {active && (
          <>
            <PlunkButton
              size="sm"
              kind="flat"
              icon={<Icon name="duplicate" size={14} />}
              onClick={() => {
                const copies = Array.from({ length: f.pageCount ?? 1 }, (_, p) => p)
                  .filter((p) => p !== active.page && !o.items.some((i) => i.page === p && i.x === active.x && i.y === active.y))
                  .map((p) => ({ ...active, key: crypto.randomUUID(), page: p }));
                onChange({ ...o, items: [...o.items, ...copies] });
                toast.ok(`copied to ${copies.length} more page${copies.length === 1 ? '' : 's'}`);
              }}
            >
              every page
            </PlunkButton>
            <PlunkButton
              size="sm"
              kind="flat"
              icon={<Icon name="trash" size={14} />}
              onClick={() => onChange({ ...o, items: o.items.filter((i) => i.key !== active.key), active: null })}
            >
              remove
            </PlunkButton>
          </>
        )}
      </div>
      <PagePreview
        file={f}
        index={page}
        overlayProps={{
          ref: layer,
          onPointerMove: onMove,
          onPointerUp: () => (drag.current = null),
          onPointerCancel: () => (drag.current = null),
          onPointerDown: (e) => e.target === e.currentTarget && onChange({ ...o, active: null }),
        }}
      >
        {o.items
          .filter((i) => i.page === page)
          .map((it) => {
            const start = (mode: 'move' | 'size') => (e: React.PointerEvent) => {
              e.stopPropagation();
              layer.current?.setPointerCapture(e.pointerId);
              drag.current = { key: it.key, mode, pointer: e.pointerId, x: e.clientX, y: e.clientY, it };
              if (o.active !== it.key) onChange({ ...o, active: it.key });
            };
            const keys = (e: React.KeyboardEvent) => {
              const step = e.shiftKey ? 0.05 : 0.005;
              const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
              if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                return onChange({ ...o, items: o.items.filter((i) => i.key !== it.key), active: null });
              }
              if (!d) return;
              e.preventDefault();
              update(it.key, { x: clamp(it.x + (d[0] ?? 0), 0, 0.99), y: clamp(it.y + (d[1] ?? 0), 0, 0.99) });
            };
            const sig = it.kind === 'sig' ? sigs.find((x) => x.id === it.sig) : undefined;
            return (
              <div
                key={it.key}
                className="pn-placed"
                data-active={o.active === it.key || undefined}
                style={{
                  left: `${it.x * 100}%`,
                  top: `${it.y * 100}%`,
                  ...(it.kind === 'sig' ? { width: `${it.w * 100}%`, height: `${it.h * 100}%` } : {}),
                }}
              >
                <button
                  type="button"
                  className="pn-placed-body"
                  aria-label={`${it.kind === 'sig' ? 'signature' : it.text}: drag or use arrow keys to move, delete to remove`}
                  onPointerDown={start('move')}
                  onKeyDown={keys}
                  onFocus={() => o.active !== it.key && onChange({ ...o, active: it.key })}
                >
                  {it.kind === 'sig' ? (
                    sig && <img src={sig.url} alt="" draggable={false} />
                  ) : (
                    <span style={{ fontSize: `calc(${it.size} * var(--pt))` }}>{it.text}</span>
                  )}
                </button>
                <span className="pn-handle" data-corner="se" aria-hidden="true" onPointerDown={start('size')} />
              </div>
            );
          })}
      </PagePreview>
    </div>
  );
}

function OptionsPanel({ files: [f], value: o, onChange }: OptionsProps<Opts>) {
  const sigs = useSigs();
  const sizes = usePageSizes(f?.id);
  const [making, setMaking] = useState(false);
  const [text, setText] = useState('');
  const page = Math.min(o.page, (f?.pageCount ?? 1) - 1);
  const s = sizes?.[page];

  const place = (sig: Saved) => {
    if (!s) return;
    const w = 0.3;
    const h = (w * s.w * sig.h) / (sig.w * s.h);
    const item: Placed = { key: crypto.randomUUID(), kind: 'sig', sig: sig.id, page, x: 0.6, y: clamp(0.8 - h, 0, 1 - h), w, h };
    onChange({ ...o, items: [...o.items, item], active: item.key });
  };
  const placeText = (t: string, size = 11) => {
    const item: Placed = { key: crypto.randomUUID(), kind: 'text', text: t, page, x: 0.6, y: 0.85, size };
    onChange({ ...o, items: [...o.items, item], active: item.key });
  };

  return (
    <>
      <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
        <p className="pn-opt-label">your signatures · tap to place</p>
        <div className="pn-row">
          {sigs.map((sig) => (
            <div key={sig.id} className="pn-sig">
              <button type="button" className="pn-sig-face" onClick={() => place(sig)} aria-label="place this signature">
                <img src={sig.url} alt="" />
              </button>
              <button
                type="button"
                className="pn-iconbtn pn-sig-del"
                aria-label="delete this saved signature"
                onClick={() => deleteSig(sig.id)}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
          <PlunkButton size="sm" color="cat" icon={<Icon name="plus" size={14} />} onClick={() => setMaking(true)}>
            new signature
          </PlunkButton>
        </div>
        <p className="pn-hint">saved on this device only.</p>
      </div>
      <div className="pn-row">
        <PlunkButton size="sm" kind="flat" onClick={() => placeText(today())}>
          add today’s date
        </PlunkButton>
      </div>
      <div className="pn-row" style={{ alignItems: 'flex-end' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Input label="other text (name, initials…)" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <PlunkButton
          size="sm"
          kind="flat"
          disabled={!text.trim()}
          onClick={() => {
            placeText(text.trim());
            setText('');
          }}
        >
          add
        </PlunkButton>
      </div>
      <p className="np-body-sm">
        <span className="mono">{o.items.length}</span> item{o.items.length === 1 ? '' : 's'} placed. drag the corner to resize.
      </p>
      <Dialog open={making} onClose={() => setMaking(false)} title="new signature">
        {making && (
          <SignatureMaker
            onCancel={() => setMaking(false)}
            onDone={async (made) => {
              const id = await saveSig(made);
              setMaking(false);
              const sig = (await loadSigs()).find((x) => x.id === id);
              if (sig) place(sig);
            }}
          />
        )}
      </Dialog>
    </>
  );
}

export default defineTool<Opts>('sign', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  defaultOptions: { items: [], page: 0, active: null },
  validate: (_f, o) => (o.items.length ? null : 'place a signature on the page'),
  Canvas,
  OptionsPanel,
  async run([f], o, ctx) {
    if (!f) return [];
    const bytes = new Map<number, Uint8Array>();
    for (const it of o.items)
      if (it.kind === 'sig' && !bytes.has(it.sig)) {
        const s = await (await db).get('signatures', it.sig);
        if (!s) throw new Error('a placed signature was deleted — place it again');
        bytes.set(it.sig, new Uint8Array(await s.png.arrayBuffer()));
      }
    const core = await ctx.engines.get('core');
    const out = await core.stamp(
      f.id,
      o.items.map((it) =>
        it.kind === 'sig'
          ? { kind: 'image' as const, page: it.page, x: it.x, y: it.y, w: it.w, h: it.h, png: bytes.get(it.sig) as Uint8Array }
          : { kind: 'text' as const, page: it.page, x: it.x, y: it.y, text: it.text, size: it.size, color: '#0d0d0d' },
      ),
      ctx.progress,
    );
    return [makeRef(out, outName(f, 'signed'), 'application/pdf', f.id)];
  },
});
