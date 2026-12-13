// Every operation the core worker exposes. Each reads inputs from OPFS by id and writes
// its outputs to OPFS, returning only metadata.

import { output } from '../io.ts';
import { extractImages, imagesToPdf, pdfToImages, zipFiles } from './convert.ts';
import { addTextLayers, bates, fillForm, getFields, getMeta, pageNumbers, setMeta, stamp, watermark } from './edit.ts';
import { inkCoverage, inspect, writeText } from './inspect.ts';
import { booklet, nup } from './layout.ts';
import { assemble, crop, merge, replaceWithImages, rotate, split } from './organize.ts';
import { compress, protect, repair, unlock } from './secure.ts';
import { load, type OutlineItem, readOutline, save, writeOutline } from './util.ts';

export const ops = {
  merge,
  split,
  assemble,
  rotate,
  replaceWithImages,
  crop,
  imagesToPdf,
  pdfToImages,
  extractImages,
  zipFiles,
  watermark,
  pageNumbers,
  bates,
  stamp,
  addTextLayers,
  getMeta,
  setMeta,
  getFields,
  fillForm,
  async outline(id: string) {
    return readOutline(await load(id));
  },
  async setOutline(id: string, items: OutlineItem[]) {
    const doc = await load(id);
    writeOutline(doc, items);
    return output(await save(doc), doc.getPageCount());
  },
  protect,
  unlock,
  repair,
  compress,
  nup,
  booklet,
  inspect,
  inkCoverage,
  writeText,
};

export type { ImgToPdfOptions } from './convert.ts';
export type { BatesOptions, FieldInfo, FontName, Meta, NumberOptions, StampItem, TextLayer, WatermarkOptions } from './edit.ts';
export type { Inspection } from './inspect.ts';
export type { NupOptions, SheetSize } from './layout.ts';
export type { CropBox, MergeInput, PageSpec, SplitMode } from './organize.ts';
export type { CompressLevel, ProtectOptions } from './secure.ts';
export type { OutlineItem } from './util.ts';
