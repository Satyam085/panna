import type { Lang, OcrApi } from '@panna/engine-ocr';
import { makeRef, type RunContext, type WrittenFile } from '@panna/tool-sdk';
import * as Comlink from 'comlink';
import { Checkbox, SegmentedControl, Toggle } from '../components/ui.tsx';
import { defineTool, outName, PDF } from './kit.tsx';

export interface OcrOptions {
  langs: Lang[];
  output: 'pdf' | 'text';
  deskew: boolean;
  skipText: boolean;
}

const LANGS: [Lang, string][] = [
  ['eng', 'english'],
  ['guj', 'gujarati · ગુજરાતી'],
  ['hin', 'hindi · हिन्दी'],
];
const DPI = 300;
const MAX_SIDE = 4200; // px; keeps big pages (a3, posters) inside memory on phones
const HAS_TEXT = 20; // characters of real text that make a page "not a scan"

export default defineTool<OcrOptions>('ocr', {
  engines: ['core', 'ocr'],
  accepts: PDF,
  multiInput: false,
  chainable: true,
  defaultOptions: { langs: ['eng'], output: 'pdf', deskew: true, skipText: true },
  validate: ([f], o) => (!f ? 'add a pdf first' : o.langs.length ? null : 'pick at least one language'),
  OptionsPanel({ value: o, onChange }) {
    return (
      <>
        <fieldset className="pn-fieldset">
          <legend className="pn-opt-label">languages on the page</legend>
          {LANGS.map(([l, label]) => (
            <Checkbox
              key={l}
              label={label}
              checked={o.langs.includes(l)}
              onChange={(on) => onChange({ ...o, langs: on ? [...o.langs, l] : o.langs.filter((x) => x !== l) })}
            />
          ))}
        </fieldset>
        <SegmentedControl
          label="make"
          value={o.output}
          onChange={(output) => onChange({ ...o, output })}
          options={[
            ['pdf', 'searchable pdf'],
            ['text', 'text file'],
          ]}
        />
        <Toggle label="straighten crooked scans" checked={o.deskew} onChange={(deskew) => onChange({ ...o, deskew })} />
        <Toggle label="skip pages that already have text" checked={o.skipText} onChange={(skipText) => onChange({ ...o, skipText })} />
        <p className="pn-hint">
          {o.output === 'pdf'
            ? 'the pages stay as they are. an invisible text layer goes on top, so ctrl+f, copy and screen readers work.'
            : 'just the words, page by page.'}{' '}
          first use downloads the reader and languages (about 8 mb), then it works offline.
        </p>
      </>
    );
  },
  async run([f], o, ctx) {
    if (!f) return [];
    const out = await ocrFile(f.id, o, ctx);
    return o.output === 'text'
      ? [makeRef(out, outName(f, 'text', 'txt'), 'text/plain', f.id)]
      : [makeRef(out, outName(f, 'searchable'), 'application/pdf', f.id)];
  },
});

/** Read a pdf already in OPFS: a searchable copy, or its text. Also used by scan. */
export async function ocrFile(id: string, o: OcrOptions, ctx: RunContext): Promise<WrittenFile> {
  const core = await ctx.engines.get('core');
  const [sizes, chars] = await Promise.all([core.pageSizes(id), o.skipText ? core.textChars(id) : []]);
  const todo = sizes.map((_, i) => i).filter((i) => !((chars[i] ?? 0) > HAS_TEXT));
  if (!todo.length) throw new Error('every page already has text. switch off "skip pages that already have text" to read them anyway');
  ctx.progress(0, 'starting the reader');

  // one reader per lane; calling warm() marks a worker busy, so the next get() hands out another
  const lanes = Math.min(todo.length, Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)));
  const readers: Promise<Comlink.Remote<OcrApi>>[] = [];
  for (let k = 0; k < lanes; k++) {
    const ocr = await ctx.engines.get('ocr');
    readers.push(ocr.warm(o.langs).then(() => ocr));
  }

  const results = new Map<number, { text: string; angle: number; pdf: Uint8Array | null }>();
  let next = 0;
  const lane = async (ocr: Comlink.Remote<OcrApi>) => {
    for (let i = todo[next++]; i !== undefined; i = todo[next++]) {
      const s = sizes[i] ?? { w: 612, h: 792 };
      const scale = Math.min(DPI / 72, MAX_SIDE / Math.max(s.w, s.h));
      const img = await core.pixels(id, i, scale);
      const opts = { langs: o.langs, dpi: Math.round(scale * 72), deskew: o.deskew, pdf: o.output === 'pdf' };
      results.set(i, await ocr.read(Comlink.transfer(img, [img.data.buffer]), opts));
      ctx.progress(0.9 * (results.size / todo.length), `read ${results.size} of ${todo.length} pages`);
    }
  };
  await Promise.all((await Promise.all(readers)).map(lane));

  if (o.output === 'text') {
    const text = [...results].sort(([a], [b]) => a - b).map(([i, r]) => `--- page ${i + 1} ---\n${r.text.trim()}`);
    return core.writeText(`${text.join('\n\n')}\n`);
  }
  const layers = [...results].map(([page, r]) => ({ page, pdf: r.pdf as Uint8Array, angle: r.angle }));
  return core.addTextLayers(id, layers, (p: number) => ctx.progress(0.9 + 0.1 * p, 'adding the text layer'));
}
