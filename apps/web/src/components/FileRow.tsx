import { type FileRef, formatBytes, isPdf } from '@panna/tool-sdk';
import type { ReactNode } from 'react';
import { useThumb } from '../workspace/thumbs.ts';

export function FileThumb({ file, width = 88 }: { file: FileRef; width?: number }) {
  const image = file.type.startsWith('image/');
  const usable = image || (isPdf(file) && !file.encrypted && !file.damaged);
  const [ref, url] = useThumb<HTMLDivElement>(usable ? file.id : undefined, 0, width, image);
  return (
    <div ref={ref} className="pn-file-thumb" aria-hidden="true">
      {url && <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />}
    </div>
  );
}

export const fileMeta = (f: FileRef) =>
  [f.pageCount ? `${f.pageCount} page${f.pageCount > 1 ? 's' : ''}` : null, formatBytes(f.size)].filter(Boolean).join(' · ');

/** One workspace file: [control] thumb name/meta [actions]. */
export function FileRow({ file, control, actions }: { file: FileRef; control?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="pn-file">
      <div>{control}</div>
      <FileThumb file={file} />
      <div style={{ minWidth: 0 }}>
        <p className="pn-file-name" title={file.name}>
          {file.name}
        </p>
        <p className="pn-file-meta">{fileMeta(file)}</p>
        {file.encrypted && <p className="pn-file-warn">password protected</p>}
        {file.damaged && <p className="pn-file-warn">damaged — try repair</p>}
      </div>
      <div className="pn-row">{actions}</div>
    </div>
  );
}
