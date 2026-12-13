import { type FileRef, isPdf, opfsDir, type Tool } from '@panna/tool-sdk';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Dropzone } from '../components/Dropzone.tsx';
import { FileRow } from '../components/FileRow.tsx';
import { toast } from '../components/Toast.tsx';
import { Checkbox, Icon, Input, PlunkButton, ProgressBar, Tag } from '../components/ui.tsx';
import { engines, POOL_MAX } from '../engines/registry.ts';
import { toolById } from '../tools/registry.ts';
import { isPreset, PRESETS } from '../workflows/presets.ts';
import {
  askPassword,
  checkSteps,
  type Job,
  jobsFor,
  nameOutputs,
  pool,
  runJob,
  STEP_TOOLS,
  type Status,
  storable,
} from '../workflows/run.ts';
import { db, type Workflow } from '../workspace/db.ts';
import { downloadRef } from '../workspace/download.ts';
import { addFiles, addOutputs, useWorkspace } from '../workspace/store.ts';

export const Route = createFileRoute('/workflows_/$id')({ component: WorkflowPage });

const blank = (): Workflow => ({ id: 'new', name: 'my workflow', steps: [], naming: '{name}_{tool}', createdAt: Date.now() });
const toolName = (id: string) => toolById(id)?.name ?? id;

function WorkflowPage() {
  const { id } = Route.useParams();
  const [flow, setFlow] = useState<Workflow | null>(null);
  useEffect(() => {
    if (id === 'new') return setFlow(blank());
    const preset = PRESETS.find((p) => p.id === id);
    if (preset) return setFlow(structuredClone(preset));
    db.then((d) => d.get('workflows', id)).then((w) => setFlow(w ?? blank()));
  }, [id]);
  if (!flow) return null;
  return <Editor key={flow.id} initial={flow} />;
}

