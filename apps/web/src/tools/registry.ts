// Tool metadata for the home grid and palette. Each tool's code loads only when opened.
import type { Tool, ToolCategory, ToolMeta } from '@panna/tool-sdk';

export interface ToolEntry extends ToolMeta {
  // biome-ignore lint/suspicious/noExplicitAny: each tool has its own options type
  load: () => Promise<{ default: Tool<any> }>;
}

export const CATEGORIES: ToolCategory[] = ['organize', 'optimize', 'convert', 'edit', 'security', 'smart'];
export const CATEGORY_LABEL: Record<ToolCategory, string> = {
  organize: 'organize',
  optimize: 'optimize',
  convert: 'convert',
  edit: 'edit',
  security: 'security',
  smart: 'smart',
};

const t = (
  id: string,
  name: string,
  category: ToolCategory,
  blurb: string,
  load: ToolEntry['load'],
  keywords: string[] = [],
): ToolEntry => ({ id, name, category, blurb, load, keywords });

export const TOOLS: ToolEntry[] = [
  t('merge', 'merge', 'organize', 'combine pdfs in the order you want', () => import('./merge.tsx'), ['combine', 'join']),
  t('split', 'split', 'organize', 'cut a pdf into parts', () => import('./split.tsx'), ['extract', 'separate']),
  t('organize', 'organize', 'organize', 'reorder, rotate, delete and insert pages', () => import('./organize.tsx'), [
    'reorder',
    'delete pages',
    'insert',
  ]),
  t('rotate', 'rotate', 'organize', 'turn pages the right way up', () => import('./rotate.tsx')),
  t('crop', 'crop', 'organize', 'trim margins off pages', () => import('./crop.tsx'), ['trim', 'margins']),
  t('img-to-pdf', 'images to pdf', 'convert', 'jpg, png, webp, heic → one pdf', () => import('./img-to-pdf.tsx'), ['jpg', 'png', 'photo']),
  t('pdf-to-img', 'pdf to images', 'convert', 'every page as png or jpg', () => import('./pdf-to-img.tsx'), ['png', 'jpg', 'export']),
  t('extract-images', 'extract images', 'convert', 'pull out embedded pictures, untouched', () => import('./extract-images.tsx')),
  t('watermark', 'watermark', 'edit', 'stamp text or a logo on pages', () => import('./watermark.tsx'), ['stamp', 'confidential']),
  t('page-numbers', 'page numbers', 'edit', '“page 3 of 12”, wherever you like', () => import('./page-numbers.tsx'), ['number', 'footer']),
  t('sign', 'sign', 'edit', 'draw, type or upload your signature', () => import('./sign.tsx'), ['signature', 'esign']),
  t('forms', 'fill forms', 'edit', 'fill, flatten, import and export fields', () => import('./forms.tsx'), ['acroform', 'fill']),
  t('metadata', 'metadata', 'edit', 'see and edit title, author, keywords', () => import('./metadata.tsx'), ['properties', 'author']),
  t('scrub', 'scrub metadata', 'security', 'remove hidden info, xmp and scripts', () => import('./scrub.tsx'), ['privacy', 'clean']),
];

export const toolById = (id: string) => TOOLS.find((x) => x.id === id);
