import type { WrittenFile } from '@panna/tool-sdk';
import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  type PDFImage,
  PDFName,
  PDFNumber,
  PDFRawStream,
  type PDFRef,
  PDFString,
} from 'pdf-lib';
import { fileOf, openDoc, output, zipOutput } from '../io.ts';
import { renderPage } from '../pdfjs.ts';
import { load, type Progress, save } from './util.ts';

// ---------------- images → pdf ----------------

export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

export interface ImgToPdfOptions {
  pageSize: 'a4' | 'letter' | 'fit';
  /** points */
  margin: number;
  orientation: 'auto' | 'portrait' | 'landscape';
  /** with 'fit': make each page's long side this many points (scans); default 1 px = 1 pt */
  longSide?: number;
}

/** EXIF orientation of a JPEG (1 = upright). */
export function jpegOrientation(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) return 1;
    const marker = b[i + 1] as number;
    const len = ((b[i + 2] as number) << 8) | (b[i + 3] as number);
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10; // TIFF header
      const le = b[t] === 0x49;
      const u16 = (o: number) => (le ? (b[o] as number) | ((b[o + 1] as number) << 8) : ((b[o] as number) << 8) | (b[o + 1] as number));
      const u32 = (o: number) => (le ? u16(o) | (u16(o + 2) << 16) : (u16(o) << 16) | u16(o + 2));
      const ifd = t + u32(t + 4);
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (u16(e) === 0x0112) return u16(e + 8);
      }
      return 1;
    }
    if (marker === 0xda) return 1; // start of scan: no EXIF before image data
    i += 2 + len;
  }
  return 1;
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

async function reencode(file: Blob): Promise<{ bytes: Uint8Array; png: boolean }> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error(`can't read ${(file as File).name ?? 'this image'} in this browser`);
  }
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  (c.getContext('2d') as OffscreenCanvasRenderingContext2D).drawImage(bmp, 0, 0);
  bmp.close();
  const png = /gif|bmp|png/.test(file.type);
  const blob = await c.convertToBlob(png ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.92 });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), png };
}

export async function imagesToPdf(ids: string[], o: ImgToPdfOptions, progress?: Progress) {
  const doc = await PDFDocument.create();
  for (const [i, id] of ids.entries()) {
    progress?.(i / ids.length, `image ${i + 1} of ${ids.length}`);
    const file = await fileOf(id);
    let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
    let turn = 0; // clockwise quarter turns needed to show the image upright
    let img: PDFImage;
    if (isJpeg(bytes)) {
      const or = jpegOrientation(bytes);
      if (or === 3) turn = 2;
      else if (or === 6) turn = 1;
      else if (or === 8) turn = 3;
      else if (or !== 1) ({ bytes } = await reencode(file)); // mirrored EXIF: bake it in
      img = await doc.embedJpg(bytes);
    } else if (isPng(bytes)) img = await doc.embedPng(bytes);
    else {
      const r = await reencode(file);
      img = r.png ? await doc.embedPng(r.bytes) : await doc.embedJpg(r.bytes);
    }
    const sideways = turn % 2 === 1;
    const iw = sideways ? img.height : img.width; // upright size in px
    const ih = sideways ? img.width : img.height;
    let pw: number;
    let ph: number;
    if (o.pageSize === 'fit') {
      const k = o.longSide ? o.longSide / Math.max(iw, ih) : Math.min(1, 14400 / Math.max(iw + 2 * o.margin, ih + 2 * o.margin));
      pw = (iw + 2 * o.margin) * k;
      ph = (ih + 2 * o.margin) * k;
    } else {
      const [a, b] = PAGE_SIZES[o.pageSize];
      const land = o.orientation === 'landscape' || (o.orientation === 'auto' && iw > ih);
      [pw, ph] = land ? [b, a] : [a, b];
    }
    const page = doc.addPage([pw, ph]);
    const s = Math.min((pw - 2 * o.margin) / iw, (ph - 2 * o.margin) / ih);
    const w = iw * s; // upright drawn size
    const h = ih * s;
    const x = (pw - w) / 2;
    const y = (ph - h) / 2;
    // drawImage rotates counter-clockwise around (x, y); place the anchor so the turned image fills [x, x+w]×[y, y+h]
    if (turn === 0) page.drawImage(img, { x, y, width: w, height: h });
    else if (turn === 1) page.drawImage(img, { x, y: y + h, width: h, height: w, rotate: degrees(-90) });
    else if (turn === 2) page.drawImage(img, { x: x + w, y: y + h, width: w, height: h, rotate: degrees(180) });
    else page.drawImage(img, { x: x + w, y, width: h, height: w, rotate: degrees(90) });
  }
  progress?.(0.95, 'saving');
  return output(await save(doc), doc.getPageCount());
}

