import { makeRef } from '@panna/tool-sdk';
import { Input } from '../components/ui.tsx';
import { defineTool, outName, PDF } from './kit.tsx';

export default defineTool<{ password: string }>('unlock', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { password: '' },
  validate: ([f]) => (f ? null : 'add a pdf first'),
  OptionsPanel({ value, onChange, files: [f] }) {
    return (
      <>
        <Input
          label="password"
          type="password"
          autoComplete="current-password"
          value={value.password}
          onChange={(e) => onChange({ password: e.target.value })}
          hint={
            f?.encrypted
              ? 'the password that opens it, or the owner password.'
              : 'this file opens without one. leave it empty to just drop any print/copy limits.'
          }
        />
        <p className="pn-hint">panna doesn’t guess passwords. it only removes one you know.</p>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.unlock(f.id, o.password);
    return [makeRef(out, outName(f, 'unlocked'), 'application/pdf', f.id)];
  },
});
