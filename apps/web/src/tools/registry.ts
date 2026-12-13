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
  t('pdf-to-word', 'pdf to word', 'convert', 'beta · editable .docx, best for simple documents', () => import('./pdf-to-word.tsx'), [
    'docx',
    'doc',
    'editable',
  ]),
  t('pdf-to-excel', 'pdf to excel', 'convert', 'beta · tables to .xlsx, best for simple documents', () => import('./pdf-to-excel.tsx'), [
    'xlsx',
    'spreadsheet',
    'table',
  ]),
  t('extract-images', 'extract images', 'convert', 'pull out embedded pictures, untouched', () => import('./extract-images.tsx')),
  t('watermark', 'watermark', 'edit', 'stamp text or a logo on pages', () => import('./watermark.tsx'), ['stamp', 'confidential']),
  t('page-numbers', 'page numbers', 'edit', '“page 3 of 12”, wherever you like', () => import('./page-numbers.tsx'), ['number', 'footer']),
  t('sign', 'sign', 'edit', 'draw, type or upload your signature', () => import('./sign.tsx'), ['signature', 'esign']),
  t('forms', 'fill forms', 'edit', 'fill, flatten, import and export fields', () => import('./forms.tsx'), ['acroform', 'fill']),
  t('metadata', 'metadata', 'edit', 'see and edit title, author, keywords', () => import('./metadata.tsx'), ['properties', 'author']),
  t('scrub', 'scrub metadata', 'security', 'remove hidden info, xmp and scripts', () => import('./scrub.tsx'), ['privacy', 'clean']),
  t('remove-blank', 'remove blank pages', 'organize', 'find empty pages and drop them', () => import('./remove-blank.tsx'), [
    'blank',
    'empty',
    'scan',
  ]),
  t('nup', 'n-up & booklet', 'organize', 'several pages per sheet, or a folded booklet', () => import('./nup.tsx'), [
    'booklet',
    '2-up',
    'print',
    'imposition',
  ]),
  t('compress', 'compress', 'optimize', 'smaller file, same pages', () => import('./compress.tsx'), ['shrink', 'reduce', 'size']),
  t('repair', 'repair', 'optimize', 'rescue a pdf that won’t open right', () => import('./repair.tsx'), ['fix', 'broken', 'corrupt']),
  t('edit', 'edit', 'edit', 'add text, boxes, lines, highlights, images, whiteout', () => import('./edit.tsx'), [
    'annotate',
    'draw',
    'text box',
    'whiteout',
    'highlight',
    'write on pdf',
  ]),
  t('bookmarks', 'bookmarks', 'edit', 'add, rename and nest the outline', () => import('./bookmarks.tsx'), ['outline', 'contents', 'toc']),
  t('bates', 'bates numbering', 'edit', 'legal page ids, across files', () => import('./bates.tsx'), ['legal', 'numbering', 'exhibit']),
  t('protect', 'protect', 'security', 'lock it with a password (aes-256)', () => import('./protect.tsx'), ['password', 'encrypt', 'lock']),
  t('unlock', 'unlock', 'security', 'remove a password you know', () => import('./unlock.tsx'), ['decrypt', 'password', 'restrictions']),
  t('redact', 'redact', 'security', 'remove text and images for real, then black out', () => import('./redact.tsx'), [
    'blackout',
    'censor',
    'hide',
  ]),
  t('inspector', 'inspector', 'security', 'fonts, images, scripts and metadata at a glance', () => import('./inspector.tsx'), [
    'info',
    'properties',
    'fonts',
  ]),
  t('scan', 'scan', 'smart', 'camera to clean, straight pdf pages', () => import('./scan.tsx'), [
    'camera',
    'photo',
    'document scanner',
    'receipt',
  ]),
  t('compare', 'compare', 'smart', 'see what changed between two versions', () => import('./compare.tsx'), [
    'diff',
    'difference',
    'versions',
    'changes',
  ]),
  t('ocr', 'ocr', 'smart', 'make scans searchable: english, gujarati, hindi', () => import('./ocr.tsx'), [
    'text recognition',
    'searchable',
    'scan to text',
    'gujarati',
    'hindi',
  ]),
];

export const toolById = (id: string) => TOOLS.find((x) => x.id === id);

const RECENT = 'panna:recent-tools';
/** Tool ids, most recently opened first (for the palette). */
export const recentTools = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[];
  } catch {
    return [];
  }
};
export const rememberTool = (id: string) =>
  localStorage.setItem(RECENT, JSON.stringify([id, ...recentTools().filter((x) => x !== id)].slice(0, 5)));
