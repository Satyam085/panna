// OPFS in/out + a small cache of open pdf.js documents. Shared by the worker API and ops.
import { OpfsWriter, opfsDir, type WrittenFile, writeOpfsFile } from '@panna/tool-sdk';
import { Zip, ZipPassThrough } from 'fflate';
import { loadDoc, type PDFDocumentProxy } from './pdfjs.ts';

export const fileOf = async (id: string): Promise<File> => (await (await opfsDir('files')).getFileHandle(id)).getFile();

export const bytesOf = async (id: string) => new Uint8Array(await (await fileOf(id)).arrayBuffer());

/** Write an output file and return its metadata. */
export async function output(data: Uint8Array | Blob, pageCount?: number): Promise<WrittenFile> {
  const id = crypto.randomUUID();
  const size = await writeOpfsFile(await opfsDir('files'), id, data);
  return { id, size, ...(pageCount === undefined ? {} : { pageCount }) };
}

// LRU of open pdf.js documents (thumbnails hit the same file over and over).
const docs = new Map<string, Promise<PDFDocumentProxy>>();
export function openDoc(id: string, password?: string): Promise<PDFDocumentProxy> {
  const key = password ? `${id}:${password}` : id;
  let p = docs.get(key);
  if (p) {
    docs.delete(key);
    docs.set(key, p);
    return p;
  }
  p = fileOf(id).then((f) => loadDoc(f, password));
  docs.set(key, p);
  p.catch(() => docs.delete(key));
  for (const [k, old] of docs) {
    if (docs.size <= 4) break;
    docs.delete(k);
    old.then(
      (d) => d.loadingTask.destroy(),
      () => {},
    );
  }
  return p;
}

export function forget(id: string) {
  for (const [k, p] of docs)
    if (k === id || k.startsWith(`${id}:`)) {
      docs.delete(k);
      p.then(
        (d) => d.loadingTask.destroy(),
        () => {},
      );
    }
}

/** Stream a ZIP straight into OPFS (stored, not deflated: PDFs and images are compressed already). */
export async function zipOutput() {
  const id = crypto.randomUUID();
  const w = await OpfsWriter.open(await opfsDir('files'), id);
  let chain: Promise<void> = Promise.resolve();
  let failed: unknown;
  const zip = new Zip((err, chunk) => {
    if (err) failed = err;
    else chain = chain.then(() => w.write(chunk));
  });
  const used = new Set<string>();
  return {
    async add(name: string, data: Uint8Array | Blob) {
      let n = name;
      for (let i = 2; used.has(n); i++) n = name.replace(/(\.[^.]+)?$/, `-${i}$1`);
      used.add(n);
      const entry = new ZipPassThrough(n);
      zip.add(entry);
      entry.push(data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data, true);
      await chain;
    },
    async finish(): Promise<WrittenFile> {
      zip.end();
      await chain;
      const size = await w.close();
      if (failed) throw failed;
      return { id, size };
    },
  };
}
