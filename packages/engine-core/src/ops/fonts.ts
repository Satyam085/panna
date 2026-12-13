// Text in any of panna's scripts: latin runs use the pdf standard fonts; gujarati and devanagari
// runs embed a subset of Noto Sans (OFL), shaped by fontkit. Both load only when such text appears.
import devanagari from '@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff?url';
import gujarati from '@fontsource/noto-sans-gujarati/files/noto-sans-gujarati-gujarati-400-normal.woff?url';
import type { PDFDocument, PDFFont } from 'pdf-lib';

const NOTO = { guj: gujarati, deva: devanagari } as const;
export type Script = 'latin' | keyof typeof NOTO;

/** Split text into runs of one script. ₹, danda and zero-width joiners stay with the indic run around them. */
export function scriptRuns(text: string) {
  const out: { script: Script; text: string }[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const last = out.at(-1);
    const neutral = cp === 0x20b9 || cp === 0x200c || cp === 0x200d || cp === 0x0964 || cp === 0x0965;
    const script: Script = neutral
      ? last && last.script !== 'latin'
        ? last.script
        : 'deva'
      : cp >= 0x0a80 && cp <= 0x0aff
        ? 'guj'
        : (cp >= 0x0900 && cp <= 0x097f) || (cp >= 0xa8e0 && cp <= 0xa8ff)
          ? 'deva'
          : 'latin';
    if (last?.script === script) last.text += ch;
    else out.push({ script, text: ch });
  }
  return out;
}

let kit: Promise<{ create(buf: Uint8Array): unknown }> | undefined;
const fontkit = () =>
  (kit ??= Promise.all([
    import('fontkit/core'),
    import('fontkit/formats/WOFFFont'),
    import('fontkit/shapers/DefaultShaper'),
    import('fontkit/shapers/IndicShaper'),
  ]).then(([core, woff, shapers, indic]) => {
    core.registerFormat(woff.WOFFFont);
    shapers.registerShaper(indic.IndicShaper);
    return { create: core.create };
  }));

const embedded = new WeakMap<PDFDocument, Map<Script, Promise<PDFFont>>>();
/** The subset-embedded Noto font for an indic script, once per document. */
export function notoFont(doc: PDFDocument, script: Exclude<Script, 'latin'>) {
  let m = embedded.get(doc);
  if (!m) embedded.set(doc, (m = new Map()));
  let f = m.get(script);
  if (!f) {
    f = (async () => {
      doc.registerFontkit((await fontkit()) as Parameters<PDFDocument['registerFontkit']>[0]);
      const bytes = new Uint8Array(await (await fetch(NOTO[script])).arrayBuffer());
      return doc.embedFont(bytes, { subset: true });
    })();
    m.set(script, f);
  }
  return f;
}
