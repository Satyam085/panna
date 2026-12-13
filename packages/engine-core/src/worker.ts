// engine-core worker: pdf-lib + pdf.js. Reads inputs from OPFS by file id, writes
// outputs to OPFS, returns small metadata. Exposed over Comlink.
import { type EngineManifest, opfsDir, writeOpfsFile } from '@panna/tool-sdk';
import * as Comlink from 'comlink';
import { compare, pixelDiff } from './compare.ts';
import { forget, openDoc } from './io.ts';
import { ops } from './ops/index.ts';
import { configure, pageText, renderPage } from './pdfjs.ts';
import { findQuad, photo, scanPage } from './scan.ts';

const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

const io = {
  /** Copy an intake File into OPFS (streamed) and read what we can about it. */
  async importFile(file: File, id: string) {
    const size = await writeOpfsFile(await opfsDir('files'), id, file);
    if (!isPdfFile(file)) return { id, size };
    try {
      return { id, size, pageCount: (await openDoc(id)).numPages };
    } catch (e) {
      const name = (e as Error).name;
      if (name === 'PasswordException') return { id, size, encrypted: true };
      return { id, size, damaged: true };
    }
  },

  /** Page thumbnail, cached in OPFS under thumbs/<id>/. */
  async thumb(id: string, index: number, width: number): Promise<Blob> {
    const dir = await opfsDir('thumbs', id);
    const name = `${index}-${width}.webp`;
    try {
      return await (await dir.getFileHandle(name)).getFile();
    } catch {
      // not cached yet
    }
    const canvas = await renderPage(await openDoc(id), index, { width });
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
    await writeOpfsFile(dir, name, blob);
    return blob;
  },

  /** Render one page at a scale (pdf-to-img, previews). */
  async render(id: string, index: number, scale: number, type = 'image/png', quality = 0.92) {
    const canvas = await renderPage(await openDoc(id), index, { scale });
    return canvas.convertToBlob({ type, quality });
  },

  /** Raw pixels of one page (for OCR), handed over without a copy. */
  async pixels(id: string, index: number, scale: number) {
    const canvas = await renderPage(await openDoc(id), index, { scale });
    const img = (canvas.getContext('2d') as OffscreenCanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height);
    return Comlink.transfer(img, [img.data.buffer]);
  },

  /** Characters of real text on each page (OCR skips pages that already have some). */
  async textChars(id: string) {
    const doc = await openDoc(id);
    return Promise.all(
      Array.from({ length: doc.numPages }, async (_, i) =>
        (await pageText(doc, i)).content.items.reduce((n, it) => n + ('str' in it ? it.str.trim().length : 0), 0),
      ),
    );
  },

  compare,
  pixelDiff,
  photo,
  findQuad,
  scanPage,

  /** Page boxes in PDF points (as displayed, rotation applied). */
  async pageSizes(id: string) {
    const doc = await openDoc(id);
    // all at once: pdf.js resolves pages concurrently, ~5× faster than one by one on long files
    const pages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
    return pages.map((p) => {
      const vp = p.getViewport({ scale: 1 });
      return { w: vp.width, h: vp.height, rotate: p.rotate };
    });
  },

  forget,
};

const api = { ...io, ...ops };
export type CoreApi = typeof api;

export function start(manifest: EngineManifest) {
  configure(manifest.packs.core?.dirs ?? {});
  Comlink.expose(api);
}
