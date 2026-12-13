// Page imposition: n-up sheets and saddle-stitch booklets.
import { degrees, PDFDocument, type PDFEmbeddedPage, type PDFPage, rgb } from 'pdf-lib';
import { output } from '../io.ts';
import { load, norm, type Progress, save } from './util.ts';

export type SheetSize = 'a4' | 'letter' | 'source';
const SHEETS = { a4: [595.28, 841.89], letter: [612, 792] } as const;

/** cols × rows and whether the sheet is landscape, per pages-per-sheet. */
export const GRIDS: Record<number, [cols: number, rows: number, landscape: boolean]> = {
  2: [2, 1, true],
  4: [2, 2, false],
  6: [3, 2, true],
  8: [2, 4, false],
  9: [3, 3, false],
  16: [4, 4, false],
};

/** Upright size of a page as displayed (rotation applied). */
const visual = (e: PDFEmbeddedPage, r: number) => (r % 180 ? [e.height, e.width] : [e.width, e.height]) as [number, number];

/** Draw an embedded page upright and centred in the box (x, y, w, h). */
function place(sheet: PDFPage, e: PDFEmbeddedPage, r: number, x: number, y: number, w: number, h: number, border: boolean) {
  const [vw, vh] = visual(e, r);
  const s = Math.min(w / vw, h / vh);
  const cx = x + (w - vw * s) / 2;
  const cy = y + (h - vh * s) / 2;
  // rotating by -r around the draw point; shift so the upright result lands at (cx, cy)
  const at =
    r === 90 ? [cx, cy + e.width * s] : r === 180 ? [cx + e.width * s, cy + e.height * s] : r === 270 ? [cx + e.height * s, cy] : [cx, cy];
  sheet.drawPage(e, { x: at[0] as number, y: at[1] as number, xScale: s, yScale: s, rotate: degrees(-r) });
  if (border) sheet.drawRectangle({ x: cx, y: cy, width: vw * s, height: vh * s, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
}

async function embedAll(out: PDFDocument, id: string) {
  const src = await load(id);
  const pages = src.getPages();
  const embedded = await out.embedPages(pages);
  return { embedded, rotation: pages.map((p) => norm(p.getRotation().angle)), first: pages[0] };
}

function sheetSize(size: SheetSize, first: PDFPage | undefined, landscape: boolean): [number, number] {
  const src = size === 'source' && first;
  let [w, h]: readonly number[] = src ? [first.getWidth(), first.getHeight()] : SHEETS[size === 'source' ? 'a4' : size];
  if (src && norm(first.getRotation().angle) % 180) [w, h] = [h, w];
  const a = Math.min(w ?? 0, h ?? 0);
  const b = Math.max(w ?? 0, h ?? 0);
  return landscape ? [b, a] : [a, b];
}

export interface NupOptions {
  perSheet: number;
  sheet: SheetSize;
  /** 'row': left→right then down; 'col': top→bottom then across */
  order: 'row' | 'col';
  margin: number;
  border: boolean;
}

export async function nup(id: string, o: NupOptions, progress?: Progress) {
  const grid = GRIDS[o.perSheet];
  if (!grid) throw new Error(`${o.perSheet} pages per sheet isn't supported`);
  const [cols, rows, landscape] = grid;
  const out = await PDFDocument.create();
  const { embedded, rotation, first } = await embedAll(out, id);
  const [W, H] = sheetSize(o.sheet, first, landscape);
  const gap = o.margin / 2;
  const cw = (W - 2 * o.margin - (cols - 1) * gap) / cols;
  const ch = (H - 2 * o.margin - (rows - 1) * gap) / rows;
  let sheet: PDFPage | undefined;
  for (const [i, e] of embedded.entries()) {
    const slot = i % o.perSheet;
    if (slot === 0) {
      sheet = out.addPage([W, H]);
      progress?.(i / embedded.length, `sheet ${out.getPageCount()}`);
    }
    const col = o.order === 'row' ? slot % cols : Math.floor(slot / rows);
    const row = o.order === 'row' ? Math.floor(slot / cols) : slot % rows;
    const x = o.margin + col * (cw + gap);
    const y = H - o.margin - (row + 1) * ch - row * gap;
    place(sheet as PDFPage, e, rotation[i] ?? 0, x, y, cw, ch, o.border);
  }
  return output(await save(out), out.getPageCount());
}

/** Saddle-stitch order: for n pages (a multiple of 4), sheet k front = [n-1-2k, 2k], back = [2k+1, n-2-2k]. */
export function bookletOrder(count: number): [left: number, right: number][] {
  const n = Math.ceil(count / 4) * 4;
  const sides: [number, number][] = [];
  for (let k = 0; k < n / 4; k++) {
    sides.push([n - 1 - 2 * k, 2 * k]);
    sides.push([2 * k + 1, n - 2 - 2 * k]);
  }
  return sides; // indexes ≥ count are blank pages
}

export async function booklet(id: string, o: { sheet: SheetSize; margin: number }, progress?: Progress) {
  const out = await PDFDocument.create();
  const { embedded, rotation, first } = await embedAll(out, id);
  const [W, H] = sheetSize(o.sheet, first, true);
  const half = W / 2;
  for (const [i, pair] of bookletOrder(embedded.length).entries()) {
    progress?.(i / embedded.length, `side ${i + 1}`);
    const sheet = out.addPage([W, H]);
    for (const [j, idx] of pair.entries()) {
      const e = embedded[idx];
      if (e) place(sheet, e, rotation[idx] ?? 0, j * half + o.margin, o.margin, half - 2 * o.margin, H - 2 * o.margin, false);
    }
  }
  return output(await save(out), out.getPageCount());
}