// ---------------- pdf → images ----------------

export async function pdfToImages(
  id: string,
  pages: number[],
  o: { format: 'png' | 'jpeg'; dpi: number; quality: number; baseName: string },
  progress?: Progress,
): Promise<WrittenFile & { zip: boolean }> {
  const doc = await openDoc(id);
  const type = o.format === 'png' ? 'image/png' : 'image/jpeg';
  const ext = o.format === 'png' ? 'png' : 'jpg';
  const digits = String(doc.numPages).length;
  const render = async (i: number) => {
    const canvas = await renderPage(doc, i, { scale: o.dpi / 72 });
    return canvas.convertToBlob({ type, quality: o.quality });
  };
  if (pages.length === 1) {
    const blob = await render(pages[0] as number);
    return { ...(await output(blob)), zip: false };
  }
  const zip = await zipOutput();
  for (const [k, i] of pages.entries()) {
    progress?.(k / pages.length, `page ${i + 1}`);
    await zip.add(`${o.baseName}-${String(i + 1).padStart(digits, '0')}.${ext}`, await render(i));
  }
  return { ...(await zip.finish()), zip: true };
}

// ---------------- extract embedded images ----------------

export const nameOf = (o: unknown) => (o instanceof PDFName ? o.decodeText() : undefined);
const filtersOf = (d: PDFDict) => {
  const f = d.lookup(PDFName.of('Filter'));
  if (f instanceof PDFArray) return f.asArray().map((x) => nameOf(x) ?? '');
  const n = nameOf(f);
  return n ? [n] : [];
};
export const num = (d: PDFDict, k: string, dflt: number) => {
  const v = d.lookup(PDFName.of(k));
  return v instanceof PDFNumber ? v.asNumber() : dflt;
};

/** Undo PNG (10–15) or TIFF (2, 8-bit) predictors after Flate/LZW. */
export function unpredict(data: Uint8Array, parms: PDFDict | undefined): Uint8Array {
  if (!parms) return data;
  const predictor = num(parms, 'Predictor', 1);
  if (predictor < 2) return data;
  const colors = num(parms, 'Colors', 1);
  const bpc = num(parms, 'BitsPerComponent', 8);
  const cols = num(parms, 'Columns', 1);
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowBytes = Math.ceil((colors * bpc * cols) / 8);
  if (predictor === 2) {
    if (bpc !== 8) return data;
    const out = data.slice();
    for (let r = 0; r * rowBytes < out.length; r++)
      for (let i = r * rowBytes + colors; i < Math.min(out.length, (r + 1) * rowBytes); i++)
        out[i] = ((out[i] as number) + (out[i - colors] as number)) & 255;
    return out;
  }
  const rows = Math.floor(data.length / (rowBytes + 1));
  const out = new Uint8Array(rows * rowBytes);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowBytes + 1)];
    const src = r * (rowBytes + 1) + 1;
    const dst = r * rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const raw = data[src + i] as number;
      const a = i >= bpp ? (out[dst + i - bpp] as number) : 0;
      const b = r > 0 ? (out[dst - rowBytes + i] as number) : 0;
      const c = r > 0 && i >= bpp ? (out[dst - rowBytes + i - bpp] as number) : 0;
      let v = raw;
      if (type === 1) v = raw + a;
      else if (type === 2) v = raw + b;
      else if (type === 3) v = raw + ((a + b) >> 1);
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = raw + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      out[dst + i] = v & 255;
    }
  }
  return out;
}

function decodeSamples(stream: PDFRawStream): Uint8Array {
  const raw = decodePDFRawStream(stream).decode();
  const parms = stream.dict.lookup(PDFName.of('DecodeParms'));
  const p = parms instanceof PDFArray ? parms.lookup(parms.size() - 1) : parms;
  return unpredict(raw, p instanceof PDFDict ? p : undefined);
}

