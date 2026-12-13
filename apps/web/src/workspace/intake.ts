// Every way a file can arrive: drag-drop anywhere, picker, paste, "Open with" (File Handling
// API launchQueue) and the Android share sheet (Web Share Target → service worker → here).
import { ACCEPT_ANY, addFiles } from './store.ts';

/** Open the system file picker. */
export function pickFiles(accept = ACCEPT_ANY, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.addEventListener('change', () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
}

export const pickAndAdd = async (accept?: string) => addFiles(await pickFiles(accept));

/** Window-level intake. Returns a cleanup function. */
export function installIntake(onAdded?: (ids: string[]) => void) {
  let depth = 0;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  const enter = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    depth++;
    document.body.dataset.dragging = 'true';
  };
  const leave = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    if (--depth <= 0) {
      depth = 0;
      delete document.body.dataset.dragging;
    }
  };
  const over = (e: DragEvent) => {
    if (hasFiles(e)) e.preventDefault();
  };
  const drop = async (e: DragEvent) => {
    depth = 0;
    delete document.body.dataset.dragging;
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    const added = await addFiles([...(e.dataTransfer?.files ?? [])]);
    onAdded?.(added.map((f) => f.id));
  };
  const paste = async (e: ClipboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable]')) return;
    const files = [...(e.clipboardData?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    const added = await addFiles(files);
    onAdded?.(added.map((f) => f.id));
  };
  window.addEventListener('dragenter', enter);
  window.addEventListener('dragleave', leave);
  window.addEventListener('dragover', over);
  window.addEventListener('drop', drop);
  window.addEventListener('paste', paste);

  // "Open with Panna" from the OS (installed PWA, Chromium desktop).
  const lq = (window as { launchQueue?: { setConsumer(cb: (p: { files: FileSystemFileHandle[] }) => void): void } }).launchQueue;
  lq?.setConsumer(async ({ files }) => {
    if (!files?.length) return;
    const added = await addFiles(await Promise.all(files.map((h) => h.getFile())));
    onAdded?.(added.map((f) => f.id));
  });

  // Files shared from another app land in a cache via the service worker.
  if (new URL(location.href).searchParams.has('shared')) takeShared().then((ids) => ids.length && onAdded?.(ids));

  return () => {
    window.removeEventListener('dragenter', enter);
    window.removeEventListener('dragleave', leave);
    window.removeEventListener('dragover', over);
    window.removeEventListener('drop', drop);
    window.removeEventListener('paste', paste);
  };
}

export const SHARE_CACHE = 'panna-share';

async function takeShared(): Promise<string[]> {
  if (!('caches' in window)) return [];
  const cache = await caches.open(SHARE_CACHE);
  const files: File[] = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (res) {
      const name = decodeURIComponent(res.headers.get('x-name') ?? 'shared.pdf');
      files.push(new File([await res.blob()], name, { type: res.headers.get('content-type') ?? '' }));
    }
    await cache.delete(req);
  }
  history.replaceState(null, '', location.pathname);
  return (await addFiles(files)).map((f) => f.id);
}
