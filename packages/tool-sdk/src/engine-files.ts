// Engine packs: content-addressed files listed in /engines/manifest.json (written by
// tools/chunk-assets.ts). Shared by the app, the service worker and the engine workers.

export interface EnginePart {
  url: string;
  sha256: string;
  size: number;
}

export interface EngineFile {
  /** logical name inside the pack, e.g. `qpdf.wasm` or `standard_fonts/FoxitSans.pfb` */
  name: string;
  /** immutable URL (hash in the name); for chunked files only `parts` are fetchable */
  url: string;
  sha256: string;
  size: number;
  parts?: EnginePart[];
}

export interface EnginePack {
  id: string;
  label: string;
  version: string;
  license: string;
  /** directory name → hashed base URL (for engines that fetch by fixed file name) */
  dirs: Record<string, string>;
  files: EngineFile[];
}

export interface EngineManifest {
  /** hash over every file hash: changes only when some engine file changes */
  build: string;
  packs: Record<string, EnginePack>;
}

/** Every URL that has to be cached for a pack to work offline. */
export const packUrls = (p: EnginePack) => p.files.flatMap((f) => (f.parts ? f.parts.map((x) => x.url) : [f.url]));

export const packBytes = (p: EnginePack) => p.files.reduce((n, f) => n + f.size, 0);

/** url → expected sha256, for verifying downloads before they are cached. */
export function urlHashes(m: EngineManifest): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of Object.values(m.packs))
    for (const f of p.files) {
      if (f.parts) for (const x of f.parts) out.set(x.url, x.sha256);
      else out.set(f.url, f.sha256);
    }
  return out;
}

export async function sha256Hex(data: ArrayBuffer | ArrayBufferView | Blob): Promise<string> {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data;
  const digest = await crypto.subtle.digest('SHA-256', buf as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function findFile(m: EngineManifest, pack: string, name: string): EngineFile {
  const f = m.packs[pack]?.files.find((x) => x.name === name);
  if (!f) throw new Error(`engine file ${pack}/${name} is missing from the manifest`);
  return f;
}

const mime = (name: string) =>
  name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';

/**
 * Fetch an engine file. Plain files go through the service worker (cache-first, hash-checked).
 * Chunked files are fetched part by part, reassembled once, verified, and kept in OPFS so
 * later loads skip reassembly.
 */
export async function engineResponse(f: EngineFile): Promise<Response> {
  const headers = { 'content-type': mime(f.name) };
  if (!f.parts) {
    const r = await fetch(f.url);
    if (!r.ok) throw new Error(`couldn't load ${f.name} (${r.status})`);
    return r;
  }
  const dir = await opfsDir('engines');
  try {
    return new Response(await (await dir.getFileHandle(f.sha256)).getFile(), { headers });
  } catch {
    // not assembled yet
  }
  const parts: Blob[] = [];
  for (const p of f.parts) {
    const r = await fetch(p.url);
    if (!r.ok) throw new Error(`couldn't load ${f.name} part (${r.status})`);
    parts.push(await r.blob());
  }
  const blob = new Blob(parts);
  if ((await sha256Hex(blob)) !== f.sha256) throw new Error(`${f.name} failed its integrity check`);
  await writeOpfsFile(dir, f.sha256, blob);
  return new Response(blob, { headers });
}

/**
 * Compile a wasm engine file. `compileStreaming` on a Cache Storage / OPFS backed response
 * lets the browser reuse its own compiled-code cache on the next run (Chromium caches
 * optimized code for streamed modules). Storing WebAssembly.Module in IndexedDB is no
 * longer allowed by any browser (Chromium throws DataCloneError), so we don't try.
 */
export async function compileWasm(f: EngineFile): Promise<WebAssembly.Module> {
  const res = await engineResponse(f);
  if (res.headers.get('content-type')?.startsWith('application/wasm')) return WebAssembly.compileStreaming(res);
  return WebAssembly.compile(await res.arrayBuffer());
}

// ---- OPFS (works on the main thread and in workers) ----

export async function opfsDir(...path: string[]): Promise<FileSystemDirectoryHandle> {
  let d = await navigator.storage.getDirectory();
  for (const p of path) d = await d.getDirectoryHandle(p, { create: true });
  return d;
}

interface SyncHandle {
  write(buf: ArrayBufferView, opts: { at: number }): number;
  truncate(n: number): void;
  flush(): void;
  close(): void;
}

/**
 * Sequential writer into an OPFS file: createWritable where available, else a sync access
 * handle (dedicated workers on older Safari). Lets big outputs stream to disk chunk by chunk.
 */
export class OpfsWriter {
  size = 0;
  private w: FileSystemWritableFileStream | null;
  private sync: SyncHandle | null;
  private constructor(w: FileSystemWritableFileStream | null, sync: SyncHandle | null) {
    this.w = w;
    this.sync = sync;
  }

  static async open(dir: FileSystemDirectoryHandle, name: string): Promise<OpfsWriter> {
    const h = await dir.getFileHandle(name, { create: true });
    if ('createWritable' in h) return new OpfsWriter(await h.createWritable(), null);
    const sync = await (h as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
    sync.truncate(0);
    return new OpfsWriter(null, sync);
  }

  async write(chunk: Uint8Array | Blob) {
    if (this.w) {
      await this.w.write(chunk as Blob);
      this.size += chunk instanceof Blob ? chunk.size : chunk.byteLength;
      return;
    }
    if (chunk instanceof Blob) {
      const reader = chunk.stream().getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        this.size += (this.sync as SyncHandle).write(value, { at: this.size });
      }
    } else this.size += (this.sync as SyncHandle).write(chunk, { at: this.size });
  }

  async close() {
    if (this.w) await this.w.close();
    else {
      this.sync?.truncate(this.size);
      this.sync?.flush();
      this.sync?.close();
    }
    return this.size;
  }
}

/** Write a blob/bytes to OPFS in one go. */
export async function writeOpfsFile(dir: FileSystemDirectoryHandle, name: string, data: Blob | Uint8Array): Promise<number> {
  const w = await OpfsWriter.open(dir, name);
  try {
    await w.write(data);
  } finally {
    await w.close();
  }
  return w.size;
}
