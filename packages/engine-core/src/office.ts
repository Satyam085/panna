// pdf → word / excel (beta). pdf.js text positions become lines; wide gaps split a line into cells.
// Word gets paragraphs (headings by size, tab stops for table rows); excel gets a sheet per page with
// columns from overlapping cell spans. Written as minimal OOXML and zipped with fflate.
// ponytail: reading order is top-to-bottom per page, so two-column layouts interleave. Fine for a beta.
import { strToU8, zipSync } from 'fflate';
import { openDoc } from './io.ts';
import { pdfjs } from './pdfjs.ts';

/** A run of text, in points from the page's top-left; y is the baseline. */
export interface Piece {
  x: number;
  y: number;
  w: number;
  size: number;
  text: string;
}
export interface Cell {
  x: number;
  right: number;
  text: string;
}
export interface Line {
  y: number;
  size: number;
  cells: Cell[];
}
export interface PageText {
  width: number;
  height: number;
  lines: Line[];
}

interface Para {
  text: string;
  size: number;
  heading: boolean;
  lastY: number;
  short: boolean;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

/** Pieces on one baseline form a line; a gap wider than about one character height starts a new cell. */
export function toLines(pieces: Piece[]): Line[] {
  const rows: Piece[][] = [];
  for (const p of [...pieces].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && Math.abs(p.y - first.y) < Math.max(p.size, first.size) * 0.5) row.push(p);
    else rows.push([p]);
  }
  return rows.flatMap((row) => {
    row.sort((a, b) => a.x - b.x);
    const size = Math.max(...row.map((p) => p.size));
    const cells: Cell[] = [];
    for (const p of row) {
      const cell = cells.at(-1);
      const gap = cell ? p.x - cell.right : Number.POSITIVE_INFINITY;
      if (cell && gap < size) {
        const space = gap > size * 0.12 && !/\s$/.test(cell.text) && !/^\s/.test(p.text) ? ' ' : '';
        cell.text += space + p.text;
        cell.right = Math.max(cell.right, p.x + p.w);
      } else cells.push({ x: p.x, right: p.x + p.w, text: p.text });
    }
    const kept = cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })).filter((c) => c.text);
    return kept.length ? [{ y: row[0]?.y ?? 0, size, cells: kept }] : [];
  });
}

export async function pageTexts(id: string, progress?: (p: number) => void): Promise<PageText[]> {
  const doc = await openDoc(id);
  const pages: PageText[] = [];
  for (let i = 0; i < doc.numPages; i++) {
    progress?.(i / doc.numPages);
    const page = await doc.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const pieces: Piece[] = [];
    for (const it of (await page.getTextContent()).items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const [, , c = 0, d = 0, e = 0, f = 0] = pdfjs.Util.transform(vp.transform, it.transform) as number[];
      const size = Math.hypot(c, d) || 1;
      pieces.push({ x: e, y: f, w: it.width || it.str.length * size * 0.5, size, text: it.str });
    }
    pages.push({ width: vp.width, height: vp.height, lines: toLines(pieces) });
    page.cleanup();
  }
  return pages;
}

const xml = (s: string) =>
  s
    // biome-ignore lint/suspicious/noControlCharactersInRegex: characters XML 1.0 can't hold
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"]/g, (c) => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' } as Record<string, string>)[c]};`);
const twips = (pt: number) => Math.round(pt * 20);
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(HEAD + v)])), { level: 6 });
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';

