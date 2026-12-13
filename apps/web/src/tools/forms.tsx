import { baseName, makeRef, type OptionsProps } from '@panna/tool-sdk';
import { type CSSProperties, useEffect, useState } from 'react';
import { toast } from '../components/Toast.tsx';
import { Checkbox, EmptyState, Input, PlunkButton, Select, Toggle } from '../components/ui.tsx';
import { engines } from '../engines/registry.ts';
import { pickFiles } from '../workspace/intake.ts';
import { defineTool, outName, PDF } from './kit.tsx';

type Value = string | boolean | string[];
interface Field {
  name: string;
  type: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'signature' | 'button';
  value: Value;
  options?: string[];
  readOnly: boolean;
  multiline?: boolean;
}
interface Opts {
  values: Record<string, Value> | null;
  flatten: boolean;
}

function useFields(fileId?: string) {
  const [state, setState] = useState<{ fields: Field[]; xfa: boolean } | null>(null);
  useEffect(() => {
    if (!fileId) return;
    let live = true;
    engines
      .get('core')
      .then((c) => c.getFields(fileId))
      .then((r) => live && setState(r as { fields: Field[]; xfa: boolean }));
    return () => {
      live = false;
    };
  }, [fileId]);
  return state;
}

/** Keep only values for fields that exist, with the right shape. */
export function importValues(fields: Pick<Field, 'name' | 'type' | 'options'>[], data: unknown): Record<string, Value> {
  if (!data || typeof data !== 'object') throw new Error('that json isn’t an object of field values');
  const src = data as Record<string, unknown>;
  const out: Record<string, Value> = {};
  for (const f of fields) {
    if (!(f.name in src)) continue;
    const v = src[f.name];
    if (f.type === 'checkbox') out[f.name] = v === true || v === 'true' || v === 'on' || v === 'yes';
    else if (f.type === 'list') out[f.name] = (Array.isArray(v) ? v : [v]).map(String).filter((x) => f.options?.includes(x));
    else if ((f.type === 'radio' || f.type === 'dropdown') && f.options && !f.options.includes(String(v))) continue;
    else out[f.name] = String(v ?? '');
  }
  return out;
}

function Canvas({ files: [f], value: o, onChange }: OptionsProps<Opts>) {
  const state = useFields(f?.id);
  useEffect(() => {
    if (state && !o.values) onChange({ ...o, values: Object.fromEntries(state.fields.map((x) => [x.name, x.value])) });
  }, [state, o, onChange]);
  if (!state || !o.values) return <p className="np-body">reading fields…</p>;
  if (state.xfa && !state.fields.length)
    return (
      <EmptyState
        eyebrow="xfa form"
        title="this is an xfa form"
        body="xfa (dynamic adobe forms) isn’t supported. open it in acrobat reader to fill it."
      />
    );
  const editable = state.fields.filter((x) => x.type !== 'button' && x.type !== 'signature');
  if (!editable.length)
    return <EmptyState title="no fillable fields" body="this pdf has no form fields. use sign or edit to add text on top." />;
  const v = o.values;
  const set = (name: string, val: Value) => onChange({ ...o, values: { ...v, [name]: val } });
  return (
    <div className="pn-stack" style={{ maxWidth: 560 }}>
      {state.xfa && <p className="pn-banner">this form also has xfa data; panna fills the regular fields only.</p>}
      {editable.map((x) => {
        const val = v[x.name] ?? x.value;
        const label = x.name.replace(/[._]+/g, ' ');
        if (x.type === 'checkbox')
          return <Checkbox key={x.name} label={label} checked={val === true} disabled={x.readOnly} onChange={(c) => set(x.name, c)} />;
        if (x.type === 'radio' || x.type === 'dropdown')
          return (
            <Select key={x.name} label={label} value={String(val)} disabled={x.readOnly} onChange={(e) => set(x.name, e.target.value)}>
              <option value="">—</option>
              {x.options?.map((opt) => (
                <option key={opt}>{opt}</option>
              ))}
            </Select>
          );
        if (x.type === 'list')
          return (
            <Select
              key={x.name}
              label={label}
              multiple
              value={val as string[]}
              disabled={x.readOnly}
              onChange={(e) =>
                set(
                  x.name,
                  [...e.target.selectedOptions].map((s) => s.value),
                )
              }
            >
              {x.options?.map((opt) => (
                <option key={opt}>{opt}</option>
              ))}
            </Select>
          );
        return <Input key={x.name} label={label} value={String(val)} disabled={x.readOnly} onChange={(e) => set(x.name, e.target.value)} />;
      })}
    </div>
  );
}

function OptionsPanel({ files: [f], value: o, onChange }: OptionsProps<Opts>) {
  const state = useFields(f?.id);
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(o.values ?? {}, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: `${baseName(f?.name ?? 'form')}-fields.json`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const importJson = async () => {
    const [file] = await pickFiles('application/json,.json', false);
    if (!file || !state) return;
    try {
      const vals = importValues(state.fields, JSON.parse(await file.text()));
      onChange({ ...o, values: { ...o.values, ...vals } });
      toast.ok(`filled ${Object.keys(vals).length} field${Object.keys(vals).length === 1 ? '' : 's'}`);
    } catch (e) {
      toast.error('couldn’t import that file', (e as Error).message);
    }
  };
  return (
    <>
      <Toggle label="flatten (fields become plain page content)" checked={o.flatten} onChange={(flatten) => onChange({ ...o, flatten })} />
      <div className="pn-row" style={{ '--gap': '15px' } as CSSProperties}>
        <PlunkButton size="sm" kind="flat" onClick={importJson} disabled={!state}>
          import json
        </PlunkButton>
        <PlunkButton size="sm" kind="flat" onClick={exportJson} disabled={!o.values}>
          export json
        </PlunkButton>
      </div>
    </>
  );
}

export default defineTool<Opts>('forms', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { values: null, flatten: false },
  validate: (_f, o) => (o.values && Object.keys(o.values).length ? null : 'no fields to fill'),
  Canvas,
  OptionsPanel,
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.fillForm(f.id, o.values ?? {}, o.flatten);
    return [makeRef(out, outName(f, o.flatten ? 'flattened' : 'filled'), 'application/pdf', f.id)];
  },
});
