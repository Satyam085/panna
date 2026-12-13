// Download → verify SHA-256 → cache. Shared by the service worker (its fetch handler and
// "cache this" messages) and the page (fallback when no service worker controls it).
import { sha256Hex } from '@panna/tool-sdk';

export const ENGINE_CACHE = 'panna-engines';
/** A connection that drops without a reset never errors by itself: this much silence ends it. */
export const STALL_MS = 20_000;

export async function cacheEngineUrl(url: string, sha256: string, onBytes?: (n: number) => void, signal?: AbortSignal): Promise<void> {
  const cache = await caches.open(ENGINE_CACHE);
  if (await cache.match(url)) return;
  const ctl = new AbortController();
  if (signal?.aborted) ctl.abort();
  else signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      ctl.abort();
    }, STALL_MS);
  };
  const chunks: Uint8Array[] = [];
  let type: string | null = null;
  alive();
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok || !res.body) throw new Error(`download failed: ${url} (${res.status})`);
    type = res.headers.get('content-type');
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      chunks.push(value);
      onBytes?.(value.byteLength);
    }
  } catch (e) {
    throw stalled ? new Error(`download stalled: ${url}`) : e;
  } finally {
    clearTimeout(timer);
  }
  const blob = new Blob(chunks as BlobPart[]);
  if ((await sha256Hex(blob)) !== sha256) throw new Error(`integrity check failed: ${url}`);
  await cache.put(url, new Response(blob, { headers: { 'content-type': type ?? 'application/octet-stream' } }));
}
