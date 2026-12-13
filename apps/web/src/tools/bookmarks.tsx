import type { OutlineItem } from '@panna/engine-core';
import { makeRef } from '@panna/tool-sdk';
import { useEffect } from 'react';
import { Icon, Input, PlunkButton } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { defineTool, outName, PDF } from './kit.tsx';

interface Row {
  key: string;
  title: string;
  /** 1-based */
  page: number;
  level: number;
}
interface Opts {
  items: Row[];
  /** file id the rows were loaded from */
  seen: string;
}

let n = 0;
const key = () => `b${++n}`;
const flatten = (items: OutlineItem[], level = 0): Row[] =>
  items.flatMap((i) => [{ key: key(), title: i.title, page: Math.max(1, i.page + 1), level }, ...flatten(i.children, level + 1)]);

/** Rows with levels → nested outline; a row can be at most one level deeper than the one above. */
export function nest(rows: Pick<Row, 'title' | 'page' | 'level'>[]): OutlineItem[] {
  const root: OutlineItem[] = [];
  const stack: { level: number; children: OutlineItem[] }[] = [{ level: -1, children: root }];
  for (const r of rows) {
    while ((stack.at(-1)?.level ?? -1) >= r.level) stack.pop();
    const item: OutlineItem = { title: r.title.trim() || 'untitled', page: r.page - 1, children: [] };
    (stack.at(-1) ?? stack[0])?.children.push(item);
    stack.push({ level: r.level, children: item.children });
  }
  return root;
}

export default defineTool<Opts>('bookmarks', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { items: [], seen: '' },
  validate: ([f], o) =>
    !f ? 'add a pdf first' : o.items.some((r) => r.page < 1 || r.page > (f.pageCount ?? 0)) ? 'a bookmark points past the last page' : null,
  Canvas({ files: [f], value, onChange }) {
    useEffect(() => {
      if (!f || value.seen === f.id) return;
      engines
        .get('core')
        .then((c) => c.outline(f.id))
        .then(
          (items) => onChange({ items: flatten(items), seen: f.id }),
          () => onChange({ items: [], seen: f.id }),
        );
    }, [f?.id]);
    if (!f) return null;
    // until the file's own outline is in, edits would be overwritten by it
    if (value.seen !== f.id) return <p className="np-body">reading bookmarks…</p>;
    const rows = value.items;
    const set = (i: number, p: Partial<Row>) => onChange({ ...value, items: rows.map((r, j) => (j === i ? { ...r, ...p } : r)) });
    const move = (i: number, d: -1 | 1) => {
      const next = [...rows];
      const [r] = next.splice(i, 1);
      if (r) next.splice(i + d, 0, r);
      onChange({ ...value, items: next });
    };
    return (
      <div className="pn-stack">
        {rows.length === 0 && <p className="np-body">no bookmarks yet.</p>}
        <ol className="pn-bm" aria-label="bookmarks">
          {rows.map((r, i) => (
            <li key={r.key} className="pn-bm-row" style={{ paddingLeft: r.level * 24 }}>
              <Input label={`title (level ${r.level + 1})`} value={r.title} onChange={(e) => set(i, { title: e.target.value })} />
              <Input
                label="page"
                type="number"
                min={1}
                max={f.pageCount}
                value={r.page}
                onChange={(e) => set(i, { page: Math.max(1, Number(e.target.value) || 1) })}
                style={{ width: 70 }}
              />
              <div className="pn-bm-tools">
                <button
                  type="button"
                  className="pn-iconbtn"
                  aria-label="outdent"
                  disabled={r.level === 0}
                  onClick={() => set(i, { level: r.level - 1 })}
                >
                  <span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>
                    <Icon name="chevron" size={14} />
                  </span>
                </button>
                <button
                  type="button"
                  className="pn-iconbtn"
                  aria-label="indent"
                  disabled={i === 0 || r.level > (rows[i - 1]?.level ?? 0)}
                  onClick={() => set(i, { level: r.level + 1 })}
                >
                  <Icon name="chevron" size={14} />
                </button>
                <button type="button" className="pn-iconbtn" aria-label="move up" disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button
                  type="button"
                  className="pn-iconbtn"
                  aria-label="move down"
                  disabled={i === rows.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="pn-iconbtn"
                  aria-label={`delete ${r.title}`}
                  onClick={() =>
                    onChange({ ...value, items: rows.filter((_, j) => j !== i).map((x, j) => (j === 0 ? { ...x, level: 0 } : x)) })
                  }
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </li>
          ))}
        </ol>
        <div>
          <PlunkButton
            size="sm"
            icon={<Icon name="plus" size={14} />}
            onClick={() =>
              onChange({
                ...value,
                items: [
                  ...rows,
                  { key: key(), title: `bookmark ${rows.length + 1}`, page: Math.min(rows.length + 1, f.pageCount ?? 1), level: 0 },
                ],
              })
            }
          >
            add bookmark
          </PlunkButton>
        </div>
      </div>
    );
  },
  OptionsPanel: ({ value }) => (
    <p className="np-body">
      <span className="mono">{value.items.length}</span> bookmarks. indent a row to nest it under the one above. the result replaces the
      file’s existing outline; an empty list removes it.
    </p>
  ),
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.setOutline(f.id, nest(o.items));
    return [makeRef(out, outName(f, 'bookmarks'), 'application/pdf', f.id)];
  },
});
