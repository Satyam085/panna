// Every operation the core worker exposes. Each reads inputs from OPFS by id and writes
// its outputs to OPFS, returning only metadata.
import { extractImages, imagesToPdf, pdfToImages, zipFiles } from './convert.ts';
import { bates, fillForm, getFields, getMeta, pageNumbers, setMeta, stamp, watermark } from './edit.ts';
import { assemble, crop, merge, rotate, split } from './organize.ts';
import { load, readOutline } from './util.ts';

export const ops = {
  merge,
  split,
  assemble,
  rotate,
  crop,
  imagesToPdf,
  pdfToImages,
  extractImages,
  zipFiles,
  watermark,
  pageNumbers,
  bates,
  stamp,
  getMeta,
  setMeta,
  getFields,
  fillForm,
  async outline(id: string) {
    return readOutline(await load(id));
  },
};

export type { ImgToPdfOptions } from './convert.ts';
export type { BatesOptions, FieldInfo, FontName, Meta, NumberOptions, StampItem, WatermarkOptions } from './edit.ts';
export type { CropBox, MergeInput, PageSpec, SplitMode } from './organize.ts';
export type { OutlineItem } from './util.ts';
