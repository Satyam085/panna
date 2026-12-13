import { makeRef } from '@panna/tool-sdk';
import { defineTool, outName, PDF } from './kit.tsx';
import { Findings, useMeta } from './metadata.tsx';

export default defineTool<Record<string, never>>('scrub', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: {},
  Canvas({ files: [f] }) {
    const meta = useMeta(f?.id);
    if (!meta) return <p className="np-body">reading…</p>;
    const shown = (['title', 'author', 'subject', 'keywords', 'creator', 'producer'] as const).filter((k) => meta[k]);
    return (
      <div className="pn-stack" style={{ maxWidth: 560 }}>
        <p className="np-eyebrow">what this pdf says about itself</p>
        <dl className="pn-kv">
          {shown.map((k) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{meta[k]}</dd>
            </div>
          ))}
        </dl>
        {!shown.length && <p className="np-body">no document info fields.</p>}
        <Findings meta={meta} />
      </div>
    );
  },
  OptionsPanel: () => (
    <p className="np-body">
      removes document info (author, software, dates), xmp metadata, page-level private data and every script. the pages themselves don’t
      change.
    </p>
  ),
  async run([f], _o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.setMeta(f.id, {}, true);
    return [makeRef(out, outName(f, 'clean'), 'application/pdf', f.id)];
  },
});
