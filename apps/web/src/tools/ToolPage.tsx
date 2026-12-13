// One page for every tool: pick files (left), set options (right / bottom on mobile),
// PROCESS, then the result screen with download + "continue with another tool".
import { type FileRef, formatBytes, isPdf, opfsDir, type Tool } from '@panna/tool-sdk';
import { Link } from '@tanstack/react-router';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dropzone } from '../components/Dropzone.tsx';
import { FileRow } from '../components/FileRow.tsx';
import { toast } from '../components/Toast.tsx';
import { Checkbox, EmptyState, Icon, PlunkButton, PlunkLink, ProgressBar, TextButton } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { kv } from '../workspace/db.ts';
import { downloadRef } from '../workspace/download.ts';
import { addFiles, addOutputs, useWorkspace } from '../workspace/store.ts';
import { CATEGORY_LABEL, rememberTool, TOOLS } from './registry.ts';
import { SaveWorkflow } from './save-workflow.tsx';

type Run =
  | { kind: 'idle' }
  | { kind: 'running'; p: number | null; label?: string }
  | { kind: 'done'; inputs: FileRef[]; outputs: FileRef[]; ms: number };

export const accepts = (tool: Pick<Tool, 'accepts'>, f: FileRef) =>
  tool.accepts.some(
    (a) => a === '*/*' || a === f.type || (a.endsWith('/*') && f.type.startsWith(a.slice(0, -1))) || (a === 'application/pdf' && isPdf(f)),
  );

const NEEDS_READABLE = new Set(['unlock', 'repair', 'inspector']);

function defaultCheck(tool: Tool<unknown>, files: FileRef[]): string | null {
  if (tool.noFiles) return null;
  if (!files.length) return tool.multiInput ? 'add some files first' : 'pick a file first';
  if (!tool.multiInput && files.length > 1) return 'this tool takes one file at a time';
  if (!NEEDS_READABLE.has(tool.id)) {
    if (files.some((f) => f.encrypted)) return 'a file is password protected — unlock it first';
    if (files.some((f) => f.damaged)) return 'a file looks damaged — repair it first';
  }
  return null;
}

