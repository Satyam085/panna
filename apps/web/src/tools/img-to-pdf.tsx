import { type FileRef, makeRef } from '@panna/tool-sdk';
import { FileRow } from '../components/FileRow.tsx';
import { moved, SortableList } from '../components/SortableList.tsx';
import { SegmentedControl } from '../components/ui.tsx';
import { defineTool, IMAGES } from './kit.tsx';

interface Opts {
  pageSize: 'a4' | 'letter' | 'fit';
  margin: 0 | 20 | 40;
  orientation: 'auto' | 'portrait' | 'landscape';
}

export default defineTool<Opts>('img-to-pdf', {
  engines: ['core'],
  accepts: [...IMAGES, '.heic', '.heif'],
  multiInput: true,
  defaultOptions: { pageSize: 'a4', margin: 20, orientation: 'auto' },
  Canvas({ files, setFiles }) {
    return (
      <SortableList<FileRef>
        items={files}
        keyOf={(f) => f.id}
        nameOf={(f) => f.name}
        onMove={(a, b) => setFiles?.(moved(files, a, b))}
        render={(f) => <FileRow file={f} />}
      />
    );
  },
  OptionsPanel({ value, onChange }) {
    return (
      <>
        <SegmentedControl
          label="page size"
          value={value.pageSize}
          onChange={(pageSize) => onChange({ ...value, pageSize })}
          options={[
            ['a4', 'a4'],
            ['letter', 'letter'],
            ['fit', 'fit image'],
          ]}
        />
        {value.pageSize !== 'fit' && (
          <SegmentedControl
            label="orientation"
            value={value.orientation}
            onChange={(orientation) => onChange({ ...value, orientation })}
            options={[
              ['auto', 'auto'],
              ['portrait', 'portrait'],
              ['landscape', 'landscape'],
            ]}
          />
        )}
        <SegmentedControl
          label="margin"
          value={value.margin}
          onChange={(margin) => onChange({ ...value, margin })}
          options={[
            [0, 'none'],
            [20, 'small'],
            [40, 'big'],
          ]}
        />
      </>
    );
  },
  async run(files, o, ctx) {
    const core = await ctx.engines.get('core');
    const out = await core.imagesToPdf(
      files.map((f) => f.id),
      { pageSize: o.pageSize, margin: o.margin, orientation: o.orientation },
      ctx.progress,
    );
    const name = files.length === 1 ? `${files[0]?.name.replace(/\.[^.]+$/, '')}.pdf` : `images-${files.length}.pdf`;
    return [makeRef(out, name)];
  },
});
