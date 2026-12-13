import { parseRanges, rangeIndexes, tileCentres } from '@panna/tool-sdk';
import {
  BlendMode,
  concatTransformationMatrix,
  degrees,
  PDFArray,
  PDFCheckBox,
  PDFDict,
  type PDFDocument,
  PDFDropdown,
  type PDFFont,
  PDFHexString,
  PDFName,
  PDFOptionList,
  type PDFPage,
  PDFRadioGroup,
  PDFSignature,
  PDFString,
  PDFTextField,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
} from 'pdf-lib';
import { bytesOf, output } from '../io.ts';
import { notoFont, scriptRuns } from './fonts.ts';
import { gridPoint, hexColor, load, type Progress, placer, save } from './util.ts';

const FONTS = {
  helvetica: StandardFonts.Helvetica,
  'helvetica-bold': StandardFonts.HelveticaBold,
  times: StandardFonts.TimesRoman,
  courier: StandardFonts.Courier,
} as const;
export type FontName = keyof typeof FONTS;

async function font(doc: PDFDocument, name: FontName, sample: string): Promise<PDFFont> {
  const f = await doc.embedFont(FONTS[name]);
  try {
    f.encodeText(sample);
  } catch {
    throw new Error('that text has characters the built-in pdf fonts can’t show — use latin letters for now');
  }
  return f;
}

const pagesOf = (doc: PDFDocument, spec?: string) =>
  spec?.trim() ? [...new Set(rangeIndexes(parseRanges(spec, doc.getPageCount())))] : doc.getPageIndices();

// ---------------- watermark ----------------
export interface WatermarkOptions {
  kind: 'text' | 'image';
  text: string;
  font: FontName;
  fontSize: number;
  color: string;
  /** workspace image (png/jpg) for image watermarks */
  imageId?: string;
  /** image width as a fraction of the page width */
  imageScale: number;
  opacity: number;
  /** degrees, counter-clockwise as seen on the page */
  rotation: number;
  position: string;
  tile: boolean;
  pages: string;
}

export async function watermark(id: string, o: WatermarkOptions, progress?: Progress) {
  const doc = await load(id);
  const f = o.kind === 'text' ? await font(doc, o.font, o.text) : undefined;
  let img: Awaited<ReturnType<PDFDocument['embedPng']>> | undefined;
  if (o.kind === 'image') {
    if (!o.imageId) throw new Error('pick an image for the watermark');
    const b = await bytesOf(o.imageId);
    img = b[0] === 0x89 ? await doc.embedPng(b) : await doc.embedJpg(b);
  }
  const color = hexColor(o.color);
  const pages = doc.getPages();
  const list = pagesOf(doc, o.pages);
  for (const [k, i] of list.entries()) {
    if (k % 25 === 0) progress?.(k / list.length);
    const page = pages[i] as PDFPage;
    const pl = placer(page);
    const w = f ? f.widthOfTextAtSize(o.text, o.fontSize) : pl.width * o.imageScale;
    const h = f ? f.heightAtSize(o.fontSize, { descender: false }) : img ? (w * img.height) / img.width : 0;
    const centres = o.tile ? tileCentres(w, h, pl.width, pl.height) : [gridPoint(o.position, pl.width, pl.height, w, h, 36)];
    for (const { cx, cy } of centres) {
      const a = pl.centred(cx, cy, w, h, o.rotation);
      if (f) page.drawText(o.text, { x: a.x, y: a.y, size: o.fontSize, font: f, color, opacity: o.opacity, rotate: degrees(a.rotate) });
      else if (img) page.drawImage(img, { x: a.x, y: a.y, width: w, height: h, opacity: o.opacity, rotate: degrees(a.rotate) });
    }
  }
  return output(await save(doc), pages.length);
}

// ---------------- page numbers & bates ----------------
export interface NumberOptions {
  /** b|t + l|c|r, e.g. "bc" */
  position: string;
  format: string;
  start: number;
  skipFirst: boolean;
  fontSize: number;
  margin: number;
  color: string;
  font: FontName;
}

function drawLabel(page: PDFPage, text: string, f: PDFFont, o: { position: string; fontSize: number; margin: number; color: string }) {
  const pl = placer(page);
  const w = f.widthOfTextAtSize(text, o.fontSize);
  const h = f.heightAtSize(o.fontSize, { descender: false });
  const { cx, cy } = gridPoint(o.position, pl.width, pl.height, w, h, o.margin);
  const a = pl.centred(cx, cy, w, h, 0);
  page.drawText(text, { x: a.x, y: a.y, size: o.fontSize, font: f, color: hexColor(o.color), rotate: degrees(a.rotate) });
}

export const formatNumber = (format: string, n: number, total: number) =>
  format.replaceAll('{n}', String(n)).replaceAll('{total}', String(total));

