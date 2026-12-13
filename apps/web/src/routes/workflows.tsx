import { createFileRoute, Link } from '@tanstack/react-router';
import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { toast } from '../components/Toast.tsx';
import { Icon, PlunkButton, PlunkLink } from '../components/ui.tsx';
import { toolById } from '../tools/registry.ts';
import { PRESETS } from '../workflows/presets.ts';
import { storable } from '../workflows/run.ts';
import { db, type Workflow } from '../workspace/db.ts';
import { pickFiles } from '../workspace/intake.ts';

export const Route = createFileRoute('/workflows')({ component: Workflows });

/** Validate an imported workflow file. */
export function parseWorkflows(text: string): Workflow[] {
  const raw = JSON.parse(text) as unknown;
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((w) => {
    const x = w as Partial<Workflow>;
    if (typeof x.name !== 'string' || !Array.isArray(x.steps) || !x.steps.length) throw new Error('not a panna workflow');
    for (const s of x.steps) if (!toolById(String(s?.toolId))) throw new Error(`unknown tool “${s?.toolId}”`);
    const steps = x.steps.map((s) => ({ toolId: String(s.toolId), options: storable(s.options ?? {}) }));
    return {
      id: crypto.randomUUID(),
      name: x.name,
      steps,
      naming: typeof x.naming === 'string' ? x.naming : '{name}_{tool}',
      createdAt: Date.now(),
    };
  });
}

function Workflows() {
  const [flows, setFlows] = useState<Workflow[]>([]);
  const reload = useCallback(
    () => db.then((d) => d.getAll('workflows')).then((w) => setFlows(w.sort((a, b) => b.createdAt - a.createdAt))),
    [],
  );
  useEffect(() => {
    reload();
  }, [reload]);

  const exportAll = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          flows.map(({ id: _i, createdAt: _c, ...w }) => w),
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    );
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'panna-workflows.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const importFile = async () => {
    const [f] = await pickFiles('application/json,.json', false);
    if (!f) return;
    try {
      const list = parseWorkflows(await f.text());
      const d = await db;
      for (const w of list) await d.put('workflows', w);
      toast.ok(`imported ${list.length} workflow${list.length === 1 ? '' : 's'}`);
      reload();
    } catch (e) {
      toast.error('couldn’t import that file', (e as Error).message);
    }
  };

  return (
    <>
      <header className="pn-pagehead">
        <p className="np-eyebrow">repeatable</p>
        <h1 className="np-title" tabIndex={-1}>
          workflows
        </h1>
        <p className="np-body">
          a saved chain of tools with their options. run it on one file or a hundred; each file goes through every step.
        </p>
      </header>
      <div className="pn-row" style={{ '--gap': '15px' } as CSSProperties}>
        <PlunkLink size="sm" color="cat" to="/workflows/$id" params={{ id: 'new' }} icon={<Icon name="plus" size={14} />}>
          new workflow
        </PlunkLink>
        <PlunkButton size="sm" kind="flat" icon={<Icon name="upload" size={14} />} onClick={importFile}>
          import json
        </PlunkButton>
        {flows.length > 0 && (
          <PlunkButton size="sm" kind="flat" icon={<Icon name="download" size={14} />} onClick={exportAll}>
            export all
          </PlunkButton>
        )}
      </div>
      <section className="pn-section" aria-label="built in" style={{ marginTop: 40 }}>
        <p className="np-eyebrow">built in</p>
        <div className="pn-files">
          {PRESETS.map((w) => (
            <FlowRow key={w.id} flow={w} />
          ))}
        </div>
      </section>
      <section className="pn-section" aria-label="yours">
        <p className="np-eyebrow">yours</p>
        {!flows.length ? (
          <p className="np-body">none yet. start a new one, or tap “save as workflow” after running a tool.</p>
        ) : (
          <div className="pn-files">
            {flows.map((w) => (
              <FlowRow
                key={w.id}
                flow={w}
                actions={
                  <button
                    type="button"
                    className="pn-iconbtn"
                    aria-label={`delete ${w.name}`}
                    onClick={async () => {
                      await (await db).delete('workflows', w.id);
                      reload();
                    }}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                }
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function FlowRow({ flow, actions }: { flow: Workflow; actions?: React.ReactNode }) {
  return (
    <div className="pn-file">
      <div />
      <div className="pn-file-thumb pn-center" aria-hidden="true">
        <Icon name="flow" />
      </div>
      <div style={{ minWidth: 0 }}>
        <Link to="/workflows/$id" params={{ id: flow.id }} className="pn-file-name pn-flowlink">
          {flow.name}
        </Link>
        <p className="pn-file-meta">{flow.steps.map((s) => toolById(s.toolId)?.name ?? s.toolId).join(' → ')}</p>
      </div>
      <div className="pn-row">{actions}</div>
    </div>
  );
}
