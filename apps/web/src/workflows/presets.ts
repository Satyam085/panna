import type { Workflow } from '../workspace/db.ts';

/** Built in, read-only. Opening one and changing it saves a copy. */
export const PRESETS: Workflow[] = [
  {
    id: 'preset-scan-cleanup',
    name: 'scan cleanup',
    steps: [
      { toolId: 'ocr', options: { langs: ['eng'], output: 'pdf', deskew: true, skipText: true } },
      { toolId: 'compress', options: { level: 'balanced' } },
    ],
    naming: '{name}_clean',
    createdAt: 0,
  },
  {
    id: 'preset-send-safely',
    name: 'send safely',
    steps: [
      { toolId: 'scrub', options: {} },
      { toolId: 'compress', options: { level: 'balanced' } },
      { toolId: 'protect', options: { print: true, copy: false, edit: false } },
    ],
    naming: '{name}_safe',
    createdAt: 0,
  },
  {
    id: 'preset-print-booklet',
    name: 'print booklet',
    steps: [{ toolId: 'nup', options: { mode: 'booklet', perSheet: 2, sheet: 'a4', order: 'row', margin: 18, border: false } }],
    naming: '{name}_booklet',
    createdAt: 0,
  },
];

export const isPreset = (id: string) => id.startsWith('preset-');
