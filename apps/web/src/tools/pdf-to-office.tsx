import { baseName, makeRef } from '@panna/tool-sdk';
import { Tag } from '../components/ui.tsx';
import { defineTool, PDF } from './kit.tsx';

const KINDS = {
  docx: {
    id: 'pdf-to-word',
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    about:
      'text comes back as paragraphs you can edit, with headings found by size. rows of a table keep their columns with tab stops. pictures, colours and fonts stay behind.',
  },
  xlsx: {
    id: 'pdf-to-excel',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    about:
      'each page becomes a sheet. text lined up in columns lands in columns, and plain numbers (12,480 or 3.5) become numbers you can add up.',
  },
} as const;

export const officeTool = (kind: keyof typeof KINDS) =>
  defineTool<Record<string, never>>(KINDS[kind].id, {
    engines: ['core'],
    accepts: PDF,
    multiInput: false,
    defaultOptions: {},
    validate: ([f]) => (f ? null : 'add a pdf first'),
    OptionsPanel: () => (
      <>
        <p>
          <Tag kind="warning">beta</Tag>
        </p>
        <p className="np-body">{KINDS[kind].about}</p>
        <p className="pn-hint">
          best for simple documents. scans need ocr first. two-column pages come out one line after another, left and right mixed.
        </p>
      </>
    ),
    async run([f], _o, ctx) {
      if (!f) return [];
      const core = await ctx.engines.get('core');
      const out = await core.toOffice(f.id, kind, ctx.progress);
      return [makeRef(out, `${baseName(f.name)}.${kind}`, KINDS[kind].type, f.id)];
    },
  });
