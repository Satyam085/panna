import { type FileRef, makeRef, parseRanges } from '@panna/tool-sdk';
import { FileRow } from '../components/FileRow.tsx';
import { moved, SortableList } from '../components/SortableList.tsx';
import { Input, Toggle } from '../components/ui.tsx';
import { defineTool, PDF } from './kit.tsx';

interface Opts {
  bookmarks: boolean;
  /** per-file page ranges, keyed by file id */
  ranges: Record<string, string>;
}

export default defineTool<Opts>('merge', {
  engines: ['core'],
  accepts: PDF,
  multiInput: true,
  defaultOptions: { bookmarks: true, ranges: {} },
  validate(files, o) {
    if (files.length < 2) return 'add at least two pdfs';
    for (const f of files) {
      const r = o.ranges[f.id]?.trim();
      if (r)
        try {
          parseRanges(r, f.pageCount ?? 1);
        } catch (e) {
          return `${f.name}: ${(e as Error).message}`;
        }
    }
    return null;
  },
  Canvas({ files, setFiles, value, onChange }) {
    return (
      <SortableList<FileRef>
        items={files}
        keyOf={(f) => f.id}
        nameOf={(f) => f.name}
        onMove={(a, b) => setFiles?.(moved(files, a, b))}
        render={(f) => (
          <FileRow
            file={f}
            actions={
              <div className="pn-file-pages">
                <Input
                  label="pages (blank = all)"
                  placeholder={`1-${f.pageCount ?? ''}`}
                  value={value.ranges[f.id] ?? ''}
                  onChange={(e) => onChange({ ...value, ranges: { ...value.ranges, [f.id]: e.target.value } })}
                />
              </div>
            }
          />
        )}
      />
    );
  },
  OptionsPanel({ value, onChange, files }) {
    const pages = files.reduce((n, f) => n + (f.pageCount ?? 0), 0);
    return (
      <>
        <p className="np-body">
          drag the handles to set the order. <span className="mono">{files.length}</span> files, <span className="mono">{pages}</span>{' '}
          pages.
        </p>
        <Toggle label="add a bookmark per file" checked={value.bookmarks} onChange={(bookmarks) => onChange({ ...value, bookmarks })} />
      </>
    );
  },
  async run(files, o, ctx) {
    const core = await ctx.engines.get('core');
    const out = await core.merge(
      files.map((f) => ({ id: f.id, ranges: o.ranges[f.id] ?? '', title: f.name.replace(/\.pdf$/i, '') })),
      { bookmarks: o.bookmarks },
      ctx.progress,
    );
    return [makeRef(out, `merged-${files.length}-files.pdf`)];
  },
});
