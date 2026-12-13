import { makeRef, type OptionsProps } from '@panna/tool-sdk';
import { useEffect, useState } from 'react';
import { Input, Tag, Toggle } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { defineTool, outName, PDF } from './kit.tsx';

const FIELDS = ['title', 'author', 'subject', 'keywords', 'creator', 'producer'] as const;
type Field = (typeof FIELDS)[number];
type Values = Record<Field, string>;
export type Found = Values & { created: string; modified: string; xmp: boolean; javascript: boolean; attachments: boolean };

interface Opts {
  values: Values | null;
  scrub: boolean;
}

export function useMeta(fileId?: string) {
  const [meta, setMeta] = useState<Found | null>(null);
  useEffect(() => {
    if (!fileId) return;
    let live = true;
    setMeta(null);
    engines
      .get('core')
      .then((c) => c.getMeta(fileId))
      .then((m) => live && setMeta(m));
    return () => {
      live = false;
    };
  }, [fileId]);
  return meta;
}

export function Findings({ meta }: { meta: Found }) {
  const date = (s: string) => (s ? new Date(s).toLocaleString() : '—');
  return (
    <dl className="pn-kv">
      <div>
        <dt>created</dt>
        <dd className="mono">{date(meta.created)}</dd>
      </div>
      <div>
        <dt>modified</dt>
        <dd className="mono">{date(meta.modified)}</dd>
      </div>
      <div>
        <dt>hidden xmp metadata</dt>
        <dd>{meta.xmp ? <Tag kind="warning">present</Tag> : 'none'}</dd>
      </div>
      <div>
        <dt>javascript</dt>
        <dd>{meta.javascript ? <Tag kind="warning">present</Tag> : 'none'}</dd>
      </div>
      <div>
        <dt>attachments</dt>
        <dd>{meta.attachments ? <Tag kind="info">present (kept)</Tag> : 'none'}</dd>
      </div>
    </dl>
  );
}

function Canvas({ files: [f], value: o, onChange }: OptionsProps<Opts>) {
  const meta = useMeta(f?.id);
  useEffect(() => {
    if (meta && !o.values) onChange({ ...o, values: Object.fromEntries(FIELDS.map((k) => [k, meta[k]])) as Values });
  }, [meta, o, onChange]);
  if (!meta || !o.values) return <p className="np-body">reading…</p>;
  const v = o.values;
  return (
    <div className="pn-stack" style={{ maxWidth: 560 }}>
      {FIELDS.map((k) => (
        <Input
          key={k}
          label={k === 'keywords' ? 'keywords (comma separated)' : k}
          value={v[k]}
          disabled={o.scrub && k !== 'title'}
          onChange={(e) => onChange({ ...o, values: { ...v, [k]: e.target.value } })}
        />
      ))}
      <Findings meta={meta} />
    </div>
  );
}

export default defineTool<Opts>('metadata', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { values: null, scrub: false },
  Canvas,
  OptionsPanel: ({ value: o, onChange }) => (
    <>
      <p className="np-body">edit the fields on the left. empty fields are removed.</p>
      <Toggle
        label="scrub everything else: xmp, document info, scripts"
        checked={o.scrub}
        onChange={(scrub) => onChange({ ...o, scrub })}
      />
    </>
  ),
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const v = o.values;
    const out = await core.setMeta(f.id, o.scrub ? { title: v?.title ?? '' } : (v ?? {}), o.scrub);
    return [makeRef(out, outName(f, o.scrub ? 'clean' : 'edited'), 'application/pdf', f.id)];
  },
});
