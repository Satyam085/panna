// Shared pdf-lib helpers for the ops.
import {
  PDFDocument as Doc,
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFPage,
  type PDFRef,
  PDFString,
  rgb,
} from 'pdf-lib';
import { bytesOf } from '../io.ts';

export type Progress = (p: number, label?: string) => void;

export async function load(id: string) {
  const bytes = await bytesOf(id);
  return loadBytes(bytes);
}

export async function loadBytes(bytes: Uint8Array) {
  const doc = await Doc.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  if (doc.isEncrypted) throw new Error('this pdf is password protected — unlock it first');
  return doc;
}

export const save = (doc: PDFDocument) => doc.save({ useObjectStreams: true, addDefaultPage: false });

export const norm = (deg: number) => (((Math.round(deg / 90) * 90) % 360) + 360) % 360;

/**
 * Maps "visual" coordinates (the page as a viewer shows it: /Rotate applied, origin at the
 * bottom-left, y up) to PDF user space, so stamps land where the user expects on rotated pages.
 */
export function placer(page: PDFPage) {
  const box = page.getCropBox();
  const r = norm(page.getRotation().angle);
  const sideways = r === 90 || r === 270;
  const vw = sideways ? box.height : box.width;
  const vh = sideways ? box.width : box.height;
  const map = (vx: number, vy: number) => {
    if (r === 90) return { x: box.x + (vh - vy), y: box.y + vx };
    if (r === 180) return { x: box.x + box.width - vx, y: box.y + box.height - vy };
    if (r === 270) return { x: box.x + vy, y: box.y + box.height - vx };
    return { x: box.x + vx, y: box.y + vy };
  };
  /** Anchor (bottom-left, user space) + angle for an item of visual size w×h centred at (cx, cy), turned by `deg` (ccw). */
  const centred = (cx: number, cy: number, w: number, h: number, deg = 0) => {
    const t = (deg * Math.PI) / 180;
    const ax = cx - (Math.cos(t) * w) / 2 + (Math.sin(t) * h) / 2;
    const ay = cy - (Math.sin(t) * w) / 2 - (Math.cos(t) * h) / 2;
    return { ...map(ax, ay), rotate: r + deg };
  };
  return { width: vw, height: vh, rotation: r, map, centred };
}

export function hexColor(hex: string) {
  const n = Number.parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export { gridPoint } from '@panna/tool-sdk';

// ---------- outlines (bookmarks) ----------
export interface OutlineItem {
  title: string;
  /** 0-based page index, -1 when the destination couldn't be resolved */
  page: number;
  children: OutlineItem[];
}

function nameTreeLookup(node: PDFDict | undefined, key: string, doc: PDFDocument, depth = 0): unknown {
  if (!node || depth > 32) return undefined;
  const names = node.lookup(PDFName.of('Names'));
  if (names instanceof PDFArray)
    for (let i = 0; i + 1 < names.size(); i += 2) {
      const k = names.lookup(i);
      const s = k instanceof PDFString || k instanceof PDFHexString ? k.decodeText() : String(k);
      if (s === key) return names.lookup(i + 1);
    }
  const kids = node.lookup(PDFName.of('Kids'));
  if (kids instanceof PDFArray)
    for (let i = 0; i < kids.size(); i++) {
      const hit = nameTreeLookup(kids.lookup(i) as PDFDict, key, doc, depth + 1);
      if (hit !== undefined) return hit;
    }
  return undefined;
}

function destPage(doc: PDFDocument, dest: unknown, pageIndex: Map<string, number>): number {
  let d = dest;
  if (d instanceof PDFName || d instanceof PDFString || d instanceof PDFHexString) {
    const key = d instanceof PDFName ? d.decodeText() : d.decodeText();
    const dests = doc.catalog.lookup(PDFName.of('Dests'));
    let hit: unknown = dests instanceof PDFDict ? dests.lookup(PDFName.of(key)) : undefined;
    if (hit === undefined) {
      const names = doc.catalog.lookup(PDFName.of('Names'));
      if (names instanceof PDFDict) hit = nameTreeLookup(names.lookup(PDFName.of('Dests')) as PDFDict, key, doc);
    }
    d = hit instanceof PDFDict ? hit.lookup(PDFName.of('D')) : hit;
  }
  if (d instanceof PDFArray && d.size() > 0) {
    const first = d.get(0);
    if (first instanceof PDFNumber) return first.asNumber();
    return pageIndex.get(String(first)) ?? -1;
  }
  return -1;
}

export function readOutline(doc: PDFDocument): OutlineItem[] {
  const pageIndex = new Map(doc.getPages().map((p, i) => [String(p.ref), i]));
  const root = doc.catalog.lookup(PDFName.of('Outlines'));
  if (!(root instanceof PDFDict)) return [];
  const seen = new Set<string>();
  const walk = (first: unknown, depth: number): OutlineItem[] => {
    const out: OutlineItem[] = [];
    let ref = first;
    while (ref && depth < 32) {
      const key = String(ref);
      if (seen.has(key)) break;
      seen.add(key);
      const node = doc.context.lookup(ref as PDFRef);
      if (!(node instanceof PDFDict)) break;
      const t = node.lookup(PDFName.of('Title'));
      const title = t instanceof PDFString || t instanceof PDFHexString ? t.decodeText() : 'untitled';
      let dest: unknown = node.lookup(PDFName.of('Dest'));
      const action = node.lookup(PDFName.of('A'));
      if (dest === undefined && action instanceof PDFDict) dest = action.lookup(PDFName.of('D'));
      out.push({ title, page: destPage(doc, dest, pageIndex), children: walk(node.get(PDFName.of('First')), depth + 1) });
      ref = node.get(PDFName.of('Next'));
    }
    return out;
  };
  return walk(root.get(PDFName.of('First')), 0);
}

/** Replace the document outline. Pages are 0-based indexes into the document. */
export function writeOutline(doc: PDFDocument, items: OutlineItem[]) {
  const ctx = doc.context;
  const pages = doc.getPages();
  if (!items.length) {
    doc.catalog.delete(PDFName.of('Outlines'));
    return;
  }
  const rootRef = ctx.nextRef();
  const build = (list: OutlineItem[], parent: PDFRef) => {
    const refs = list.map(() => ctx.nextRef());
    let count = 0;
    list.forEach((it, i) => {
      const page = pages[Math.max(0, Math.min(pages.length - 1, it.page))];
      const dict = ctx.obj({}) as PDFDict;
      dict.set(PDFName.of('Title'), PDFHexString.fromText(it.title));
      dict.set(PDFName.of('Parent'), parent);
      if (page) dict.set(PDFName.of('Dest'), ctx.obj([page.ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]));
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1] as PDFRef);
      if (i < list.length - 1) dict.set(PDFName.of('Next'), refs[i + 1] as PDFRef);
      count++;
      if (it.children.length) {
        const c = build(it.children, refs[i] as PDFRef);
        dict.set(PDFName.of('First'), c.first);
        dict.set(PDFName.of('Last'), c.last);
        dict.set(PDFName.of('Count'), PDFNumber.of(c.count));
        count += c.count;
      }
      ctx.assign(refs[i] as PDFRef, dict);
    });
    return { first: refs[0] as PDFRef, last: refs[refs.length - 1] as PDFRef, count };
  };
  const top = build(items, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: PDFNumber.of(top.count) }));
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
}
