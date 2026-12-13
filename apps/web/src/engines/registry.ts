// Engine registry: one Comlink proxy per engine worker, created on first use.
// - shared lane (`get`): UI work such as thumbnails, one long-lived worker per engine
// - job lane (`job`): cancellable tool runs; pooled up to hardwareConcurrency-1 (max 4);
//   aborting a job terminates its worker, which is the only reliable way to stop WASM
// - any worker idle for 60 s is terminated to free memory
// - the first use of an engine with a download (qpdf, ocr, …) shows a progress toast
import type { AgplApi } from '@panna/engine-agpl';
import type { CoreApi } from '@panna/engine-core';
import type { OcrApi } from '@panna/engine-ocr';
import type { EngineApis, EngineId, EngineRegistry } from '@panna/tool-sdk';
import { formatBytes, packBytes } from '@panna/tool-sdk';
import * as Comlink from 'comlink';
import { toast } from '../components/Toast.tsx';
import { installPacks, isPackCached } from './install.ts';
import { manifest } from './manifest.ts';

declare module '@panna/tool-sdk' {
  interface EngineApis {
    core: Comlink.Remote<CoreApi>;
    agpl: Comlink.Remote<AgplApi>;
    ocr: Comlink.Remote<OcrApi>;
  }
}

const SPAWN: Partial<Record<EngineId, () => Worker>> = {
  core: () => new Worker(new URL('./workers/core.ts', import.meta.url), { type: 'module', name: 'panna-core' }),
  agpl: () => new Worker(new URL('./workers/agpl.ts', import.meta.url), { type: 'module', name: 'panna-agpl' }),
  ocr: () => new Worker(new URL('./workers/ocr.ts', import.meta.url), { type: 'module', name: 'panna-ocr' }),
};

/** Packs that must be on the device before the engine starts (core loads its data lazily). */
const PACKS: Partial<Record<EngineId, string[]>> = { agpl: ['agpl'], ocr: ['ocr'] };

export const POOL_MAX = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
const IDLE_MS = 60_000;

interface Slot {
  worker: Worker;
  remote: Comlink.Remote<Record<string, (...a: unknown[]) => Promise<unknown>>>;
  busy: number;
  shared: boolean;
  idle?: ReturnType<typeof setTimeout>;
  dead?: boolean;
}
const slots = new Map<EngineId, Slot[]>();
function list(id: EngineId) {
  let l = slots.get(id);
  if (!l) slots.set(id, (l = []));
  return l;
}

function spawn(id: EngineId, shared: boolean): Slot {
  const make = SPAWN[id];
  if (!make) throw new Error(`the ${id} engine isn't available in this build`);
  const worker = make();
  const slot: Slot = { worker, remote: Comlink.wrap(worker), busy: 0, shared };
  worker.addEventListener('error', () => kill(id, slot));
  list(id).push(slot);
  arm(id, slot);
  return slot;
}

function kill(id: EngineId, slot: Slot) {
  if (slot.dead) return;
  slot.dead = true;
  clearTimeout(slot.idle);
  slot.worker.terminate();
  slots.set(
    id,
    list(id).filter((s) => s !== slot),
  );
}

function arm(id: EngineId, slot: Slot) {
  clearTimeout(slot.idle);
  if (slot.busy === 0 && !slot.dead) slot.idle = setTimeout(() => kill(id, slot), IDLE_MS);
}

const abortError = () => new DOMException('cancelled', 'AbortError');

/** Proxy that counts each call as work on the slot, auto-proxies callbacks, and obeys `signal`. */
function tracked<T>(id: EngineId, slot: Slot, signal?: AbortSignal): T {
  return new Proxy(
    {},
    {
      get: (_, method) => {
        if (method === 'then' || typeof method !== 'string') return undefined; // not a thenable
        return (...args: unknown[]) => {
          if (signal?.aborted) return Promise.reject(abortError());
          if (slot.dead) return Promise.reject(new Error('engine stopped'));
          slot.busy++;
          clearTimeout(slot.idle);
          const wrapped = args.map((a) => (typeof a === 'function' ? Comlink.proxy(a as () => void) : a));
          return new Promise((resolve, reject) => {
            const onAbort = () => {
              kill(id, slot);
              reject(abortError());
            };
            signal?.addEventListener('abort', onAbort, { once: true });
            (slot.remote[method] as (...a: unknown[]) => Promise<unknown>)(...wrapped)
              .then(resolve, reject)
              .finally(() => {
                signal?.removeEventListener('abort', onAbort);
                slot.busy--;
                arm(id, slot);
              });
          });
        };
      },
    },
  ) as T;
}

const ensuring = new Map<string, Promise<void>>();
/** Download the engine's packs once, with a progress toast. */
function ensurePacks(id: EngineId): Promise<void> {
  const packs = PACKS[id] ?? [];
  const key = packs.join();
  if (!packs.length) return Promise.resolve();
  let p = ensuring.get(key);
  if (!p) {
    p = (async () => {
      const missing: string[] = [];
      for (const pack of packs) if (!(await isPackCached(pack))) missing.push(pack);
      if (!missing.length) return;
      const bytes = missing.reduce((n, k) => n + (manifest.packs[k] ? packBytes(manifest.packs[k]) : 0), 0);
      const label = missing.map((k) => manifest.packs[k]?.label ?? k).join(' + ');
      const t = toast.show({ kind: 'info', title: `getting ${label} ready`, body: formatBytes(bytes), progress: 0 });
      try {
        await installPacks(missing, (done, total) => toast.update(t, { progress: total ? done / total : null }));
      } finally {
        toast.dismiss(t);
      }
    })();
    ensuring.set(key, p);
    p.catch(() => ensuring.delete(key));
  }
  return p;
}

export const engines = {
  /** Shared, long-lived worker for UI work (thumbnails, page info). */
  async get<K extends EngineId & keyof EngineApis>(id: K): Promise<EngineApis[K]> {
    await ensurePacks(id);
    const slot = list(id).find((s) => s.shared) ?? spawn(id, true);
    return tracked<EngineApis[K]>(id, slot);
  },

  /** A worker for one cancellable job: a free pooled worker, or a new one up to POOL_MAX. */
  async job<K extends EngineId & keyof EngineApis>(id: K, signal: AbortSignal): Promise<EngineApis[K]> {
    await ensurePacks(id);
    const pool = list(id).filter((s) => !s.shared);
    const slot =
      pool.find((s) => s.busy === 0) ?? (pool.length < POOL_MAX ? spawn(id, false) : pool.reduce((a, b) => (a.busy <= b.busy ? a : b)));
    return tracked<EngineApis[K]>(id, slot, signal);
  },

  /** Registry bound to one run's abort signal, as tools receive it in RunContext. */
  bound(signal: AbortSignal): EngineRegistry {
    return { get: (id) => engines.job(id, signal) };
  },

  /** Live worker count per engine (settings/debug). */
  stats() {
    return Object.fromEntries([...slots].map(([k, v]) => [k, v.length]));
  },
};