function Editor({ initial }: { initial: Workflow }) {
  const navigate = useNavigate();
  const [flow, setFlow] = useState(initial);
  const [tools, setTools] = useState<Record<string, Tool<unknown>>>({});
  const [open, setOpen] = useState<number | null>(null);
  const preset = isPreset(initial.id);
  const dirty = JSON.stringify(flow) !== JSON.stringify(initial);

  const ids = flow.steps.map((s) => s.toolId).join();
  useEffect(() => {
    for (const toolId of new Set(ids.split(',').filter(Boolean)))
      toolById(toolId)
        ?.load()
        .then((m) => setTools((t) => ({ ...t, [toolId]: m.default })));
  }, [ids]);
  const ready = flow.steps.every((s) => tools[s.toolId]);
  const problem = checkSteps(flow.steps, (t) => !!tools[t]?.chainable);

  const setSteps = (steps: Workflow['steps']) => setFlow((f) => ({ ...f, steps }));
  const move = (i: number, d: number) => {
    const s = [...flow.steps];
    const [x] = s.splice(i, 1);
    if (x) s.splice(i + d, 0, x);
    setSteps(s);
    setOpen(null);
  };
  const save = async () => {
    const saved = {
      ...flow,
      name: flow.name.trim() || 'my workflow',
      id: preset || flow.id === 'new' ? crypto.randomUUID() : flow.id,
      createdAt: Date.now(),
    };
    await (await db).put('workflows', saved);
    toast.ok(preset ? 'saved as your own copy' : 'workflow saved');
    navigate({ to: '/workflows/$id', params: { id: saved.id }, replace: true });
  };

  return (
    <>
      <header className="pn-pagehead">
        <Link to="/workflows" className="pn-back" aria-label="back to workflows">
          <Icon name="back" />
        </Link>
        <p className="np-eyebrow" style={{ marginTop: 10 }}>
          {preset ? 'built-in workflow' : 'workflow'}
        </p>
        <h1 className="np-title" tabIndex={-1}>
          {flow.name || 'untitled'}
        </h1>
      </header>
      <div className="pn-flow">
        <section className="pn-stack" aria-label="steps" style={{ '--gap': '20px' } as CSSProperties}>
          <Input label="name" value={flow.name} onChange={(e) => setFlow({ ...flow, name: e.target.value })} />
          <ol className="pn-steps">
            {flow.steps.map((s, i) => {
              const tool = tools[s.toolId];
              const Panel = tool?.OptionsPanel;
              return (
                <li key={`${i}-${s.toolId}`} className="pn-step">
                  <div className="pn-row">
                    <span className="pn-step-n mono">{i + 1}</span>
                    <span className="np-card-title">{toolName(s.toolId)}</span>
                    <span className="pn-spacer" />
                    <button
                      type="button"
                      className="pn-iconbtn"
                      data-dir="up"
                      aria-label={`move ${toolName(s.toolId)} up`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <Icon name="chevron" size={14} />
                    </button>
                    <button
                      type="button"
                      className="pn-iconbtn"
                      aria-label={`move ${toolName(s.toolId)} down`}
                      data-dir="down"
                      disabled={i === flow.steps.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <Icon name="chevron" size={14} />
                    </button>
                    <button
                      type="button"
                      className="pn-iconbtn"
                      aria-label={`options for ${toolName(s.toolId)}`}
                      aria-expanded={open === i}
                      onClick={() => setOpen(open === i ? null : i)}
                    >
                      <Icon name="settings" size={16} />
                    </button>
                    <button
                      type="button"
                      className="pn-iconbtn"
                      aria-label={`remove ${toolName(s.toolId)}`}
                      onClick={() => {
                        setSteps(flow.steps.filter((_, k) => k !== i));
                        setOpen(null);
                      }}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                  {open === i && tool && Panel && (
                    <div className="pn-step-opts pn-stack">
                      <Panel
                        value={{ ...(tool.defaultOptions as object), ...(s.options as object) }}
                        onChange={(v) => setSteps(flow.steps.map((x, k) => (k === i ? { ...x, options: storable(v) } : x)))}
                        files={[]}
                      />
                      {askPassword(s.toolId) && <p className="pn-hint">the password is asked for each run and never saved.</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <label className="pn-addstep">
            <span className="np-eyebrow">add a step</span>
            <select
              className="np-select"
              value=""
              onChange={(e) => {
                const toolId = e.target.value;
                if (!toolId) return;
                setSteps([...flow.steps, { toolId, options: {} }]);
                setOpen(flow.steps.length);
              }}
            >
              <option value="">pick a tool…</option>
              {STEP_TOOLS.map((t) => (
                <option key={t} value={t}>
                  {toolName(t)}
                </option>
              ))}
            </select>
          </label>
          <Input
            label="name the results"
            value={flow.naming}
            onChange={(e) => setFlow({ ...flow, naming: e.target.value })}
            hint={
              <>
                <span className="mono">{'{name}'}</span> original name, <span className="mono">{'{tool}'}</span> last step,{' '}
                <span className="mono">{'{date}'}</span>, <span className="mono">{'{workflow}'}</span>,{' '}
                <span className="mono">{'{n}'}</span> part number
              </>
            }
          />
          {ready && problem && flow.steps.length > 0 && (
            <p className="pn-problem" role="alert">
              {problem}
            </p>
          )}
          <div className="pn-row">
            <PlunkButton color="cat" onClick={save} disabled={!!problem || (!dirty && flow.id !== 'new' && !preset)}>
              {preset ? 'save a copy' : 'save workflow'}
            </PlunkButton>
          </div>
        </section>
        <Runner flow={flow} tools={tools} blocked={!ready ? 'loading steps…' : problem} />
      </div>
    </>
  );
}

function Runner({ flow, tools, blocked }: { flow: Workflow; tools: Record<string, Tool<unknown>>; blocked: string | null }) {
  const all = useWorkspace((s) => s.files);
  const unlocks = flow.steps[0]?.toolId === 'unlock';
  const pdfs = useMemo(() => all.filter((f) => isPdf(f) && (unlocks || !f.encrypted)), [all, unlocks]);
  const [sel, setSel] = useState<string[]>([]);
  const [secrets, setSecrets] = useState<Record<number, { password: string; confirm: string }>>({});
  const [jobs, setJobs] = useState<Job[]>([]);
  const [running, setRunning] = useState(false);
  const ctl = useRef<AbortController | null>(null);

  // files dropped anywhere on this page join the batch
  useEffect(() => {
    const onAdded = (e: Event) => setSel((s) => [...s, ...(e as CustomEvent<FileRef[]>).detail.filter(isPdf).map((f) => f.id)]);
    window.addEventListener('panna:added', onAdded);
    return () => window.removeEventListener('panna:added', onAdded);
  }, []);
  useEffect(() => () => ctl.current?.abort(), []);

  const locked = flow.steps.flatMap((s, i) => (askPassword(s.toolId) ? [i] : []));
  const secretProblem = locked
    .map((i) => {
      const s = secrets[i];
      if (!s?.password) return `type the password for step ${i + 1} (${toolName(flow.steps[i]?.toolId ?? '')})`;
      if (flow.steps[i]?.toolId === 'protect' && s.password !== s.confirm) return 'the two passwords don’t match';
      return null;
    })
    .find(Boolean);
  const files = sel.map((id) => pdfs.find((f) => f.id === id)).filter((f): f is FileRef => !!f);
  const why = blocked ?? secretProblem ?? (files.length ? null : 'pick files to run it on');

  const start = async (only?: Job[]) => {
    if (why || running) return;
    const c = new AbortController();
    ctl.current = c;
    const list = only ?? jobsFor(flow, files);
    const keys = new Set(list.map((j) => j.key));
    setJobs((cur) => (only ? cur.map((j) => (keys.has(j.key) ? { ...j, status: { kind: 'queued' } } : j)) : list));
    setRunning(true);
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    const stepTools = flow.steps.map((s) => tools[s.toolId] as Tool<unknown>);
    const pass = Object.fromEntries(locked.map((i) => [i, { password: secrets[i]?.password ?? '', confirm: secrets[i]?.password ?? '' }]));
    const dir = await opfsDir('files');
    try {
      await pool(list, POOL_MAX, async (job) => {
        let step = 0;
        const set = (status: Status) => {
          if (status.kind === 'running') step = status.step;
          setJobs((js) => js.map((j) => (j.key === job.key ? { ...j, status } : j)));
        };
        if (c.signal.aborted) return set({ kind: 'failed', step, error: 'cancelled' });
        try {
          const out = nameOutputs(
            flow,
            job,
            await runJob(job, {
              flow,
              tools: stepTools,
              secrets: pass,
              engines: engines.bound(c.signal),
              signal: c.signal,
              onStatus: set,
              drop: (id) => dir.removeEntry(id).catch(() => {}),
            }),
          );
          await addOutputs(out);
          set({ kind: 'done', outputs: out });
        } catch (e) {
          set({ kind: 'failed', step, error: c.signal.aborted ? 'cancelled' : ((e as Error).message ?? String(e)) });
        }
      });
    } finally {
      await lock?.release().catch(() => {});
      ctl.current = null;
      setRunning(false);
    }
  };

  const done = jobs.flatMap((j) => (j.status.kind === 'done' ? j.status.outputs : []));
  const failed = jobs.filter((j) => j.status.kind === 'failed');
  const finished = jobs.filter((j) => j.status.kind === 'done' || j.status.kind === 'failed').length;

  const downloadAll = async () => {
    if (done.length === 1 && done[0]) return downloadRef(done[0]);
    const core = await engines.get('core');
    const zip = await core.zipFiles(done.map((f) => ({ id: f.id, name: f.name })));
    await downloadRef({
      ...zip,
      name: `${flow.name.replace(/\W+/g, '-')}-${new Date().toISOString().slice(0, 10)}.zip`,
      type: 'application/zip',
      createdAt: Date.now(),
    });
    await (await opfsDir('files')).removeEntry(zip.id).catch(() => {});
  };

  return (
    <section className="pn-stack pn-runner" aria-label="run" style={{ '--gap': '20px' } as CSSProperties}>
      <p className="np-eyebrow">run it</p>
      {!jobs.length || running ? null : (
        <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
          <h2 className="pn-bigstat">
            done. <span className="mono">{done.length}</span> file{done.length === 1 ? '' : 's'}
            {failed.length > 0 && <span className="pn-muted"> · {failed.length} failed</span>}
          </h2>
          <div className="pn-row">
            {done.length > 0 && (
              <PlunkButton color="cat" icon={<Icon name="download" size={16} />} onClick={downloadAll}>
                {done.length === 1 ? 'download' : 'download all (zip)'}
              </PlunkButton>
            )}
            {failed.length > 0 && (
              <PlunkButton kind="flat" onClick={() => start(failed)} disabled={!!why}>
                retry {failed.length} failed
              </PlunkButton>
            )}
            <PlunkButton kind="flat" onClick={() => setJobs([])}>
              start over
            </PlunkButton>
          </div>
        </div>
      )}
      {jobs.length > 0 ? (
        <>
          {running && (
            <div className="pn-row">
              <div style={{ flex: 1 }}>
                <ProgressBar value={finished / jobs.length} label={`${finished} of ${jobs.length} done`} />
              </div>
              <PlunkButton kind="flat" size="sm" onClick={() => ctl.current?.abort()}>
                cancel
              </PlunkButton>
            </div>
          )}
          <ul className="pn-jobs" aria-live="polite">
            {jobs.map((j) => (
              <JobRow key={j.key} job={j} flow={flow} onRetry={running || why ? undefined : () => start([j])} />
            ))}
          </ul>
        </>
      ) : (
        <>
          {locked.map((i) => (
            <div key={i} className="pn-stack" style={{ '--gap': '15px' } as CSSProperties}>
              <Input
                label={`password for step ${i + 1} · ${toolName(flow.steps[i]?.toolId ?? '')}`}
                type="password"
                autoComplete="new-password"
                value={secrets[i]?.password ?? ''}
                onChange={(e) => setSecrets((s) => ({ ...s, [i]: { confirm: '', ...s[i], password: e.target.value } }))}
              />
              {flow.steps[i]?.toolId === 'protect' && (
                <Input
                  label="type it again"
                  type="password"
                  autoComplete="new-password"
                  value={secrets[i]?.confirm ?? ''}
                  onChange={(e) => setSecrets((s) => ({ ...s, [i]: { password: '', ...s[i], confirm: e.target.value } }))}
                />
              )}
            </div>
          ))}
          <Dropzone
            onFiles={async (list) => {
              const added = (await addFiles(list)).filter(isPdf).map((f) => f.id);
              setSel((s) => [...s, ...added.filter((id) => !s.includes(id))]);
            }}
            accept="application/pdf,.pdf"
            title="drop pdfs here"
          />
          {pdfs.length > 0 && (
            <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
              <div className="pn-row">
                <p className="np-eyebrow">your pdfs</p>
                <span className="pn-spacer" />
                <Checkbox
                  label={`all ${pdfs.length}`}
                  checked={sel.length === pdfs.length}
                  onChange={(on) => setSel(on ? pdfs.map((f) => f.id) : [])}
                />
              </div>
              <div className="pn-files pn-files-short">
                {pdfs.map((f) => (
                  <FileRow
                    key={f.id}
                    file={f}
                    control={
                      <Checkbox
                        label=""
                        aria-label={`run on ${f.name}`}
                        checked={sel.includes(f.id)}
                        onChange={(on) => setSel((s) => (on ? [...s, f.id] : s.filter((x) => x !== f.id)))}
                      />
                    }
                  />
                ))}
              </div>
            </div>
          )}
          <div className="pn-stack" style={{ '--gap': '10px' } as CSSProperties}>
            <PlunkButton size="lg" color="cat" depth={6} block onClick={() => start()} disabled={!!why} arrow>
              {files.length ? `run on ${files.length} file${files.length === 1 ? '' : 's'}` : 'run'}
            </PlunkButton>
            {why && <p className="pn-hint">{why}</p>}
          </div>
        </>
      )}
    </section>
  );
}

function JobRow({ job, flow, onRetry }: { job: Job; flow: Workflow; onRetry?: () => void }) {
  const s = job.status;
  const label = job.inputs.length > 1 ? `${job.inputs.length} files, merged` : (job.inputs[0]?.name ?? job.name);
  return (
    <li className="pn-job">
      <div className="pn-row">
        <span className="pn-file-name" title={label}>
          {label}
        </span>
        <span className="pn-spacer" />
        {s.kind === 'queued' && <span className="pn-muted">waiting</span>}
        {s.kind === 'running' && (
          <span className="pn-muted mono">
            {s.step + 1}/{flow.steps.length} {toolName(flow.steps[s.step]?.toolId ?? '')}
          </span>
        )}
        {s.kind === 'done' && <Tag kind="success">done</Tag>}
        {s.kind === 'failed' && <Tag kind="error">{s.error === 'cancelled' ? 'cancelled' : 'failed'}</Tag>}
      </div>
      {s.kind === 'running' && <ProgressBar value={s.p} />}
      {s.kind === 'done' &&
        s.outputs.map((f) => (
          <div key={f.id} className="pn-row">
            <span className="pn-job-out">→ {f.name}</span>
            <button type="button" className="pn-iconbtn" aria-label={`download ${f.name}`} onClick={() => downloadRef(f)}>
              <Icon name="download" size={16} />
            </button>
          </div>
        ))}
      {s.kind === 'failed' && s.error !== 'cancelled' && (
        <div className="pn-row">
          <span className="pn-job-err">
            step {s.step + 1} ({toolName(flow.steps[s.step]?.toolId ?? '')}): {s.error}
          </span>
          {onRetry && (
            <button type="button" className="np-link" onClick={onRetry}>
              retry
            </button>
          )}
        </div>
      )}
    </li>
  );
}
