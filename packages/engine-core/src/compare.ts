// compare: word-level text diff of two pdfs (pdf.js text + myers), and per-page pixel diffs.
import { diff } from '@panna/tool-sdk';
import { openDoc } from './io.ts';
import { pdfjs, renderPage } from './pdfjs.ts';

/** A box on a page, in fractions of the page as displayed, origin top-left. */
export interface Mark {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Change {
  kind: 'added' | 'removed' | 'changed';
  old: string;
  new: string;
  pageA: number;
  pageB: number;
}
export interface Comparison {
  pages: [number, number];
  removed: Mark[];
  added: Mark[];
  changes: Change[];
  tooDifferent: boolean;
}
interface Word extends Mark {
  t: string;
}

async function words(id: string) {
  const doc = await openDoc(id);
  const out: Word[] = [];
  for (let i = 0; i < doc.numPages; i++) {
    const page = await doc.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    for (const it of (await page.getTextContent()).items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = pdfjs.Util.transform(vp.transform, it.transform) as number[];
      const size = Math.hypot(c, d) || 1;
      const run = Math.hypot(a, b) || 1;
      const [ux, uy] = [a / run, b / run]; // along the baseline, in screen space
      const per = it.width / it.str.length;
      for (const m of it.str.matchAll(/\S+/g)) {
        const s = (m.index ?? 0) * per;
        const len = m[0].length * per;
        // ponytail: proportional glyph widths; boxes on proportional fonts drift a little within a line
        const xs = [0, len].flatMap((t) => [-0.25, 0.85].map((up) => e + ux * (s + t) + uy * size * up));
        const ys = [0, len].flatMap((t) => [-0.25, 0.85].map((up) => f + uy * (s + t) - ux * size * up));
        const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        out.push({ t: m[0], page: i, x: x0 / vp.width, y: y0 / vp.height, w: (x1 - x0) / vp.width, h: (y1 - y0) / vp.height });
      }
    }
    page.cleanup();
  }
  return { words: out, pages: doc.numPages };
}

export async function compare(idA: string, idB: string): Promise<Comparison> {
  const [A, B] = await Promise.all([words(idA), words(idB)]);
  const runs = diff(
    A.words.map((w) => w.t),
    B.words.map((w) => w.t),
  );
  const res: Comparison = { pages: [A.pages, B.pages], removed: [], added: [], changes: [], tooDifferent: !runs };
  const box = ({ t: _, ...m }: Word): Mark => m;
  for (let i = 0; runs && i < runs.length; i++) {
    const r = runs[i];
    if (!r || r.op === '=') continue;
    const next = runs[i + 1];
    const pair = next && next.op !== '=' && next.op !== r.op ? next : undefined; // a '-' beside a '+' is one change
    if (pair) i++;
    const del = r.op === '-' ? r : pair;
    const ins = r.op === '+' ? r : pair;
    const old = del ? A.words.slice(del.a, del.a + del.n) : [];
    const neu = ins ? B.words.slice(ins.b, ins.b + ins.n) : [];
    res.removed.push(...old.map(box));
    res.added.push(...neu.map(box));
    if (res.changes.length < 1000)
      res.changes.push({
        kind: old.length && neu.length ? 'changed' : old.length ? 'removed' : 'added',
        old: old.map((w) => w.t).join(' '),
        new: neu.map((w) => w.t).join(' '),
        pageA: (old[0] ?? A.words[r.a] ?? A.words[r.a - 1])?.page ?? 0,
        pageB: (neu[0] ?? B.words[r.b] ?? B.words[r.b - 1])?.page ?? 0,
      });
  }
  return res;
}

/** Pages `index` of both files drawn at the same width; differing pixels come back as a pink overlay. */
export async function pixelDiff(idA: string, idB: string, index: number, width: number) {
  const [ca, cb] = await Promise.all([renderPage(await openDoc(idA), index, { width }), renderPage(await openDoc(idB), index, { width })]);
  const w = Math.min(ca.width, cb.width);
  const h = Math.min(ca.height, cb.height);
  const pa = (ca.getContext('2d') as OffscreenCanvasRenderingContext2D).getImageData(0, 0, w, h).data;
  const pb = (cb.getContext('2d') as OffscreenCanvasRenderingContext2D).getImageData(0, 0, w, h).data;
  const out = new ImageData(w, h);
  const o = out.data;
  let changed = 0;
  for (let i = 0; i < pa.length; i += 4) {
    const delta =
      Math.abs((pa[i] ?? 0) - (pb[i] ?? 0)) + Math.abs((pa[i + 1] ?? 0) - (pb[i + 1] ?? 0)) + Math.abs((pa[i + 2] ?? 0) - (pb[i + 2] ?? 0));
    if (delta > 60) {
      o[i] = 255;
      o[i + 1] = 66;
      o[i + 2] = 111;
      o[i + 3] = 210;
      changed++;
    }
  }
  const c = new OffscreenCanvas(w, h);
  (c.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(out, 0, 0);
  return { png: await c.convertToBlob({ type: 'image/png' }), changed: changed / (w * h) };
}