/** Read sample `i` of a row-packed bitmap with `bpc` bits per component. */
function sampler(data: Uint8Array, bpc: number, rowBytes: number, perPixel: number) {
  return (x: number, y: number, c: number) => {
    const bit = (x * perPixel + c) * bpc;
    if (bpc === 8) return data[y * rowBytes + (bit >> 3)] ?? 0;
    if (bpc === 16) return data[y * rowBytes + (bit >> 3)] ?? 0; // high byte
    const byte = data[y * rowBytes + (bit >> 3)] ?? 0;
    const shift = 8 - bpc - (bit & 7);
    const v = (byte >> shift) & ((1 << bpc) - 1);
    return Math.round((v * 255) / ((1 << bpc) - 1));
  };
}

interface Space {
  n: number;
  indexed?: boolean;
  toRgb(s: number[]): [number, number, number];
}

export function colorSpace(cs: unknown, depth = 0): Space | null {
  const name = nameOf(cs);
  const gray: Space = { n: 1, toRgb: ([g = 0]) => [g, g, g] };
  const rgbSpace: Space = { n: 3, toRgb: ([r = 0, g = 0, b = 0]) => [r, g, b] };
  const cmyk: Space = {
    n: 4,
    toRgb: ([c = 0, m = 0, y = 0, k = 0]) => [255 - Math.min(255, c + k), 255 - Math.min(255, m + k), 255 - Math.min(255, y + k)],
  };
  if (name === 'DeviceGray' || name === 'CalGray' || name === 'G') return gray;
  if (name === 'DeviceRGB' || name === 'CalRGB' || name === 'RGB') return rgbSpace;
  if (name === 'DeviceCMYK' || name === 'CMYK') return cmyk;
  if (!(cs instanceof PDFArray) || depth > 4) return null;
  const kind = nameOf(cs.lookup(0));
  if (kind === 'ICCBased') {
    const s = cs.lookup(1);
    const n = s instanceof PDFRawStream ? num(s.dict, 'N', 3) : 3;
    return n === 1 ? gray : n === 4 ? cmyk : rgbSpace;
  }
  if (kind === 'CalRGB' || kind === 'Lab') return rgbSpace;
  if (kind === 'CalGray') return gray;
  if (kind === 'Indexed' || kind === 'I') {
    const base = colorSpace(cs.lookup(1), depth + 1);
    const hival = (cs.lookup(2) as PDFNumber).asNumber();
    const lk = cs.lookup(3);
    const table =
      lk instanceof PDFRawStream
        ? decodePDFRawStream(lk).decode()
        : lk instanceof PDFString || lk instanceof PDFHexString
          ? lk.asBytes()
          : new Uint8Array();
    if (!base) return null;
    return {
      n: 1,
      indexed: true,
      toRgb: ([i = 0]) => {
        const k = Math.min(i, hival) * base.n;
        return base.toRgb(Array.from(table.subarray(k, k + base.n)));
      },
    };
  }
  if (kind === 'Separation' || kind === 'DeviceN') {
    const comps = kind === 'Separation' ? 1 : ((cs.lookup(1) as PDFArray)?.size() ?? 1);
    return {
      n: comps,
      toRgb: (s) => {
        const v = 255 - Math.max(...s);
        return [v, v, v];
      },
    };
  }
  return null;
}

/** Decode an image XObject to RGBA (null for masks, JBIG2/CCITT/JPX and colour spaces we can't map). */
export function toRgba(stream: PDFRawStream, withAlpha = true): { rgba: Uint8ClampedArray<ArrayBuffer>; w: number; h: number } | null {
  const d = stream.dict;
  if (d.lookup(PDFName.of('ImageMask'))?.toString() === 'true') return null;
  const w = num(d, 'Width', 0);
  const h = num(d, 'Height', 0);
  const bpc = num(d, 'BitsPerComponent', 8);
  const cs = colorSpace(d.lookup(PDFName.of('ColorSpace')));
  if (!w || !h || !cs) return null;
  const data = decodeSamples(stream);
  const rowBytes = Math.ceil((w * cs.n * bpc) / 8);
  if (data.length < rowBytes * h) return null;
  const at = sampler(data, bpc, rowBytes, cs.n);
  const dec = d.lookup(PDFName.of('Decode'));
  // [1 0] flips a single-channel image (not an indexed one: that would flip palette indexes)
  const invert = dec instanceof PDFArray && cs.n === 1 && !cs.indexed && (dec.lookup(0) as PDFNumber)?.asNumber?.() === 1;
  const rgba = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  const s: number[] = new Array(cs.n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < cs.n; c++) s[c] = at(x, y, c);
      const [r, g, b] = cs.toRgb(s);
      const o = (y * w + x) * 4;
      rgba[o] = invert ? 255 - r : r;
      rgba[o + 1] = invert ? 255 - g : g;
      rgba[o + 2] = invert ? 255 - b : b;
      rgba[o + 3] = 255;
    }
  const smask = withAlpha ? d.lookup(PDFName.of('SMask')) : undefined;
  if (smask instanceof PDFRawStream && num(smask.dict, 'Width', 0) === w && num(smask.dict, 'Height', 0) === h) {
    try {
      const a = decodeSamples(smask);
      const mbpc = num(smask.dict, 'BitsPerComponent', 8);
      const ma = sampler(a, mbpc, Math.ceil((w * mbpc) / 8), 1);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba[(y * w + x) * 4 + 3] = ma(x, y, 0);
    } catch {
      // keep opaque
    }
  }
  return { rgba, w, h };
}

