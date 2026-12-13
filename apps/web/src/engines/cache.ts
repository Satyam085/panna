// Download → verify SHA-256 → cache. Shared by the service worker (its fetch handler and
// "cache this" messages) and the page (fallback when no service worker controls it).
import { sha256Hex } from '@panna/tool-sdk';

export const ENGINE_CACHE = 'panna-engines';

export async function cacheEngineUrl(url: string, sha256: string, onBytes?: (n: number) => void, signal?: AbortSignal): Promise<void> {
  const cache = await caches.open(ENGINE_CACHE);
  if (await cache.match(url)) return;
  const res = await fetch(url, signal ? { signal } : {});
  if (!res.ok || !res.body) throw new Error(`download failed: ${url} (${res.status})`);
  const chunks: Uint8Array[] = [];
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onBytes?.(value.byteLength);
  }
  const blob = new Blob(chunks as BlobPart[]);
  if ((await sha256Hex(blob)) !== sha256) throw new Error(`integrity check failed: ${url}`);
  await cache.put(
    url,
    new Response(blob, {
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/octet-stream' },
    }),
  );
}
