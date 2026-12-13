import { type FileRef, formatBytes } from '@panna/tool-sdk';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { type CSSProperties, useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { FileRow } from '../components/FileRow.tsx';
import { EmptyState, Icon, PlunkButton, ProgressBar, Tag } from '../components/ui.tsx';
import { TOOLS } from '../tools/registry.ts';
import { accepts } from '../tools/ToolPage.tsx';
import { downloadRef } from '../workspace/download.ts';
import { pickAndAdd } from '../workspace/intake.ts';
import { clearWorkspace, removeFiles, renameFile, requestPersist, useWorkspace } from '../workspace/store.ts';

export const Route = createFileRoute('/workspace')({ component: Workspace });

const PDF_TOOL = { accepts: ['application/pdf'] };

function Workspace() {
  const { files, usage, quota, persisted, loaded } = useWorkspace();
  const [confirm, setConfirm] = useState(false);
  const navigate = useNavigate();
  const bytes = files.reduce((n, f) => n + f.size, 0);
  const openIn = (f: FileRef, toolId: string) => navigate({ to: '/$toolId', params: { toolId }, search: { f: f.id } });

  return (
    <>
      <header className="pn-pagehead">
        <p className="np-eyebrow">on this device</p>
        <h1 className="np-title" tabIndex={-1}>
          workspace
        </h1>
        <p className="np-body">files stay here between visits until you remove them. nothing is uploaded.</p>
      </header>
      <section className="pn-section" aria-label="storage">
        <div className="pn-row" style={{ '--gap': '20px' } as CSSProperties}>
          <p className="np-body">
            <span className="mono">{files.length}</span> files · <span className="mono">{formatBytes(bytes)}</span>
          </p>
          <span className="pn-spacer" />
          <PlunkButton size="sm" color="cat" icon={<Icon name="plus" size={14} />} onClick={() => pickAndAdd()}>
            add files
          </PlunkButton>
          {files.length > 0 && (
            <PlunkButton size="sm" kind="flat" icon={<Icon name="trash" size={14} />} onClick={() => setConfirm(true)}>
              clear all
            </PlunkButton>
          )}
        </div>
        {quota > 0 && (
          <ProgressBar
            value={usage / quota}
            label="browser storage used by panna (incl. offline packs)"
            detail={`${formatBytes(usage)} of ${formatBytes(quota)}`}
          />
        )}
        <p className="np-body-sm">
          {persisted ? (
            <Tag kind="success">storage: persistent ✓</Tag>
          ) : (
            <>
              the browser may clear this storage when space runs low.{' '}
              <button type="button" className="np-link" onClick={requestPersist}>
                ask to keep it
              </button>
            </>
          )}
        </p>
      </section>
      {loaded && !files.length ? (
        <EmptyState title="empty, for now" body="drop files anywhere on this page, paste them, or use add files." />
      ) : (
        <div className="pn-files">
          {files.map((f) => (
            <FileRow
              key={f.id}
              file={f}
              actions={
                <>
                  <select
                    className="pn-select pn-select-sm"
                    value=""
                    aria-label={`open ${f.name} in a tool`}
                    onChange={(e) => e.target.value && openIn(f, e.target.value)}
                  >
                    <option value="">open in…</option>
                    {TOOLS.filter((t) => accepts(t.id === 'img-to-pdf' ? { accepts: ['image/*'] } : PDF_TOOL, f)).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="pn-iconbtn"
                    aria-label={`rename ${f.name}`}
                    onClick={() => {
                      const name = prompt('new name', f.name)?.trim();
                      if (name) renameFile(f.id, name);
                    }}
                  >
                    <Icon name="file" size={18} />
                  </button>
                  <button type="button" className="pn-iconbtn" aria-label={`download ${f.name}`} onClick={() => downloadRef(f)}>
                    <Icon name="download" size={18} />
                  </button>
                  <button type="button" className="pn-iconbtn" aria-label={`remove ${f.name}`} onClick={() => removeFiles([f.id])}>
                    <Icon name="trash" size={18} />
                  </button>
                </>
              }
            />
          ))}
        </div>
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="clear the workspace?"
        actions={
          <>
            <PlunkButton kind="flat" onClick={() => setConfirm(false)}>
              keep them
            </PlunkButton>
            <PlunkButton
              color="pink"
              onClick={async () => {
                await clearWorkspace();
                setConfirm(false);
              }}
            >
              remove {files.length} files
            </PlunkButton>
          </>
        }
      >
        <p className="np-body">every file and output is deleted from this device. offline packs stay.</p>
      </Dialog>
    </>
  );
}
