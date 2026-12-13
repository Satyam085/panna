import type { Inspection } from '@panna/engine-core';
import { formatBytes, makeRef } from '@panna/tool-sdk';
import { type ReactNode, useEffect, useState } from 'react';
import { Tag } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { defineTool, PDF } from './kit.tsx';

const cache = new Map<string, Promise<Inspection>>();
const inspect = (id: string) => {
  let p = cache.get(id);
  if (!p) {
    p = engines.get('core').then((c) => c.inspect(id));
    cache.set(id, p);
    p.catch(() => cache.delete(id));
  }
  return p;
};

type Value = string | boolean;

/** [label, value, true when "yes" is good news] */
function rows(r: Inspection): [string, Value, boolean?][] {
  const m = r.meta;
  return [
    ['pdf version', r.version],
    ['file size', formatBytes(r.size)],
    ['pages', String(r.pageCount)],
    ['page sizes', r.pageSizes.map((s) => `${s.size}${r.pageSizes.length > 1 ? ` ×${s.count}` : ''}`).join(', ')],
    ['images', `${r.images} (${formatBytes(r.imageBytes)})`],
    ['form fields', r.xfa ? `${r.formFields} + xfa` : String(r.formFields)],
    ['bookmarks', String(r.bookmarks)],
    ['tagged (accessible)', r.tagged, true],
    ['layers', r.layers],
    ['javascript', m.javascript],
    ['attachments', Boolean(m.attachments)],
    ['xmp metadata', m.xmp],
    ['title', m.title || '—'],
    ['author', m.author || '—'],
    ['creator', m.creator || '—'],
    ['producer', m.producer || '—'],
  ];
}

const yes = (b: boolean, good = false) => <Tag kind={b ? (good ? 'success' : 'warning') : 'info'}>{b ? 'yes' : 'no'}</Tag>;
const show = (v: Value, good?: boolean): ReactNode => (typeof v === 'boolean' ? yes(v, good) : v);

export function report(name: string, r: Inspection) {
  const lines = [`panna inspector: ${name}`, ''];
  for (const [k, v] of rows(r)) lines.push(`${k}: ${typeof v === 'boolean' ? (v ? 'yes' : 'no') : v}`);
  lines.push('', `fonts (${r.fonts.length}):`);
  for (const f of r.fonts) lines.push(`  ${f.name} (${f.type}, ${f.embedded ? 'embedded' : 'NOT embedded'})`);
  return lines.join('\n');
}

export default defineTool<Record<string, never>>('inspector', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  defaultOptions: {},
  validate: ([f]) => (f ? null : 'add a pdf first'),
  Canvas({ files: [f] }) {
    const [r, setR] = useState<Inspection>();
    const [error, setError] = useState<string>();
    useEffect(() => {
      setR(undefined);
      setError(undefined);
      if (f) inspect(f.id).then(setR, (e) => setError((e as Error).message));
    }, [f]);
    if (!f) return null;
    if (error) return <p className="np-body">{error}</p>;
    if (!r) return <p className="np-body">reading…</p>;
    const missing = r.fonts.filter((x) => !x.embedded);
    return (
      <div className="pn-stack">
        <dl className="pn-kv">
          {rows(r).map(([k, v, good]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{show(v, good)}</dd>
            </div>
          ))}
        </dl>
        <table className="pn-table">
          <caption className="np-eyebrow" style={{ textAlign: 'left' }}>
            fonts · {r.fonts.length}
            {missing.length ? ` · ${missing.length} not embedded` : ''}
          </caption>
          <thead>
            <tr>
              <th scope="col">name</th>
              <th scope="col">type</th>
              <th scope="col">embedded</th>
            </tr>
          </thead>
          <tbody>
            {r.fonts.map((x) => (
              <tr key={`${x.name}-${x.type}`}>
                <td>{x.name}</td>
                <td>{x.type}</td>
                <td>{yes(x.embedded, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  },
  OptionsPanel: () => <p className="np-body">everything is read on your device. process saves this report as a text file.</p>,
  async run([f], _o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.writeText(report(f.name, await core.inspect(f.id)));
    return [makeRef(out, f.name.replace(/\.pdf$/i, '') + '-report.txt', 'text/plain', f.id)];
  },
});