export async function pageNumbers(id: string, o: NumberOptions) {
  const doc = await load(id);
  const pages = doc.getPages();
  const first = o.skipFirst ? 1 : 0;
  const total = pages.length - first + o.start - 1;
  const f = await font(doc, o.font, formatNumber(o.format, total, total));
  pages.forEach((p, i) => {
    if (i >= first) drawLabel(p, formatNumber(o.format, o.start + i - first, total), f, o);
  });
  return output(await save(doc), pages.length);
}

export interface BatesOptions {
  prefix: string;
  suffix: string;
  digits: number;
  start: number;
  position: string;
  fontSize: number;
  margin: number;
  color: string;
}

export const batesLabel = (o: Pick<BatesOptions, 'prefix' | 'suffix' | 'digits'>, n: number) =>
  `${o.prefix}${String(n).padStart(o.digits, '0')}${o.suffix}`;

/** Stamps consecutive Bates numbers; returns the next number so files can continue the sequence. */
export async function bates(id: string, o: BatesOptions) {
  const doc = await load(id);
  const pages = doc.getPages();
  const f = await font(doc, 'helvetica', batesLabel(o, o.start));
  for (const [i, p] of pages.entries()) drawLabel(p, batesLabel(o, o.start + i), f, o);
  return { ...(await output(await save(doc), pages.length)), next: o.start + pages.length };
}

// ---------------- stamps: signatures, overlays, shapes ----------------
/** Positions are fractions of the page as displayed, origin top-left (as in the UI). */
export type StampItem =
  | { kind: 'image'; page: number; x: number; y: number; w: number; h: number; png: Uint8Array; opacity?: number }
  | { kind: 'text'; page: number; x: number; y: number; text: string; size: number; color: string; font?: FontName; opacity?: number }
  | {
      kind: 'rect';
      page: number;
      x: number;
      y: number;
      w: number;
      h: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      /** 'multiply' darkens like a highlighter pen instead of covering */
      blend?: 'multiply';
    }
  | {
      kind: 'ellipse';
      page: number;
      x: number;
      y: number;
      w: number;
      h: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
    }
  | { kind: 'line'; page: number; x: number; y: number; x2: number; y2: number; color: string; width: number; opacity?: number };

export async function stamp(id: string, items: StampItem[], progress?: Progress) {
  const doc = await load(id);
  const pages = doc.getPages();
  const images = new Map<Uint8Array, Awaited<ReturnType<PDFDocument['embedPng']>>>();
  const fonts = new Map<string, PDFFont>();
  for (const [k, it] of items.entries()) {
    if (k % 25 === 0) progress?.(k / items.length);
    const page = pages[it.page];
    if (!page) continue;
    const pl = placer(page);
    const rotate = degrees(pl.rotation);
    if (it.kind === 'image') {
      let img = images.get(it.png);
      if (!img) {
        img = it.png[0] === 0x89 ? await doc.embedPng(it.png) : await doc.embedJpg(it.png);
        images.set(it.png, img);
      }
      const a = pl.map(it.x * pl.width, (1 - it.y - it.h) * pl.height);
      page.drawImage(img, { ...a, width: it.w * pl.width, height: it.h * pl.height, rotate, opacity: it.opacity ?? 1 });
    } else if (it.kind === 'text') {
      const key = it.font ?? 'helvetica';
      let latin = fonts.get(key);
      if (!latin) {
        latin = await doc.embedFont(FONTS[key]);
        fonts.set(key, latin);
      }
      const ascent = latin.heightAtSize(it.size, { descender: false });
      for (const [li, line] of it.text.split('\n').entries()) {
        let vx = it.x * pl.width;
        const vy = (1 - it.y) * pl.height - ascent - li * it.size * 1.2;
        for (const run of scriptRuns(line)) {
          const f = run.script === 'latin' ? latin : await notoFont(doc, run.script);
          try {
            f.encodeText(run.text);
          } catch {
            throw new Error('that text has characters panna can’t write yet: latin, gujarati and hindi work');
          }
          page.drawText(run.text, {
            ...pl.map(vx, vy),
            size: it.size,
            font: f,
            color: hexColor(it.color),
            rotate,
            opacity: it.opacity ?? 1,
          });
          vx += f.widthOfTextAtSize(run.text, it.size);
        }
      }
    } else if (it.kind === 'rect' || it.kind === 'ellipse') {
      const w = it.w * pl.width;
      const h = it.h * pl.height;
      const style = {
        ...(it.fill ? { color: hexColor(it.fill) } : {}),
        ...(it.stroke ? { borderColor: hexColor(it.stroke), borderWidth: it.strokeWidth ?? 1 } : {}),
        opacity: it.opacity ?? 1,
        borderOpacity: it.opacity ?? 1,
      };
      if (it.kind === 'rect') {
        const a = pl.map(it.x * pl.width, (1 - it.y - it.h) * pl.height);
        page.drawRectangle({ ...a, width: w, height: h, rotate, ...style, ...(it.blend ? { blendMode: BlendMode.Multiply } : {}) });
      } else {
        const c = pl.map((it.x + it.w / 2) * pl.width, (1 - it.y - it.h / 2) * pl.height);
        const sideways = pl.rotation % 180 !== 0;
        page.drawEllipse({ ...c, xScale: (sideways ? h : w) / 2, yScale: (sideways ? w : h) / 2, ...style });
      }
    } else {
      const s = pl.map(it.x * pl.width, (1 - it.y) * pl.height);
      const e = pl.map(it.x2 * pl.width, (1 - it.y2) * pl.height);
      page.drawLine({ start: s, end: e, thickness: it.width, color: hexColor(it.color), opacity: it.opacity ?? 1 });
    }
  }
  return output(await save(doc), pages.length);
}