async function toPng(stream: PDFRawStream): Promise<Blob | null> {
  const img = toRgba(stream);
  if (!img) return null;
  const canvas = new OffscreenCanvas(img.w, img.h);
  (canvas.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(new ImageData(img.rgba, img.w, img.h), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** Every image XObject reachable from each page (including inside form XObjects). */
function imagesByPage(doc: PDFDocument) {
  const seen = new Set<string>();
  const found: { page: number; ref: PDFRef; stream: PDFRawStream }[] = [];
  const visit = (res: unknown, page: number, depth: number) => {
    if (!(res instanceof PDFDict) || depth > 8) return;
    const xo = res.lookup(PDFName.of('XObject'));
    if (!(xo instanceof PDFDict)) return;
    for (const [, v] of xo.entries()) {
      const key = String(v);
      if (seen.has(key)) continue;
      seen.add(key);
      const obj = doc.context.lookup(v);
      if (!(obj instanceof PDFRawStream)) continue;
      const sub = nameOf(obj.dict.lookup(PDFName.of('Subtype')));
      if (sub === 'Image') found.push({ page, ref: v as PDFRef, stream: obj });
      else if (sub === 'Form') visit(obj.dict.lookup(PDFName.of('Resources')), page, depth + 1);
    }
  };
  for (const [i, p] of doc.getPages().entries()) visit(p.node.Resources(), i, 0);
  return found;
}

export async function extractImages(id: string, baseName: string, progress?: Progress) {
  const doc = await load(id);
  const images = imagesByPage(doc);
  if (!images.length) throw new Error('no embedded images found in this pdf');
  const zip = await zipOutput();
  let written = 0;
  let skipped = 0;
  const perPage = new Map<number, number>();
  for (const [k, im] of images.entries()) {
    progress?.(k / images.length, `image ${k + 1} of ${images.length}`);
    const n = (perPage.get(im.page) ?? 0) + 1;
    perPage.set(im.page, n);
    const name = `${baseName}-p${im.page + 1}-${n}`;
    const filters = filtersOf(im.stream.dict);
    const last = filters.at(-1);
    try {
      if (filters.length === 1 && last === 'DCTDecode') {
        await zip.add(`${name}.jpg`, im.stream.contents); // the original JPEG, byte for byte
      } else if (filters.length === 1 && last === 'JPXDecode') {
        await zip.add(`${name}.jp2`, im.stream.contents);
      } else if (!filters.some((f) => ['DCTDecode', 'JPXDecode', 'CCITTFaxDecode', 'JBIG2Decode'].includes(f))) {
        const png = await toPng(im.stream);
        if (!png) {
          skipped++;
          continue;
        }
        await zip.add(`${name}.png`, png);
      } else {
        skipped++;
        continue;
      }
      written++;
    } catch {
      skipped++;
    }
  }
  if (!written) throw new Error('these images use encodings panna can’t export losslessly — try pdf to image');
  return { ...(await zip.finish()), count: written, skipped };
}

/** Zip several workspace files into one (for "download all"). */
export async function zipFiles(items: { id: string; name: string }[]) {
  const zip = await zipOutput();
  for (const it of items) await zip.add(it.name, await fileOf(it.id));
  return zip.finish();
}
