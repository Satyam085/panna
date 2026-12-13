// Lazy page thumbnails: only pages on screen are rendered (IntersectionObserver), newest
// request first, two in flight. The worker caches results in OPFS; we keep object URLs.

import { opfsDir } from '@panna/tool-sdk';
import { useEffect, useRef, useState } from 'react';
import { engines } from '../engines/registry.ts';

const urls = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();
interface Job {
  key: string;
  run: () => Promise<Blob>;
  resolve: (u: string) => void;
  reject: (e: unknown) => void;
}
let queue: Job[] = [];
let active = 0;

function pump() {
  while (active < 2 && queue.length) {
    const job = queue.pop() as Job; // LIFO: what the user just scrolled to wins
    active++;
    job
      .run()
      .then((blob) => {
        const u = URL.createObjectURL(blob);
        urls.set(job.key, u);
        job.resolve(u);
      }, job.reject)
      .finally(() => {
        active--;
        inflight.delete(job.key);
        pump();
      });
  }
}

function request(key: string, run: () => Promise<Blob>): Promise<string> {
  const have = urls.get(key);
  if (have) return Promise.resolve(have);
  let p = inflight.get(key);
  if (!p) {
    p = new Promise<string>((resolve, reject) => queue.push({ key, run, resolve, reject }));
    inflight.set(key, p);
    pump();
  }
  return p;
}

function cancel(key: string) {
  const i = queue.findIndex((j) => j.key === key);
  if (i < 0) return;
  const [job] = queue.splice(i, 1);
  inflight.delete(key);
  job?.reject(new DOMException('offscreen', 'AbortError'));
}

export const pageThumb = (fileId: string, index: number, width: number) =>
  request(`${fileId}:${index}:${width}`, async () => (await engines.get('core')).thumb(fileId, index, width));

/** Images in the workspace are their own thumbnail. */
export const imageUrl = (fileId: string) =>
  request(`${fileId}:img`, async () => (await (await opfsDir('files')).getFileHandle(fileId)).getFile());

export function dropThumbs(fileId: string) {
  queue = queue.filter((j) => !j.key.startsWith(`${fileId}:`));
  for (const [k, u] of urls)
    if (k.startsWith(`${fileId}:`)) {
      URL.revokeObjectURL(u);
      urls.delete(k);
    }
}

/** Thumbnail URL for an element, rendered only while it's (nearly) on screen. */
export function useThumb<T extends Element>(fileId: string | undefined, index: number, width = 160, isImage = false) {
  const ref = useRef<T>(null);
  const key = fileId ? (isImage ? `${fileId}:img` : `${fileId}:${index}:${width}`) : '';
  const [url, setUrl] = useState(() => urls.get(key));
  useEffect(() => {
    if (!fileId) return;
    const cached = urls.get(key);
    if (cached) {
      setUrl(cached);
      return;
    }
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return cancel(key);
        (isImage ? imageUrl(fileId) : pageThumb(fileId, index, width)).then(
          (u) => live && setUrl(u),
          () => {},
        );
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
      cancel(key);
    };
  }, [fileId, index, width, key, isImage]);
  return [ref, url] as const;
}
