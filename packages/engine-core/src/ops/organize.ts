import { everyN, type PageRange, parseRanges, rangeIndexes, type WrittenFile } from '@panna/tool-sdk';
import { degrees, PDFDocument } from 'pdf-lib';
import { output } from '../io.ts';
import { load, norm, type OutlineItem, type Progress, placer, readOutline, save, writeOutline } from './util.ts';

/** Swap pages for full-page pictures of them (as displayed, so rotation is baked in). */
export async function replaceWithImages(id: string, shots: { page: number; jpg: Uint8Array }[]) {
  const doc = await load(id);
  for (const s of shots) {
    const old = doc.getPage(s.page);
    const pl = placer(old);
    const img = await doc.embedJpg(s.jpg);
    const page = doc.insertPage(s.page, [pl.width, pl.height]);
    page.drawImage(img, { x: 0, y: 0, width: pl.width, height: pl.height });
    doc.removePage(s.page + 1);
  }
  return output(await save(doc), doc.getPageCount());
}

export interface MergeInput {
  id: string;
  /** page ranges like "1-3,5"; empty = all */
  ranges?: string;
  /** bookmark title for this file's first page */
  title?: string;
}

export async function merge(inputs: MergeInput[], opts: { bookmarks: boolean }, progress?: Progress) {
  const out = await PDFDocument.create();
  const outline: OutlineItem[] = [];
  for (const [i, inp] of inputs.entries()) {
    progress?.(i / inputs.length, `adding file ${i + 1} of ${inputs.length}`);
    const src = await load(inp.id);
    const total = src.getPageCount();
    const idx = inp.ranges?.trim() ? rangeIndexes(parseRanges(inp.ranges, total)) : src.getPageIndices();
    const start = out.getPageCount();
    for (const p of await out.copyPages(src, idx)) out.addPage(p);
    if (opts.bookmarks && idx.length) outline.push({ title: inp.title ?? `file ${i + 1}`, page: start, children: [] });
  }
  if (opts.bookmarks) writeOutline(out, outline);
  progress?.(0.95, 'saving');
  return output(await save(out), out.getPageCount());
}

/** One output document per page group (0-based indexes). */
async function extractGroups(id: string, groups: number[][], progress?: Progress) {
  const src = await load(id);
  const files: WrittenFile[] = [];
  for (const [i, g] of groups.entries()) {
    progress?.(i / groups.length, `writing part ${i + 1} of ${groups.length}`);
    const doc = await PDFDocument.create();
    for (const p of await doc.copyPages(src, g)) doc.addPage(p);
    files.push(await output(await save(doc), g.length));
  }
  return files;
}

export type SplitMode =
  | { kind: 'ranges'; spec: string }
  | { kind: 'every'; n: number }
  | { kind: 'bookmarks' }
  | { kind: 'extract'; pages: number[] };

/** Returns one file per part, with the 1-based range label each part covers. */
export async function split(id: string, mode: SplitMode, progress?: Progress) {
  const src = await load(id);
  const total = src.getPageCount();
  let ranges: PageRange[];
  if (mode.kind === 'ranges') ranges = parseRanges(mode.spec, total);
  else if (mode.kind === 'every') ranges = everyN(total, mode.n);
  else if (mode.kind === 'extract') {
    if (!mode.pages.length) throw new Error('select at least one page');
    const files = await extractGroups(id, [mode.pages], progress);
    return files.map((f) => ({ ...f, label: 'selected' }));
  } else {
    const starts = [
      ...new Set(
        readOutline(src)
          .map((o) => o.page)
          .filter((p) => p >= 0),
      ),
    ].sort((a, b) => a - b);
    if (!starts.length) throw new Error('this pdf has no top-level bookmarks to split by');
    if (starts[0] !== 0) starts.unshift(0);
    ranges = starts.map((s, i) => [s + 1, (starts[i + 1] ?? total) as number]);
  }
  const groups = ranges.map(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));
  const files = await extractGroups(id, groups, progress);
  return files.map((f, i) => {
    const [a, b] = ranges[i] as PageRange;
    return { ...f, label: a === b ? `${a}` : `${a}-${b}` };
  });
}

/** A page of the organize canvas: a page from some file (rotated by `rotate`), or a blank. */
export type PageSpec = { file: string; index: number; rotate?: number } | { blank: [w: number, h: number] };

/** Build a new document from a page list: reorder, rotate, delete, duplicate, insert. */
export async function assemble(pages: PageSpec[], progress?: Progress) {
  if (!pages.length) throw new Error('no pages left');
  const out = await PDFDocument.create();
  const docs = new Map<string, PDFDocument>();
  for (const [i, spec] of pages.entries()) {
    if (i % 20 === 0) progress?.(i / pages.length, `page ${i + 1} of ${pages.length}`);
    if ('blank' in spec) {
      out.addPage(spec.blank);
      continue;
    }
    let src = docs.get(spec.file);
    if (!src) {
      src = await load(spec.file);
      docs.set(spec.file, src);
    }
    const [page] = await out.copyPages(src, [spec.index]);
    if (!page) continue;
    if (spec.rotate) page.setRotation(degrees(norm(page.getRotation().angle + spec.rotate)));
    out.addPage(page);
  }
  progress?.(0.95, 'saving');
  return output(await save(out), out.getPageCount());
}

export async function rotate(id: string, pages: number[], angle: number) {
  const doc = await load(id);
  const all = doc.getPages();
  for (const i of pages) {
    const p = all[i];
    if (p) p.setRotation(degrees(norm(p.getRotation().angle + angle)));
  }
  return output(await save(doc), all.length);
}

/** Crop box as fractions of the page as displayed (x/y from the top-left, like the UI). */
export interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export async function crop(id: string, pages: number[], box: CropBox, alsoMedia: boolean) {
  const doc = await load(id);
  const all = doc.getPages();
  for (const i of pages) {
    const page = all[i];
    if (!page) continue;
    const pl = placer(page);
    // visual rect (origin bottom-left) → two user-space corners
    const vx0 = box.x * pl.width;
    const vx1 = (box.x + box.w) * pl.width;
    const vy1 = (1 - box.y) * pl.height;
    const vy0 = (1 - box.y - box.h) * pl.height;
    const a = pl.map(vx0, vy0);
    const b = pl.map(vx1, vy1);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x);
    const h = Math.abs(a.y - b.y);
    page.setCropBox(x, y, w, h);
    if (alsoMedia) page.setMediaBox(x, y, w, h);
  }
  return output(await save(doc), all.length);
}
