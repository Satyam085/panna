import type { CompressLevel } from '@panna/engine-core';
import { makeRef } from '@panna/tool-sdk';
import { toast } from '../components/Toast.tsx';
import { SegmentedControl } from '../components/ui.tsx';
import { defineTool, outName, PDF } from './kit.tsx';

const ABOUT: Record<CompressLevel, string> = {
  lossless: 'nothing visible changes: duplicate fonts and images merged, streams packed, leftovers dropped.',
  balanced: 'photos and scans re-encoded at good quality, capped at about 170 dpi on a4. text and line art stay sharp.',
  strong: 'photos squeezed hard and capped at about 120 dpi. fine for screens and email.',
};

export default defineTool<{ level: CompressLevel }>('compress', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { level: 'balanced' },
  validate: ([f]) => (f ? null : 'add a pdf first'),
  OptionsPanel({ value, onChange }) {
    return (
      <>
        <SegmentedControl
          label="how hard"
          value={value.level}
          onChange={(level) => onChange({ level })}
          options={[
            ['lossless', 'lossless'],
            ['balanced', 'recommended'],
            ['strong', 'strong'],
          ]}
        />
        <p className="np-body">{ABOUT[value.level]}</p>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.compress(f.id, o.level, ctx.progress);
    if (!out.smaller) toast.show({ kind: 'info', title: 'already as small as it gets', body: 'you get the original back, untouched.' });
    return [makeRef(out, outName(f, 'compressed'), 'application/pdf', f.id)];
  },
});
