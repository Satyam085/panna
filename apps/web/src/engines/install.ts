// Engine pack downloads: per-pack progress, pause/resume, resume-after-reload (the cache
// itself records which files are done; only missing ones are fetched again).
import { packBytes, packUrls } from '@panna/tool-sdk';
import { create } from 'zustand';
import { cacheEngineUrl, ENGINE_CACHE, STALL_MS } from './cache.ts';
import { manifest } from './manifest.ts';

export interface PackState {
  done: number;
  total: number;
  error?: string;
}

interface InstallState {
  packs: Record<string, PackState>;
  running: boolean;
  paused: boolean;
  /** every engine file cached and verified, and the app shell is controlled by the SW */
  ready: boolean;
  checked: boolean;
}

export const useInstall = create<InstallState>(() => ({
  packs: Object.fromEntries(Object.values(manifest.packs).map((p) => [p.id, { done: 0, total: packBytes(p) }])),
  running: false,
  paused: false,
  ready: false,
  checked: false,
}));

/** url → [sha256, size] for every fetchable engine URL. */
const files = new Map<string, [string, number, string]>();
for (const p of Object.values(manifest.packs))
  for (const f of p.files) {
    if (f.parts) for (const x of f.parts) files.set(x.url, [x.sha256, x.size, p.id]);
    else files.set(f.url, [f.sha256, f.size, p.id]);
  }

export const totalBytes = () => [...files.values()].reduce((n, [, s]) => n + s, 0);

async function cachedUrls(): Promise<Set<string>> {
  if (!('caches' in self)) return new Set();
  const keys = await (await caches.open(ENGINE_CACHE)).keys();
  return new Set(keys.map((r) => new URL(r.url).pathname));
}

/** Recompute per-pack progress from what's actually in the cache. */
export async function refreshStatus() {
  const have = await cachedUrls();
  const packs: Record<string, PackState> = {};
  for (const p of Object.values(manifest.packs)) {
    const done = packUrls(p).reduce((n, u) => n + (have.has(u) ? (files.get(u)?.[1] ?? 0) : 0), 0);
    packs[p.id] = { done, total: packBytes(p) };
  }
  const ready = Object.values(packs).every((s) => s.done >= s.total) && !!navigator.serviceWorker?.controller;
  useInstall.setState({ packs, ready, checked: true });
  return packs;
}

export async function isPackCached(id: string) {
  const p = manifest.packs[id];
  if (!p) return true;
  const have = await cachedUrls();
  return packUrls(p).every((u) => have.has(u));
}

/** Cache one URL, letting the service worker do the fetch + verify when it controls the page. */
function cacheOne(url: string, onBytes: (n: number) => void, signal: AbortSignal): Promise<void> {
  const meta = files.get(url);
  if (!meta) return Promise.reject(new Error(`unknown engine file ${url}`));
  const sw = navigator.serviceWorker?.controller;
  if (!sw) return cacheEngineUrl(url, meta[0], onBytes, signal);
  return new Promise((resolve, reject) => {
    const ch = new MessageChannel();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (err?: Error) => {
      clearTimeout(timer);
      if (err) ch.port1.postMessage('abort');
      ch.port1.close();
      if (err) reject(err);
      else resolve();
    };
    // A worker the browser stopped mid-file (phone asleep, worker killed) never answers again.
    // It reports its own stalls within STALL_MS, so silence well past that means it's gone.
    const quiet = () => {
      clearTimeout(timer);
      timer = setTimeout(() => end(new Error(`the service worker stopped answering (${url})`)), STALL_MS + 15_000);
    };
    ch.port1.onmessage = (e: MessageEvent<{ bytes?: number; done?: true; error?: string }>) => {
      if (e.data.bytes) {
        quiet();
        onBytes(e.data.bytes);
      } else if (e.data.done) end();
      else end(new Error(e.data.error ?? 'download failed'));
    };
    const paused = () => end(new DOMException('paused', 'AbortError'));
    if (signal.aborted) return paused();
    signal.addEventListener('abort', paused);
    sw.postMessage({ type: 'cache-engine', url }, [ch.port2]);
    quiet();
  });
}

let controller: AbortController | null = null;

/** Download every missing file of the given packs, 4 at a time. */
export async function installPacks(ids: string[], onProgress?: (done: number, total: number) => void) {
  controller?.abort();
  const ctl = new AbortController();
  controller = ctl;
  useInstall.setState({ running: true, paused: false });
  const have = await cachedUrls();
  const queue = ids.flatMap((id) => (manifest.packs[id] ? packUrls(manifest.packs[id]) : [])).filter((u) => !have.has(u));
  const total = queue.reduce((n, u) => n + (files.get(u)?.[1] ?? 0), 0);
  let done = 0;
  const bump = (url: string, n: number) => {
    done += n;
    onProgress?.(done, total);
    const pack = files.get(url)?.[2];
    if (pack)
      useInstall.setState((s) => {
        const cur = s.packs[pack] ?? { done: 0, total: 0 };
        return { packs: { ...s.packs, [pack]: { ...cur, done: Math.min(cur.total, cur.done + n) } } };
      });
  };
  try {
    const worker = async () => {
      for (let url = queue.shift(); url; url = queue.shift()) {
        // ponytail: 3 tries with a short pause covers a reset connection or a restarted worker;
        // a network that keeps failing still ends in the error toast
        for (let attempt = 1; ; attempt++) {
          let got = 0;
          try {
            await cacheOne(
              url,
              (n) => {
                got += n;
                bump(url as string, n);
              },
              ctl.signal,
            );
            break;
          } catch (e) {
            bump(url, -got);
            if (ctl.signal.aborted || attempt === 3) throw e;
            await new Promise((r) => setTimeout(r, attempt * 2000));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker)).catch((e) => {
      ctl.abort();
      throw e;
    });
  } finally {
    if (controller === ctl) {
      controller = null;
      useInstall.setState({ running: false });
    }
    await refreshStatus();
  }
}

export const installAll = () => installPacks(Object.keys(manifest.packs));

export function pauseInstall() {
  controller?.abort();
  useInstall.setState({ paused: true, running: false });
}

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: window-controls-overlay)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;