export function ToolPage({ tool, initial }: { tool: Tool<unknown>; initial: string[] }) {
  const all = useWorkspace((s) => s.files);
  const loaded = useWorkspace((s) => s.loaded);
  const [ids, setIds] = useState<string[]>(initial);
  const [opts, setOpts] = useState<unknown>(tool.defaultOptions);
  const [run, setRun] = useState<Run>({ kind: 'idle' });
  const ctl = useRef<AbortController | null>(null);

  const files = useMemo(() => ids.map((id) => all.find((f) => f.id === id)).filter((f): f is FileRef => !!f), [ids, all]);
  const usable = useMemo(() => all.filter((f) => accepts(tool, f)), [all, tool]);
  const error = defaultCheck(tool, files) ?? tool.validate?.(files, opts as never) ?? null;

  // warm the core worker while the user is still choosing files (pure JS; no WASM pack fetched)
  useEffect(() => {
    engines.get('core');
  }, []);

  // remembered options (Settings → defaults); keys added later fall back to defaults
  useEffect(() => {
    kv.get<Record<string, unknown>>(`opts:${tool.id}`).then((saved) => {
      if (saved && typeof tool.defaultOptions === 'object')
        setOpts({ ...(tool.defaultOptions as object), ...saved, ...volatile(tool.defaultOptions) });
    });
  }, [tool]);

  useEffect(() => rememberTool(tool.id), [tool.id]);

  // files dropped anywhere while this page is open get selected
  useEffect(() => {
    const onAdded = (e: Event) => {
      const added = (e as CustomEvent<FileRef[]>).detail.filter((f) => accepts(tool, f)).map((f) => f.id);
      if (added.length) setIds((cur) => (tool.multiInput ? [...cur, ...added] : added.slice(0, 1)));
    };
    window.addEventListener('panna:added', onAdded);
    return () => window.removeEventListener('panna:added', onAdded);
  }, [tool]);

  const go = useCallback(async () => {
    if (error || run.kind === 'running') return;
    const c = new AbortController();
    ctl.current = c;
    setRun({ kind: 'running', p: null });
    const t0 = performance.now();
    try {
      const outputs = await tool.run(files, opts as never, {
        engines: engines.bound(c.signal),
        signal: c.signal,
        progress: (p, label) => setRun({ kind: 'running', p: Math.max(0, Math.min(1, p)), ...(label ? { label } : {}) }),
      });
      await addOutputs(outputs);
      // remembered without volatile keys: selections and passwords never reach IndexedDB
      if (opts && typeof opts === 'object') kv.set(`opts:${tool.id}`, { ...opts, ...volatile(tool.defaultOptions) });
      setRun({ kind: 'done', inputs: files, outputs, ms: performance.now() - t0 });
    } catch (e) {
      setRun({ kind: 'idle' });
      if ((e as Error).name === 'AbortError') toast.show({ kind: 'info', title: 'cancelled' });
      else toast.error(`${tool.name} failed`, (e as Error).message ?? String(e));
    } finally {
      ctl.current = null;
    }
  }, [error, run.kind, tool, files, opts]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        go();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  // a new selection starts from fresh per-file state (form values, page picks …)
  const pick = (sel: string[]) => {
    setIds(sel);
    setOpts((o: unknown) => (o && typeof o === 'object' ? { ...o, ...volatile(tool.defaultOptions) } : o));
  };

  const props = {
    value: opts as never,
    onChange: setOpts as (v: never) => void,
    files,
    setFiles: (f: FileRef[]) => setIds(f.map((x) => x.id)),
  };

  return (
    <div data-cat={tool.category}>
      <header className="pn-pagehead">
        <Link to="/" className="pn-back" aria-label="back to all tools">
          <Icon name="back" />
        </Link>
        <p className="np-eyebrow" style={{ marginTop: 10 }}>
          {CATEGORY_LABEL[tool.category]}
        </p>
        <h1 className="np-title" style={{ maxWidth: '75%' }} tabIndex={-1}>
          {tool.name}
        </h1>
        <p className="np-body">{tool.blurb}</p>
      </header>

      {run.kind === 'done' ? (
        <Result tool={tool} run={run} options={opts} again={() => setRun({ kind: 'idle' })} />
      ) : (
        <div className="pn-tool">
          <section aria-label="files" style={{ minWidth: 0 }}>
            {!files.length && !tool.noFiles ? (
              <Picker tool={tool} usable={usable} loaded={loaded} onPick={pick} />
            ) : (
              <>
                {!tool.noFiles && (
                  <div className="pn-toolbar">
                    <TextButton onClick={() => pick([])}>{tool.multiInput ? 'change files' : 'change file'}</TextButton>
                  </div>
                )}
                {tool.Canvas ? <tool.Canvas {...props} /> : <Selected files={files} multi={tool.multiInput} setIds={setIds} />}
              </>
            )}
          </section>
          <aside className="pn-panel" aria-label="options">
            <div className="pn-panel-scroll">
              <p className="np-eyebrow">options</p>
              <tool.OptionsPanel {...props} />
            </div>
            <div className="pn-cta">
              {run.kind === 'running' ? (
                <div className="pn-stack" style={{ '--gap': '15px' } as CSSProperties}>
                  <ProgressBar value={run.p} label={run.label ?? 'working…'} />
                  <PlunkButton kind="flat" block onClick={() => ctl.current?.abort()}>
                    cancel
                  </PlunkButton>
                </div>
              ) : (
                <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
                  <PlunkButton size="lg" color="cat" block depth={6} shimmer={!error} disabled={!!error} onClick={go} arrow>
                    process
                  </PlunkButton>
                  <p className="pn-hint" aria-live="polite">
                    {error ?? (
                      <span className="pn-kbd-only">
                        <kbd className="pn-kbd">ctrl</kbd> + <kbd className="pn-kbd">enter</kbd> works too
                      </span>
                    )}
                  </p>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

/** Options that must not be remembered between runs (e.g. page selections). */
function volatile(d: unknown) {
  if (!d || typeof d !== 'object') return {};
  const keep: Record<string, unknown> = {};
  for (const k of [
    ...'pages selected items values ranges imageId past future seen active page preview'.split(' '),
    'password',
    'confirm',
    'owner',
  ])
    if (k in (d as object)) keep[k] = (d as Record<string, unknown>)[k];
  return keep;
}

function Picker({
  tool,
  usable,
  loaded,
  onPick,
}: {
  tool: Tool<unknown>;
  usable: FileRef[];
  loaded: boolean;
  onPick(ids: string[]): void;
}) {
  const [sel, setSel] = useState<string[]>([]);
  const acceptAttr = tool.accepts.join(',');
  const intake = async (list: File[]) => {
    const added = (await addFiles(list)).filter((f) => accepts(tool, f)).map((f) => f.id);
    if (added.length) onPick(tool.multiInput ? [...sel, ...added] : added.slice(0, 1));
  };
  return (
    <div className="pn-stack">
      <Dropzone
        onFiles={intake}
        accept={acceptAttr}
        title={tool.accepts.includes('application/pdf') ? (tool.multiInput ? 'drop pdfs here' : 'drop a pdf here') : 'drop files here'}
      />
      {loaded && usable.length > 0 && (
        <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
          <div className="pn-row">
            <p className="np-eyebrow">or use one from your workspace</p>
            <span className="pn-spacer" />
            {tool.multiInput && sel.length > 0 && (
              <PlunkButton size="sm" color="cat" onClick={() => onPick(sel)}>
                use {sel.length} file{sel.length > 1 ? 's' : ''}
              </PlunkButton>
            )}
          </div>
          <div className="pn-files">
            {usable.map((f) => (
              <FileRow
                key={f.id}
                file={f}
                control={
                  tool.multiInput ? (
                    <Checkbox
                      label=""
                      aria-label={`select ${f.name}`}
                      checked={sel.includes(f.id)}
                      onChange={(on) => setSel((s) => (on ? [...s, f.id] : s.filter((x) => x !== f.id)))}
                    />
                  ) : undefined
                }
                actions={
                  !tool.multiInput && (
                    <PlunkButton size="sm" kind="flat" onClick={() => onPick([f.id])}>
                      use
                    </PlunkButton>
                  )
                }
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Selected({ files, multi, setIds }: { files: FileRef[]; multi: boolean; setIds(f: (ids: string[]) => string[]): void }) {
  return (
    <div className="pn-files">
      {files.map((f) => (
        <FileRow
          key={f.id}
          file={f}
          actions={
            multi && (
              <button
                type="button"
                className="pn-iconbtn"
                aria-label={`remove ${f.name}`}
                onClick={() => setIds((ids) => ids.filter((x) => x !== f.id))}
              >
                <Icon name="close" size={16} />
              </button>
            )
          }
        />
      ))}
    </div>
  );
}

function Result({
  tool,
  run,
  options,
  again,
}: {
  tool: Tool<unknown>;
  run: Extract<Run, { kind: 'done' }>;
  options: unknown;
  again(): void;
}) {
  const inBytes = run.inputs.reduce((n, f) => n + f.size, 0);
  const outBytes = run.outputs.reduce((n, f) => n + f.size, 0);
  const one = run.outputs.length === 1 ? run.outputs[0] : undefined;
  const pdfOut = run.outputs.every((f) => isPdf(f));
  const ids = run.outputs.map((f) => f.id).join(',');
  const imgOut = run.outputs.every((f) => f.type.startsWith('image/'));
  // word, excel and text results have nowhere to go next in panna
  const next = TOOLS.filter((t) => t.id !== tool.id && (pdfOut ? t.id !== 'img-to-pdf' : imgOut && t.id === 'img-to-pdf'));
  const [saving, setSaving] = useState(false);

  const downloadAll = async () => {
    if (one) return downloadRef(one);
    const core = await engines.get('core');
    const zip = await core.zipFiles(run.outputs.map((f) => ({ id: f.id, name: f.name })));
    const ref = { ...zip, name: `${tool.id}-${new Date().toISOString().slice(0, 10)}.zip`, type: 'application/zip', createdAt: Date.now() };
    await downloadRef(ref);
    await (await opfsDir('files')).removeEntry(zip.id).catch(() => {});
  };

  return (
    <div className="pn-result">
      <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
        <p className="np-eyebrow">done in {(run.ms / 1000).toFixed(1)}s</p>
        <h2 className="pn-bigstat">
          done.{' '}
          {run.outputs.length > 1 ? (
            <span className="mono">{run.outputs.length} files</span>
          ) : (
            <span className="mono">
              {formatBytes(inBytes)} → {formatBytes(outBytes)}
            </span>
          )}
        </h2>
        {one && run.inputs.length === 1 && outBytes < inBytes * 0.95 && (
          <p className="np-body">{Math.round((1 - outBytes / inBytes) * 100)}% smaller.</p>
        )}
      </div>
      <div className="pn-row" style={{ '--gap': '20px' } as CSSProperties}>
        <PlunkButton size="lg" color="cat" depth={6} icon={<Icon name="download" />} onClick={downloadAll}>
          {one ? 'download' : 'download all (zip)'}
        </PlunkButton>
        <PlunkButton kind="flat" onClick={again}>
          start over
        </PlunkButton>
        {(tool.chainable || tool.id === 'merge' || tool.id === 'split') && (
          <PlunkButton kind="flat" onClick={() => setSaving(true)} icon={<Icon name="flow" size={16} />}>
            save as workflow
          </PlunkButton>
        )}
      </div>
      <div className="pn-files">
        {run.outputs.map((f) => (
          <FileRow
            key={f.id}
            file={f}
            actions={
              <button type="button" className="pn-iconbtn" aria-label={`download ${f.name}`} onClick={() => downloadRef(f)}>
                <Icon name="download" />
              </button>
            }
          />
        ))}
      </div>
      <section className="pn-section" aria-label="continue with another tool" hidden={!next.length}>
        <p className="np-eyebrow">continue with another tool</p>
        <div className="pn-row">
          {next.map((t) => (
            <PlunkLink key={t.id} kind="flat" size="sm" to="/$toolId" params={{ toolId: t.id }} search={{ f: ids }}>
              {t.name}
            </PlunkLink>
          ))}
        </div>
      </section>
      {saving && <SaveWorkflow toolId={tool.id} options={options} onClose={() => setSaving(false)} />}
      {!run.outputs.length && <EmptyState title="nothing came out" />}
    </div>
  );
}
