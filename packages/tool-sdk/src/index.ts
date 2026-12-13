import type { FC } from 'react';

export * from './diff.ts';
export * from './engine-files.ts';
export * from './geometry.ts';
export * from './pages.ts';
export * from './scan.ts';

export type ToolCategory = 'organize' | 'optimize' | 'convert' | 'edit' | 'security' | 'smart';
export type EngineId = 'core' | 'qpdf' | 'ocr' | 'scan' | 'office' | 'agpl';

/** A file in the workspace. Bytes live in OPFS under `files/<id>`; this is only metadata. */
export interface FileRef {
  id: string;
  name: string;
  size: number;
  type: string;
  pageCount?: number;
  createdAt: number;
  /** id of the file this one was produced from, when a tool made it */
  parent?: string;
  /** set when the PDF needs a password to open */
  encrypted?: boolean;
  /** set when the PDF couldn't be parsed (offer repair) */
  damaged?: boolean;
}

/** Engine APIs are declared by the app (declaration merging) so tools get typed proxies. */
// biome-ignore lint/suspicious/noEmptyInterface: augmented by the app
export interface EngineApis {}

export interface EngineRegistry {
  get<K extends EngineId & keyof EngineApis>(id: K): Promise<EngineApis[K]>;
}

export interface RunContext {
  engines: EngineRegistry;
  progress(p: number, label?: string): void;
  signal: AbortSignal;
}

export interface OptionsProps<Opts> {
  value: Opts;
  onChange(v: Opts): void;
  files: FileRef[];
  /** reorder/replace the input files (merge order, image order …) */
  setFiles?(files: FileRef[]): void;
}

export interface ToolMeta {
  id: string;
  name: string;
  category: ToolCategory;
  /** one short lowercase line for the tool card */
  blurb: string;
  keywords?: string[];
}

export interface Tool<Opts = unknown> extends ToolMeta {
  engines: EngineId[];
  accepts: string[];
  multiInput: boolean;
  /** the tool makes its own input (camera): no file picker, the canvas shows straight away */
  noFiles?: boolean;
  defaultOptions: Opts;
  OptionsPanel: FC<OptionsProps<Opts>>;
  /** optional custom left pane (page canvas, crop box, signature placement …) */
  Canvas?: FC<OptionsProps<Opts>>;
  /** return a short reason when the tool can't run yet (disables PROCESS) */
  validate?(input: FileRef[], opts: Opts): string | null;
  /** single-in/single-out tools can be chained in workflows */
  chainable?: boolean;
  run(input: FileRef[], opts: Opts, ctx: RunContext): Promise<FileRef[]>;
}

/** What engine workers return for a file they wrote to OPFS. */
export interface WrittenFile {
  id: string;
  size: number;
  pageCount?: number;
}

export function makeRef(out: WrittenFile, name: string, type = 'application/pdf', parent?: string): FileRef {
  return { ...out, name, type, createdAt: Date.now(), ...(parent ? { parent } : {}) };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** `{name}_{tool}_{date}` style templates; unknown keys are left untouched. */
export function applyTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export const baseName = (name: string) => name.replace(/\.[^./\\]+$/, '');

/** Strip characters that are illegal in file names on Windows/macOS/Android. */
export const safeFileName = (name: string) =>
  name
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what gets stripped
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .trim()
    .slice(0, 200) || 'file';

export const isPdf = (f: Pick<FileRef, 'type' | 'name'>) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export * from './search.ts';
