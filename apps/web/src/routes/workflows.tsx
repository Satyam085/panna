import { createFileRoute } from '@tanstack/react-router';
import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { toast } from '../components/Toast.tsx';
import { EmptyState, Icon, PlunkButton, PlunkLink } from '../components/ui.tsx';
import { toolById } from '../tools/registry.ts';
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
    return { id: crypto.randomUUID(), name: x.name, steps: x.steps, naming: x.naming ?? '{name}_{tool}', createdAt: Date.now() };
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
        <p className="np-body">a workflow is a saved chain of tools with their options. save one from any result screen.</p>
      </header>
      <div className="pn-row" style={{ '--gap': '15px' } as CSSProperties}>
        <PlunkButton size="sm" kind="flat" icon={<Icon name="upload" size={14} />} onClick={importFile}>
          import json
        </PlunkButton>
        {flows.length > 0 && (
          <PlunkButton size="sm" kind="flat" icon={<Icon name="download" size={14} />} onClick={exportAll}>
            export all
          </PlunkButton>
        )}
      </div>
      {!flows.length ? (
        <EmptyState
          title="no workflows yet"
          body="run any tool, then tap “save as workflow” on the result."
          action={
            <PlunkLink to="/" arrow>
              pick a tool
            </PlunkLink>
          }
        />
      ) : (
        <div className="pn-files" style={{ marginTop: 20 }}>
          {flows.map((w) => (
            <div key={w.id} className="pn-file">
              <div />
              <div className="pn-file-thumb pn-center" aria-hidden="true">
                <Icon name="flow" />
              </div>
              <div style={{ minWidth: 0 }}>
                <p className="pn-file-name">{w.name}</p>
                <p className="pn-file-meta">{w.steps.map((s) => toolById(s.toolId)?.name ?? s.toolId).join(' → ')}</p>
              </div>
              <div className="pn-row">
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
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
