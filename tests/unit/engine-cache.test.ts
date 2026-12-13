import { afterEach, expect, it, vi } from 'vitest';
import { cacheEngineUrl, STALL_MS } from '../../apps/web/src/engines/cache.ts';
import { sha256Hex } from '../../packages/tool-sdk/src/index.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** fetch stand-in whose body sends one byte every `gap` ms, `n` times, then ends or goes silent */
function trickle(n: number, gap: number, silentAfter = false) {
  const put = vi.fn(async () => {});
  vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined, put }) });
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: (c) =>
        new Promise<void>((resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          if (sent < n) setTimeout(() => resolve(c.enqueue(new Uint8Array([sent++]))), gap);
          else if (!silentAfter) resolve(c.close());
        }),
    });
    return new Response(body);
  });
  return put;
}

it('a slow download that keeps sending bytes is not cut off', async () => {
  const sha = await sha256Hex(new Blob([new Uint8Array([0, 1, 2])]));
  vi.useFakeTimers();
  const put = trickle(3, STALL_MS - 1000);
  const p = cacheEngineUrl('/engines/x.bin', sha);
  await vi.advanceTimersByTimeAsync(3 * STALL_MS);
  await p;
  expect(put).toHaveBeenCalledOnce();
});

it('a download that goes silent fails as stalled instead of hanging', async () => {
  vi.useFakeTimers();
  trickle(1, 1000, true);
  const failed = expect(cacheEngineUrl('/engines/x.bin', 'unused')).rejects.toThrow('download stalled: /engines/x.bin');
  await vi.advanceTimersByTimeAsync(STALL_MS + 1000);
  await failed;
});
