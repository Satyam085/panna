// Protect, unlock, repair and compress with pdf-lib alone. The @cantoo fork reads and writes
// AES-256 encryption, and its parser walks objects without trusting the xref table, which is
// exactly what "repair" needs. ponytail: no qpdf pack; add one if linearization is ever wanted.
import { zlibSync } from 'fflate';
import {
  PDFDocument as Doc,
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from 'pdf-lib';
import { bytesOf, output } from '../io.ts';
import { colorSpace, nameOf, num, toRgba } from './convert.ts';
import { loadBytes, type Progress, save } from './util.ts';

export interface ProtectOptions {
  userPassword: string;
  ownerPassword: string;
  print: boolean;
  copy: boolean;
  /** change pages, annotate, fill forms, assemble */
  edit: boolean;
}

export async function protect(id: string, o: ProtectOptions) {
  if (!o.userPassword && !o.ownerPassword) throw new Error('set a password first');
  const doc = await loadBytes(await bytesOf(id));
  doc.encrypt({
    userPassword: o.userPassword,
    // no owner password given: a random one, so the restrictions can't be lifted with an empty one
    ownerPassword: o.ownerPassword || crypto.randomUUID(),
    permissions: {
      printing: o.print ? 'highResolution' : false,
      copying: o.copy,
      modifying: o.edit,
      annotating: o.edit,
      fillingForms: o.edit,
      documentAssembly: o.edit,
      contentAccessibility: true,
    },
  });
  return output(await save(doc), doc.getPageCount());
}

/** Decrypt with the user or owner password ("" for files that only carry restrictions). */
export async function unlock(id: string, password: string) {
  let doc: PDFDocument;
  try {
    doc = await Doc.load(await bytesOf(id), { password, updateMetadata: false, throwOnInvalidObject: false });
  } catch (e) {
    if (/password/i.test((e as Error).message)) throw new Error(password ? 'wrong password' : 'this pdf needs its password');
    throw e;
  }
  dropUnreachable(doc); // the old xref stream still names /Encrypt: it must not survive into the output
  return output(await save(doc), doc.getPageCount());
}

/** Re-parse object by object and write a fresh file with a clean xref. */
export async function repair(id: string) {
  const doc = await loadBytes(await bytesOf(id));
  const n = doc.getPageCount();
  if (!n) throw new Error('no pages could be rescued from this file');
  dropUnreachable(doc);
  return output(await save(doc), n);
}

// ---------- compress ----------
export type CompressLevel = 'lossless' | 'balanced' | 'strong';
const LOSSY = {
  balanced: { quality: 0.72, maxSide: 2400 },
  strong: { quality: 0.5, maxSide: 1400 },
} as const;

/** Visit every PDFRef reachable from `o` (direct objects are walked in place). */
function eachChild(o: PDFObject | undefined, fn: (child: PDFObject) => void) {
  if (o instanceof PDFDict) for (const [, v] of o.entries()) fn(v);
  else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) fn(o.get(i));
  else if (o instanceof PDFStream) fn(o.dict);
}

/** Drop objects nothing points at (old xref streams, orphaned fonts and images …). */
function dropUnreachable(doc: PDFDocument) {
  const live = new Set<string>();
  const visit = (o: PDFObject | undefined) => {
    if (o instanceof PDFRef) {
      if (live.has(o.tag)) return;
      live.add(o.tag);
      visit(doc.context.lookup(o));
    } else eachChild(o, visit);
  };
  const t = doc.context.trailerInfo;
  for (const root of [t.Root, t.Info, t.Encrypt]) visit(root as PDFObject | undefined);
  let dropped = 0;
  for (const [ref] of doc.context.enumerateIndirectObjects())
    if (!live.has(ref.tag)) {
      doc.context.delete(ref);
      dropped++;
    }
  return dropped;
}

/** Identical streams (fonts and images repeated by merges) collapse into one object. */
async function dedupeStreams(doc: PDFDocument) {
  const first = new Map<string, PDFRef>();
  const remap = new Map<string, PDFRef>();
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.contents.length < 256) continue;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', obj.contents as Uint8Array<ArrayBuffer>));
    const key = `${obj.dict.toString()}|${Array.from(hash.subarray(0, 16)).join('.')}`;
    const seen = first.get(key);
    if (seen) remap.set(ref.tag, seen);
    else first.set(key, ref);
  }
  if (!remap.size) return 0;
  const fix = (o: PDFObject | undefined): void => {
    if (o instanceof PDFDict) {
      for (const [k, v] of o.entries()) {
        const to = v instanceof PDFRef ? remap.get(v.tag) : undefined;
        if (to) o.set(k, to);
        else fix(v);
      }
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) {
        const v = o.get(i);
        const to = v instanceof PDFRef ? remap.get(v.tag) : undefined;
        if (to) o.set(i, to);
        else fix(v);
      }
    } else if (o instanceof PDFStream) fix(o.dict);
  };
  for (const [, obj] of doc.context.enumerateIndirectObjects()) fix(obj);
  return remap.size;
}