// ---------------- metadata ----------------
export interface Meta {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
}

const infoDict = (doc: PDFDocument) => {
  const info = doc.context.lookup(doc.context.trailerInfo.Info);
  return info instanceof PDFDict ? info : undefined;
};

function hasJs(doc: PDFDocument): boolean {
  const names = doc.catalog.lookup(PDFName.of('Names'));
  if (names instanceof PDFDict && names.has(PDFName.of('JavaScript'))) return true;
  const oa = doc.catalog.lookup(PDFName.of('OpenAction'));
  return oa instanceof PDFDict && oa.lookup(PDFName.of('S'))?.toString() === '/JavaScript';
}

/** One OCR result: a text-only page from tesseract, and the clockwise skew (radians) it was read at. */
export interface TextLayer {
  page: number;
  pdf: Uint8Array;
  angle: number;
}

/**
 * Lays invisible OCR text over pages ("sandwich" PDF). A page read straightened is turned by the same
 * angle first, so the scan comes out straight and the text sits on it.
 */
export async function addTextLayers(id: string, layers: TextLayer[], progress?: Progress) {
  const doc = await load(id);
  const pages = doc.getPages();
  for (const [k, l] of layers.entries()) {
    progress?.(k / layers.length);
    const page = pages[l.page];
    if (!page) continue;
    if (l.angle) {
      // visual clockwise = negative in pdf space (y up); turn about the visible centre
      const { x, y, width, height } = page.getCropBox();
      const [cx, cy, c, s] = [x + width / 2, y + height / 2, Math.cos(-l.angle), Math.sin(-l.angle)];
      const ctx = doc.context;
      page.node.wrapContentStreams(
        ctx.register(
          ctx.contentStream([pushGraphicsState(), concatTransformationMatrix(c, s, -s, c, cx - cx * c + cy * s, cy - cx * s - cy * c)]),
        ),
        ctx.register(ctx.contentStream([popGraphicsState()])),
      );
    }
    const [layer] = await doc.embedPdf(l.pdf);
    if (!layer) continue;
    const pl = placer(page);
    const at = pl.centred(pl.width / 2, pl.height / 2, pl.width, pl.height);
    page.drawPage(layer, { x: at.x, y: at.y, width: pl.width, height: pl.height, rotate: degrees(at.rotate) });
  }
  return output(await save(doc), doc.getPageCount());
}

export async function getMeta(id: string) {
  const doc = await load(id);
  const names = doc.catalog.lookup(PDFName.of('Names'));
  return {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: doc.getKeywords() ?? '',
    creator: doc.getCreator() ?? '',
    producer: doc.getProducer() ?? '',
    created: doc.getCreationDate()?.toISOString() ?? '',
    modified: doc.getModificationDate()?.toISOString() ?? '',
    xmp: doc.catalog.has(PDFName.of('Metadata')),
    javascript: hasJs(doc),
    attachments: names instanceof PDFDict && names.has(PDFName.of('EmbeddedFiles')),
  };
}

