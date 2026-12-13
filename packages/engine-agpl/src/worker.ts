// SPDX-License-Identifier: AGPL-3.0-or-later
// Optional engine pack: MuPDF (AGPL-3.0, https://github.com/ArtifexSoftware/mupdf.js) for true
// redaction: covered text, images and vector art are removed from the file, not just hidden.
// Loaded only when a tool asks for it; its WASM comes from the verified `agpl` engine pack.
import { type EngineManifest, engineResponse, findFile, opfsDir, type WrittenFile, writeOpfsFile } from '@panna/tool-sdk';
import * as Comlink from 'comlink';

type MuPDF = typeof import('mupdf');
let manifest: EngineManifest;
let ready: Promise<MuPDF> | undefined;

function mupdf(): Promise<MuPDF> {
  ready ??= new Promise<MuPDF>((resolve, reject) => {
    const wasm = findFile(manifest, 'agpl', 'mupdf-wasm.wasm');
    // mupdf reads this Emscripten Module override when it is first imported
    (globalThis as Record<string, unknown>).$libmupdf_wasm_Module = {
      instantiateWasm(imports: WebAssembly.Imports, ok: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) {
        engineResponse(wasm)
          .then((r) => WebAssembly.instantiateStreaming(r, imports))
          .then((x) => ok(x.instance, x.module), reject);
        return {};
      },
    };
    import('mupdf').then(resolve, reject);
  });
  return ready;
}

const bytesOf = async (id: string) =>
  new Uint8Array(await (await (await (await opfsDir('files')).getFileHandle(id)).getFile()).arrayBuffer());

async function output(data: Uint8Array, pageCount: number): Promise<WrittenFile> {
  const id = crypto.randomUUID();
  return { id, size: await writeOpfsFile(await opfsDir('files'), id, data), pageCount };
}

/** Fractions of the page as displayed, origin top-left. */
export interface RedactArea {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const api = {
  async redact(id: string, areas: RedactArea[], o: { images: boolean }, progress?: (p: number, label?: string) => void) {
    const m = await mupdf();
    progress?.(0.1, 'redacting');
    const doc = m.PDFDocument.openDocument(await bytesOf(id), 'application/pdf') as InstanceType<MuPDF['PDFDocument']>;
    if (doc.needsPassword()) throw new Error('this pdf is password protected — unlock it first');
    const pages = [...new Set(areas.map((a) => a.page))];
    for (const [i, index] of pages.entries()) {
      progress?.(0.1 + (0.8 * i) / pages.length, `page ${index + 1}`);
      const page = doc.loadPage(index);
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.getBounds();
      for (const a of areas.filter((r) => r.page === index)) {
        const annot = page.createAnnotation('Redact');
        annot.setRect([x0 + a.x * (x1 - x0), y0 + a.y * (y1 - y0), x0 + (a.x + a.w) * (x1 - x0), y0 + (a.y + a.h) * (y1 - y0)]);
      }
      page.applyRedactions(
        true,
        o.images ? m.PDFPage.REDACT_IMAGE_PIXELS : m.PDFPage.REDACT_IMAGE_NONE,
        m.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED,
        m.PDFPage.REDACT_TEXT_REMOVE,
      );
    }
    progress?.(0.92, 'saving');
    // garbage collection drops the objects the removed content lived in
    const out = doc.saveToBuffer('garbage=deduplicate,compress').asUint8Array().slice();
    return output(out, doc.countPages());
  },
};
export type AgplApi = typeof api;

export function start(m: EngineManifest) {
  manifest = m;
  Comlink.expose(api);
}