/** Flate-compress streams stored uncompressed. */
function deflateStreams(doc: PDFDocument) {
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.has(PDFName.of('Filter')) || obj.contents.length < 64) continue;
    const z = zlibSync(obj.contents, { level: 9 });
    if (z.length >= obj.contents.length) continue;
    const dict = obj.dict.clone(doc.context);
    dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
    dict.delete(PDFName.of('DecodeParms'));
    doc.context.assign(ref, PDFRawStream.of(dict, z));
  }
}

async function decodeForRecompress(s: PDFRawStream): Promise<{ src: CanvasImageSource; w: number; h: number } | null> {
  const d = s.dict;
  if (d.has(PDFName.of('Mask')) || d.has(PDFName.of('Decode')) || d.lookup(PDFName.of('ImageMask'))?.toString() === 'true') return null;
  const cs = colorSpace(d.lookup(PDFName.of('ColorSpace')));
  if (!cs || cs.n === 4 || cs.indexed) return null; // CMYK and palettes: JPEG would shift or bloat them
  const filter = d.lookup(PDFName.of('Filter'));
  const f = filter instanceof PDFArray ? (filter.size() === 1 ? nameOf(filter.lookup(0)) : 'chain') : nameOf(filter);
  if (f === 'DCTDecode') {
    const bmp = await createImageBitmap(new Blob([s.contents as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }));
    return { src: bmp, w: bmp.width, h: bmp.height };
  }
  if (f && f !== 'FlateDecode' && f !== 'LZWDecode') return null; // JPX, JBIG2, CCITT, chains
  if (num(d, 'BitsPerComponent', 8) !== 8 || s.contents.length < 50_000) return null; // line art and icons stay lossless
  const img = toRgba(s, false);
  if (!img) return null;
  const c = new OffscreenCanvas(img.w, img.h);
  (c.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(new ImageData(img.rgba, img.w, img.h), 0, 0);
  return { src: c, w: img.w, h: img.h };
}

/** Re-encode photos as JPEG at `quality`, downscaled to `maxSide`; keeps each one only if it shrank. */
async function recompressImages(doc: PDFDocument, o: { quality: number; maxSide: number }, progress?: Progress) {
  const masks = new Set<string>();
  const images: [PDFRef, PDFRawStream][] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || nameOf(obj.dict.lookup(PDFName.of('Subtype'))) !== 'Image') continue;
    images.push([ref, obj]);
    const sm = obj.dict.get(PDFName.of('SMask'));
    if (sm instanceof PDFRef) masks.add(sm.tag);
  }
  let changed = 0;
  for (const [i, [ref, s]] of images.entries()) {
    progress?.((0.85 * i) / images.length, `image ${i + 1} of ${images.length}`);
    if (masks.has(ref.tag)) continue; // soft masks (transparency) stay exact
    let decoded: Awaited<ReturnType<typeof decodeForRecompress>> = null;
    try {
      decoded = await decodeForRecompress(s);
    } catch {
      continue; // undecodable here: leave it alone
    }
    if (!decoded) continue;
    const k = Math.min(1, o.maxSide / Math.max(decoded.w, decoded.h));
    const w = Math.max(1, Math.round(decoded.w * k));
    const h = Math.max(1, Math.round(decoded.h * k));
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
    g.imageSmoothingQuality = 'high';
    g.drawImage(decoded.src, 0, 0, w, h);
    if ('close' in decoded.src) (decoded.src as ImageBitmap).close();
    const jpg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: o.quality })).arrayBuffer());
    if (jpg.length > s.contents.length * 0.9) continue;
    const dict = s.dict.clone(doc.context);
    for (const key of ['Filter', 'DecodeParms', 'Decode', 'ColorSpace', 'BitsPerComponent', 'Width', 'Height', 'Length'])
      dict.delete(PDFName.of(key));
    dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
    dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
    dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    dict.set(PDFName.of('Width'), PDFNumber.of(w));
    dict.set(PDFName.of('Height'), PDFNumber.of(h));
    doc.context.assign(ref, PDFRawStream.of(dict, jpg));
    changed++;
  }
  return changed;
}

/** Smaller file: lossless clean-up always; photos re-encoded for balanced/strong. Never grows a file. */
export async function compress(id: string, level: CompressLevel, progress?: Progress) {
  const src = await bytesOf(id);
  const doc = await loadBytes(src);
  const images = level === 'lossless' ? 0 : await recompressImages(doc, LOSSY[level], progress);
  progress?.(0.88, 'cleaning up');
  const merged = await dedupeStreams(doc);
  deflateStreams(doc);
  dropUnreachable(doc);
  progress?.(0.93, 'saving');
  const out = await save(doc);
  const smaller = out.length < src.length;
  return { ...(await output(smaller ? out : src, doc.getPageCount())), images, merged, smaller };
}
