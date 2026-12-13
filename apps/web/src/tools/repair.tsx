import { makeRef } from '@panna/tool-sdk';
import { defineTool, outName, PDF } from './kit.tsx';

export default defineTool<Record<string, never>>('repair', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: {},
  validate: ([f]) => (f ? null : 'add a pdf first'),
  OptionsPanel: () => (
    <p className="np-body">
      panna reads the file object by object, ignoring its broken index, and writes a clean copy. it fixes bad cross-reference tables,
      truncated downloads and “damaged file” warnings. pages that are truly gone can’t come back.
    </p>
  ),
  async run([f], _o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.repair(f.id);
    return [makeRef(out, outName(f, 'repaired'), 'application/pdf', f.id)];
  },
});