/** Remove document info, XMP, JavaScript (document, page, annotation actions) and private app data. */
export function scrubDoc(doc: PDFDocument) {
  const info = infoDict(doc);
  if (info) for (const k of info.keys()) info.delete(k);
  const cat = doc.catalog;
  cat.delete(PDFName.of('Metadata'));
  cat.delete(PDFName.of('PieceInfo'));
  cat.delete(PDFName.of('AA'));
  const oa = cat.lookup(PDFName.of('OpenAction'));
  if (oa instanceof PDFDict && oa.lookup(PDFName.of('S'))?.toString() === '/JavaScript') cat.delete(PDFName.of('OpenAction'));
  const names = cat.lookup(PDFName.of('Names'));
  if (names instanceof PDFDict) names.delete(PDFName.of('JavaScript'));
  const isJsAction = (a: unknown) => a instanceof PDFDict && a.lookup(PDFName.of('S'))?.toString() === '/JavaScript';
  for (const page of doc.getPages()) {
    page.node.delete(PDFName.of('AA'));
    page.node.delete(PDFName.of('Metadata'));
    page.node.delete(PDFName.of('PieceInfo'));
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (annots instanceof PDFArray)
      for (let i = 0; i < annots.size(); i++) {
        const a = annots.lookup(i);
        if (!(a instanceof PDFDict)) continue;
        a.delete(PDFName.of('AA'));
        if (isJsAction(a.lookup(PDFName.of('A')))) a.delete(PDFName.of('A'));
      }
  }
  const form = cat.lookup(PDFName.of('AcroForm'));
  if (form instanceof PDFDict) {
    const fields = form.lookup(PDFName.of('Fields'));
    const walk = (arr: unknown, depth: number) => {
      if (!(arr instanceof PDFArray) || depth > 16) return;
      for (let i = 0; i < arr.size(); i++) {
        const f = arr.lookup(i);
        if (!(f instanceof PDFDict)) continue;
        f.delete(PDFName.of('AA'));
        walk(f.lookup(PDFName.of('Kids')), depth + 1);
      }
    };
    walk(fields, 0);
  }
}

export async function setMeta(id: string, m: Partial<Meta>, scrub: boolean) {
  const doc = await load(id);
  if (scrub) scrubDoc(doc);
  if (m.title !== undefined) doc.setTitle(m.title);
  if (m.author !== undefined) doc.setAuthor(m.author);
  if (m.subject !== undefined) doc.setSubject(m.subject);
  if (m.keywords !== undefined)
    doc.setKeywords(
      m.keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
    );
  if (m.creator !== undefined) doc.setCreator(m.creator);
  if (m.producer !== undefined) doc.setProducer(m.producer);
  if (scrub) {
    // setX() above may have re-added empty keys; drop the empty ones
    const info = infoDict(doc);
    if (info)
      for (const k of info.keys()) {
        const v = info.lookup(k);
        if ((v instanceof PDFString || v instanceof PDFHexString) && !v.decodeText()) info.delete(k);
      }
  }
  return output(await save(doc), doc.getPageCount());
}

// ---------------- forms ----------------
export interface FieldInfo {
  name: string;
  type: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'signature' | 'button';
  value: string | boolean | string[];
  options?: string[];
  readOnly: boolean;
  multiline?: boolean;
}

export async function getFields(id: string): Promise<{ fields: FieldInfo[]; xfa: boolean }> {
  const doc = await load(id);
  const af = doc.catalog.lookup(PDFName.of('AcroForm'));
  const xfa = af instanceof PDFDict && af.has(PDFName.of('XFA'));
  const fields: FieldInfo[] = [];
  for (const f of doc.getForm().getFields()) {
    const base = { name: f.getName(), readOnly: f.isReadOnly() };
    if (f instanceof PDFTextField) fields.push({ ...base, type: 'text', value: f.getText() ?? '', multiline: f.isMultiline() });
    else if (f instanceof PDFCheckBox) fields.push({ ...base, type: 'checkbox', value: f.isChecked() });
    else if (f instanceof PDFRadioGroup) fields.push({ ...base, type: 'radio', value: f.getSelected() ?? '', options: f.getOptions() });
    else if (f instanceof PDFDropdown) fields.push({ ...base, type: 'dropdown', value: f.getSelected()[0] ?? '', options: f.getOptions() });
    else if (f instanceof PDFOptionList) fields.push({ ...base, type: 'list', value: f.getSelected(), options: f.getOptions() });
    else if (f instanceof PDFSignature) fields.push({ ...base, type: 'signature', value: '' });
  }
  return { fields, xfa };
}

export async function fillForm(id: string, values: Record<string, string | boolean | string[]>, flatten: boolean) {
  const doc = await load(id);
  const form = doc.getForm();
  for (const [name, v] of Object.entries(values)) {
    const f = form.getFieldMaybe(name);
    if (!f || f.isReadOnly()) continue;
    if (f instanceof PDFTextField) f.setText(String(v ?? ''));
    else if (f instanceof PDFCheckBox) v ? f.check() : f.uncheck();
    else if (f instanceof PDFRadioGroup) v ? f.select(String(v)) : f.clear();
    else if (f instanceof PDFDropdown) v ? f.select(String(v)) : f.clear();
    else if (f instanceof PDFOptionList) Array.isArray(v) && v.length ? f.select(v) : f.clear();
  }
  try {
    form.updateFieldAppearances(await doc.embedFont(StandardFonts.Helvetica));
  } catch {
    throw new Error('a field has characters the built-in pdf font can’t show — use latin letters for now');
  }
  if (flatten) form.flatten();
  return output(await save(doc), doc.getPageCount());
}
