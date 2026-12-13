import { makeRef } from '@panna/tool-sdk';
import { Input, Toggle } from '../components/ui.tsx';
import { defineTool, outName, PDF } from './kit.tsx';

interface Opts {
  password: string;
  confirm: string;
  owner: string;
  print: boolean;
  copy: boolean;
  edit: boolean;
}

export default defineTool<Opts>('protect', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { password: '', confirm: '', owner: '', print: true, copy: false, edit: false },
  validate: ([f], o) =>
    !f ? 'add a pdf first' : !o.password ? 'choose a password' : o.password !== o.confirm ? 'the passwords don’t match' : null,
  OptionsPanel({ value, onChange }) {
    const set = (p: Partial<Opts>) => onChange({ ...value, ...p });
    return (
      <>
        <Input
          label="password to open it"
          type="password"
          autoComplete="new-password"
          value={value.password}
          onChange={(e) => set({ password: e.target.value })}
        />
        <Input
          label="same password again"
          type="password"
          autoComplete="new-password"
          value={value.confirm}
          error={value.confirm && value.confirm !== value.password ? 'doesn’t match yet' : null}
          onChange={(e) => set({ confirm: e.target.value })}
        />
        <fieldset className="pn-opt">
          <legend>once it’s open, people can</legend>
          <Toggle label="print" checked={value.print} onChange={(print) => set({ print })} />
          <Toggle label="copy text and images" checked={value.copy} onChange={(copy) => set({ copy })} />
          <Toggle label="edit, annotate and fill forms" checked={value.edit} onChange={(edit) => set({ edit })} />
        </fieldset>
        <Input
          label="owner password (optional)"
          type="password"
          autoComplete="new-password"
          value={value.owner}
          onChange={(e) => set({ owner: e.target.value })}
          hint="lets you lift those limits later. left empty, panna picks a random one."
        />
        <p className="pn-hint">aes-256. a forgotten password can’t be recovered, by anyone.</p>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.protect(f.id, { userPassword: o.password, ownerPassword: o.owner, print: o.print, copy: o.copy, edit: o.edit });
    return [makeRef(out, outName(f, 'protected'), 'application/pdf', f.id)];
  },
});
