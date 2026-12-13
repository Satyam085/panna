// pdf.js running entirely inside this worker: its parser runs here too ("fake worker"),
// pages render to OffscreenCanvas, and file bytes are read lazily from OPFS by range.

import type { PDFDocumentProxy } from 'pdfjs-dist';
import * as pdfjs from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs';

// pdf.js uses an in-thread parser when this global exists. Importing the worker module
// also makes it announce itself with one stray "ready" postMessage; Comlink ignores it.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

class CanvasFactory {
  create(w: number, h: number) {
    const canvas = new OffscreenCanvas(w, h);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset(cc: { canvas: OffscreenCanvas }, w: number, h: number) {
    cc.canvas.width = w;
    cc.canvas.height = h;
  }
  destroy(cc: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (cc.canvas) cc.canvas.width = cc.canvas.height = 0;
    cc.canvas = null;
    cc.context = null;
  }
  getNoAlphaContext(c: OffscreenCanvas) {
    return c.getContext('2d', { alpha: false, willReadFrequently: true });
  }
}

// SVG filters need a DOM; these no-ops are what pdf.js uses where there is none.
class FilterFactory {
  addFilter() {
    return 'none';
  }
  addHCMFilter() {
    return 'none';
  }
  addAlphaFilter() {
    return 'none';
  }
  addLuminosityFilter() {
    return 'none';
  }
  addKnockoutFilter() {
    return 'none';
  }
  addHighlightHCMFilter() {
    return 'none';
  }
  addSelectionHCMFilter() {
    return 'none';
  }
  addSelectionFilter() {
    return 'none';
  }
  createSelectionStyle() {
    return null;
  }
  destroy() {}
}

/** Feeds pdf.js byte ranges straight from an OPFS File, so big PDFs never load whole. */
class FileRange extends pdfjs.PDFDataRangeTransport {
  file: Blob;
  constructor(file: Blob, head: Uint8Array) {
    super(file.size, head);
    this.file = file;
  }
  override requestDataRange(begin: number, end: number) {
    this.file
      .slice(begin, end)
      .arrayBuffer()
      .then((b) => this.onDataRange(begin, new Uint8Array(b)));
  }
}

let dirs: Record<string, string> = {};
export function configure(packDirs: Record<string, string>) {
  dirs = packDirs;
}

const common = () => ({
  standardFontDataUrl: abs(dirs.standard_fonts),
  cMapUrl: abs(dirs.cmaps),
  iccUrl: abs(dirs.iccs),
  wasmUrl: abs(dirs.wasm),
  useWorkerFetch: true,
  isEvalSupported: false,
  enableXfa: false,
  CanvasFactory,
  FilterFactory,
  disableAutoFetch: true,
  disableStream: true,
  verbosity: 0,
});
const abs = (u?: string) => (u ? new URL(u, self.location.href).href : undefined);

export async function loadDoc(file: Blob, password?: string): Promise<PDFDocumentProxy> {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const task = pdfjs.getDocument({
    ...common(),
    range: new FileRange(file, head),
    length: file.size,
    ...(password ? { password } : {}),
  } as Parameters<typeof pdfjs.getDocument>[0]);
  return task.promise;
}

/** Load from bytes we already hold (e.g. a pdf-lib result we want to render). */
export const loadBytes = (data: Uint8Array) => pdfjs.getDocument({ ...common(), data } as Parameters<typeof pdfjs.getDocument>[0]).promise;

export async function renderPage(
  doc: PDFDocumentProxy,
  index: number,
  opts: { width?: number; scale?: number; background?: string },
): Promise<OffscreenCanvas> {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = opts.scale ?? (opts.width ?? 200) / base.width;
  const vp = page.getViewport({ scale });
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(vp.width)), Math.max(1, Math.ceil(vp.height)));
  const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  await page.render({
    canvas: null,
    canvasContext: ctx,
    viewport: vp,
    background: opts.background ?? 'white',
    annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
  }).promise;
  page.cleanup();
  return canvas;
}

export async function pageText(doc: PDFDocumentProxy, index: number) {
  const page = await doc.getPage(index + 1);
  const content = await page.getTextContent();
  const vp = page.getViewport({ scale: 1 });
  return { content, width: vp.width, height: vp.height };
}

export type { PDFDocumentProxy };
export { pdfjs };