export function docx(pages: PageText[]): Uint8Array {
  const all = pages.flatMap((p) => p.lines);
  const body = median(all.flatMap((l) => l.cells.map(() => l.size))) || 11;
  const left = Math.min(...all.map((l) => l.cells[0]?.x ?? 72), 72);
  const run = (text: string, size: number, bold: boolean) => {
    const sz = Math.max(16, Math.min(144, Math.round(size * 2)));
    return `<w:r><w:rPr>${bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
  };
  const para = (p: Para) => `<w:p><w:pPr><w:spacing w:after="${p.heading ? 160 : 120}"/></w:pPr>${run(p.text, p.size, p.heading)}</w:p>`;
  // a table-ish row: one paragraph, each cell at its own tab stop
  const row = (line: Line, heading: boolean) => {
    const tabs = line.cells
      .slice(1)
      .map((c) => `<w:tab w:val="left" w:pos="${twips(Math.max(0, c.x - left))}"/>`)
      .join('');
    const runs = line.cells.map((c, k) => (k ? '<w:r><w:tab/></w:r>' : '') + run(c.text, line.size, heading)).join('');
    return `<w:p><w:pPr><w:tabs>${tabs}</w:tabs><w:spacing w:after="0"/></w:pPr>${runs}</w:p>`;
  };
  const out: string[] = [];
  for (const [pi, page] of pages.entries()) {
    if (pi > 0) out.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    // the text block's edges, from plain lines only (a table may stick out further)
    const plain = page.lines.flatMap((l) => (l.cells.length === 1 && l.cells[0] ? [l.cells[0]] : []));
    const right = Math.max(...plain.map((c) => c.right));
    const blockLeft = Math.min(...plain.map((c) => c.x));
    let open: Para | null = null;
    for (const line of page.lines) {
      const heading = line.size >= body * 1.2;
      const cell = line.cells[0];
      if (line.cells.length > 1 || !cell) {
        if (open) out.push(para(open));
        open = null;
        out.push(row(line, heading));
        continue;
      }
      // a line that stops well short of the right edge ends its paragraph; an indented one starts one
      const short = cell.right < right - body * 5;
      if (
        open &&
        cell.x <= blockLeft + body &&
        !heading &&
        !open.heading &&
        !open.short &&
        Math.abs(line.size - open.size) < 0.6 &&
        line.y - open.lastY <= open.size * 1.7
      ) {
        open.text =
          /\p{L}-$/u.test(open.text) && /^\p{Ll}/u.test(cell.text) ? open.text.slice(0, -1) + cell.text : `${open.text} ${cell.text}`;
        open.lastY = line.y;
        open.short = short;
      } else {
        if (open) out.push(para(open));
        open = { text: cell.text, size: line.size, heading, lastY: line.y, short };
      }
    }
    if (open) out.push(para(open));
  }
  const first = pages[0] ?? { width: 595, height: 842 };
  const margin = twips(left);
  return zip({
    '[Content_Types].xml': `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${out.join('')}<w:sectPr><w:pgSz w:w="${twips(first.width)}" w:h="${twips(first.height)}"/><w:pgMar w:top="1134" w:right="${margin}" w:bottom="1134" w:left="${margin}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });
}

/** Column index for each cell of each line: cells of multi-cell rows that overlap sideways share a column. */
export function columns(lines: Line[]): number[][] {
  const spans = lines
    .filter((l) => l.cells.length > 1)
    .flatMap((l) => l.cells.map((c) => [c.x, c.right] as [number, number]))
    .sort((a, b) => a[0] - b[0]);
  const bands: [number, number][] = [];
  for (const [x, r] of spans) {
    const band = bands.at(-1);
    if (band && x <= band[1]) band[1] = Math.max(band[1], r);
    else bands.push([x, r]);
  }
  return lines.map((l) => {
    if (l.cells.length === 1) return [0];
    let prev = -1;
    return l.cells.map((c) => {
      const mid = (c.x + c.right) / 2;
      let k = bands.findIndex(([x, r]) => mid >= x && mid <= r);
      if (k < 0) k = bands.filter(([x]) => x <= mid).length - 1;
      prev = Math.max(prev + 1, k);
      return prev;
    });
  });
}

const colName = (n: number): string => (n < 26 ? String.fromCharCode(65 + n) : colName(Math.floor(n / 26) - 1) + colName(n % 26));
const NUMBER = /^-?(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?$/;

export function xlsx(pages: PageText[]): Uint8Array {
  const sheets = pages.map((page) => {
    const cols = columns(page.lines);
    const widths: number[] = [];
    const rows = page.lines.map((line, r) => {
      const cells = line.cells.map((c, k) => {
        const col = cols[r]?.[k] ?? k;
        widths[col] = Math.max(widths[col] ?? 0, c.text.length);
        const ref = `${colName(col)}${r + 1}`;
        return NUMBER.test(c.text)
          ? `<c r="${ref}"><v>${Number(c.text.replace(/,/g, ''))}</v></c>`
          : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(c.text)}</t></is></c>`;
      });
      return `<row r="${r + 1}">${cells.join('')}</row>`;
    });
    const colXml = widths.length
      ? `<cols>${Array.from(widths, (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(8, Math.min(60, (w ?? 0) + 2))}" customWidth="1"/>`).join('')}</cols>`
      : '';
    return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${colXml}<sheetData>${rows.join('')}</sheetData></worksheet>`;
  });
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((_, i) => `<sheet name="page ${i + 1}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  };
  for (const [i, s] of sheets.entries()) files[`xl/worksheets/sheet${i + 1}.xml`] = s;
  return zip(files);
}
