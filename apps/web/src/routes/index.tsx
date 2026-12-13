import type { ToolCategory } from '@panna/tool-sdk';
import { createFileRoute, Link } from '@tanstack/react-router';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { ElevatedCard, Icon, PlunkButton } from '../components/ui.tsx';
import { usePwa } from '../pwa.ts';
import { CATEGORIES, CATEGORY_LABEL, TOOLS } from '../tools/registry.ts';
import { db, type Workflow } from '../workspace/db.ts';

export const Route = createFileRoute('/')({ component: Home });

export const matches = (q: string, t: { name: string; blurb: string; keywords?: string[]; category: string }) => {
  const s = q.trim().toLowerCase();
  return !s || [t.name, t.blurb, t.category, ...(t.keywords ?? [])].some((x) => x.toLowerCase().includes(s));
};

function Home() {
  const [q, setQ] = useState('');
  const [flows, setFlows] = useState<Workflow[]>([]);
  const install = usePwa((s) => s.installPrompt);
  const standalone = usePwa((s) => s.standalone);
  useEffect(() => {
    db.then((d) => d.getAll('workflows')).then((w) => setFlows(w.sort((a, b) => b.createdAt - a.createdAt)));
  }, []);
  const shown = useMemo(() => TOOLS.filter((t) => matches(q, t)), [q]);
  const byCat = (c: ToolCategory) => shown.filter((t) => t.category === c);

  return (
    <>
      <section className="pn-hero">
        <p className="np-eyebrow">offline pdf toolkit</p>
        <h1 className="np-display" tabIndex={-1}>
          every pdf tool. none of the uploading.
        </h1>
        <p className="pn-lede">panna runs on your device. your files never leave it — not even to us.</p>
        <label className="np-search pn-search" htmlFor="tool-search">
          <Icon name="search" size={16} />
          <input
            id="tool-search"
            type="search"
            placeholder="find a tool — merge, sign, compress…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoComplete="off"
          />
          <kbd className="pn-kbd pn-kbd-only">ctrl k</kbd>
        </label>
        {!standalone && install && (
          <div className="pn-row" style={{ '--gap': '15px' } as CSSProperties}>
            <PlunkButton size="sm" color="lime" onClick={() => install.prompt()}>
              install panna
            </PlunkButton>
            <span className="pn-hint">installing makes every tool work with no network, forever.</span>
          </div>
        )}
      </section>

      {flows.length > 0 && !q && (
        <section className="pn-section" aria-labelledby="flows-h">
          <h2 id="flows-h" className="np-eyebrow">
            recent workflows
          </h2>
          <div className="pn-row">
            {flows.slice(0, 6).map((w) => (
              <Link key={w.id} to="/workflows" className="pn-flowchip">
                <Icon name="flow" size={16} />
                <span>{w.name}</span>
                <span className="mono pn-muted">
                  {w.steps.length} step{w.steps.length === 1 ? '' : 's'}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {CATEGORIES.map((c) =>
        byCat(c).length ? (
          <section key={c} className="pn-section" aria-labelledby={`cat-${c}`} data-cat={c}>
            <h2 id={`cat-${c}`} className="np-eyebrow pn-cat-h">
              {CATEGORY_LABEL[c]}
            </h2>
            <div className="pn-tiles">
              {byCat(c).map((t) => (
                <ElevatedCard key={t.id} category={t.category} to="/$toolId" params={{ toolId: t.id }}>
                  <span className="pn-tile-name">{t.name}</span>
                  <span className="pn-tile-blurb">{t.blurb}</span>
                  <span className="pn-tile-arrow">
                    <Icon name="arrow" />
                  </span>
                </ElevatedCard>
              ))}
            </div>
          </section>
        ) : null,
      )}
      {!shown.length && <p className="np-body">no tool matches “{q}”.</p>}
    </>
  );
}
