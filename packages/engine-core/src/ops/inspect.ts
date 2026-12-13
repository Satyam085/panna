// Read-only analysis: the inspector report and blank-page detection.
import { PDFArray, PDFDict, type PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { bytesOf, openDoc, output } from '../io.ts';
import { renderPage } from '../pdfjs.ts';
import { nameOf } from './convert.ts';
import { getMeta } from './edit.ts';
import { loadBytes, type Progress, readOutline } from './util.ts';

export interface FontInfo {
  name: string;
  type: string;
  embedded: boolean;
  pages: number;
}

function fontsOf(doc: PDFDocument) {
  const fonts = new Map<string, FontInfo>();
  const seenRes = new Set<unknown>();
  const visit = (res: unknown, page: number, depth: number) => {
    if (!(res instanceof PDFDict) || depth > 8 || seenRes.has(res)) return;
    seenRes.add(res);
    const fd = res.lookup(PDFName.of('Font'));
    if (fd instanceof PDFDict)
      for (const [, ref] of fd.entries()) {
        const f = doc.context.lookup(ref);
        if (!(f instanceof PDFDict)) continue;
        const key = String(ref);
        const known = fonts.get(key);
        if (known) {
          known.pages = Math.max(known.pages, page + 1);
          continue;
        }
        const sub = nameOf(f.lookup(PDFName.of('Subtype'))) ?? '?';
        const desc = f.lookup(PDFName.of('DescendantFonts'));
        const base = desc instanceof PDFArray ? (desc.lookup(0) as PDFDict) : f;
        const fdesc = base?.lookup(PDFName.of('FontDescriptor'));
        const embedded =
          sub === 'Type3' || (fdesc instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => fdesc.has(PDFName.of(k))));
        const name = (nameOf(f.lookup(PDFName.of('BaseFont'))) ?? 'unnamed').replace(/^[A-Z]{6}\+/, '');
        fonts.set(key, { name, type: sub, embedded, pages: page + 1 });
      }
    const xo = res.lookup(PDFName.of('XObject'));
    if (xo instanceof PDFDict)
      for (const [, v] of xo.entries()) {
        const s = doc.context.lookup(v);
        if (s instanceof PDFRawStream && nameOf(s.dict.lookup(PDFName.of('Subtype'))) === 'Form')
          visit(s.dict.lookup(PDFName.of('Resources')), page, depth + 1);
      }
  };
  doc.getPages().forEach((p, i) => {
    visit(p.node.Resources(), i, 0);
  });
  return [...fonts.values()];
}

export async function inspect(id: string) {
  const bytes = await bytesOf(id);
  const head = new TextDecoder().decode(bytes.subarray(0, 16));
  const version = /%PDF-(\d\.\d)/.exec(head)?.[1] ?? '?';
  const doc = await loadBytes(bytes);
  const pages = doc.getPages();
  const sizes = new Map<string, number>();
  for (const p of pages) {
    const { width, height } = p.getSize();
    const r = p.getRotation().angle % 180;
    const k = `${Math.round(r ? height : width)} × ${Math.round(r ? width : height)} pt`;
    sizes.set(k, (sizes.get(k) ?? 0) + 1);
  }
  let images = 0;
  let imageBytes = 0;
  for (const [, o] of doc.context.enumerateIndirectObjects())
    if (o instanceof PDFRawStream && nameOf(o.dict.lookup(PDFName.of('Subtype'))) === 'Image') {
      images++;
      imageBytes += o.contents.length;
    }
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'));
  const fields = acro instanceof PDFDict ? acro.lookup(PDFName.of('Fields')) : undefined;
  const mark = doc.catalog.lookup(PDFName.of('MarkInfo'));
  return {
    version,
    size: bytes.length,
    pageCount: pages.length,
    pageSizes: [...sizes.entries()].map(([size, count]) => ({ size, count })),
    fonts: fontsOf(doc),
    images,
    imageBytes,
    formFields: fields instanceof PDFArray ? fields.size() : 0,
    xfa: acro instanceof PDFDict && acro.has(PDFName.of('XFA')),
    tagged: mark instanceof PDFDict && mark.lookup(PDFName.of('Marked'))?.toString() === 'true',
    layers: doc.catalog.has(PDFName.of('OCProperties')),
    bookmarks: readOutline(doc).length,
    meta: await getMeta(id),
  };
}
export type Inspection = Awaited<ReturnType<typeof inspect>>;

/** Share of "ink" (non-white pixels) per page, rendered small. 0 = blank. */
export async function inkCoverage(id: string, progress?: Progress) {
  const doc = await openDoc(id);
  const out: number[] = [];
  for (let i = 0; i < doc.numPages; i++) {
    if (i % 8 === 0) progress?.(i / doc.numPages, `checking page ${i + 1} of ${doc.numPages}`);
    const c = await renderPage(doc, i, { width: 160 });
    const { data } = (c.getContext('2d') as OffscreenCanvasRenderingContext2D).getImageData(0, 0, c.width, c.height);
    let ink = 0;
    for (let p = 0; p < data.length; p += 4) if ((data[p] ?? 255) + (data[p + 1] ?? 255) + (data[p + 2] ?? 255) < 690) ink++;
    out.push(ink / (data.length / 4));
  }
  return out;
}

export const writeText = (text: string) => output(new TextEncoder().encode(text));
