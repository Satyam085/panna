import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { columns, docx, type Piece, toLines, xlsx } from '../../packages/engine-core/src/office.ts';

const piece = (x: number, y: number, text: string, size = 10, w = text.length * size * 0.5): Piece => ({ x, y, w, size, text });
const part = (zip: Uint8Array, name: string) => strFromU8(unzipSync(zip)[name] ?? new Uint8Array());

const table = toLines([
  piece(72, 100, 'Item'),
  piece(300, 100, 'Price'),
  piece(72, 115, 'Tea'),
  piece(310, 115, '40'),
  piece(72, 130, 'Coffee beans'),
  piece(295, 130, '12,480'),
  piece(72, 160, 'A paragraph line that runs wide across the page'),
]);

describe('pdf to office', () => {
  it('joins pieces on one baseline and splits them at wide gaps', () => {
    const lines = toLines([piece(200, 100, 'Qty'), piece(72, 100.5, 'Item'), piece(95, 100, 'name'), piece(72, 120, 'next line')]);
    expect(lines.map((l) => l.cells.map((c) => c.text))).toEqual([['Item name', 'Qty'], ['next line']]);
  });
  it('puts right-aligned numbers in one column', () => expect(columns(table)).toEqual([[0, 1], [0, 1], [0, 1], [0]]));
  it('writes numbers as numbers and text as text, a sheet per page', () => {
    const zip = xlsx([{ width: 595, height: 842, lines: table }]);
    const sheet = part(zip, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="B3"><v>12480</v></c>');
    expect(sheet).toContain('<c r="A1" t="inlineStr"><is><t xml:space="preserve">Item</t></is></c>');
    expect(part(zip, 'xl/workbook.xml')).toContain('name="page 1"');
  });
  it('rebuilds headings, paragraphs and page breaks for word, escaping text', () => {
    const body = 'This is the first line of a paragraph and it runs right across the page so';
    const page1 = toLines([
      piece(72, 80, 'Report & <summary>', 20),
      piece(72, 110, body, 10, 450),
      piece(72, 122, 'it continues here.', 10, 80),
      piece(72, 150, 'A new paragraph.', 10, 80),
    ]);
    const xml = part(
      docx([
        { width: 595, height: 842, lines: page1 },
        { width: 595, height: 842, lines: toLines([piece(72, 80, 'Second page')]) },
      ]),
      'word/document.xml',
    );
    expect(xml).toMatch(/<w:b\/>.*Report &amp; &lt;summary&gt;/);
    expect(xml).toContain(`${body} it continues here.</w:t>`);
    expect(xml).toContain('>A new paragraph.</w:t>');
    expect(xml).toContain('<w:br w:type="page"/>');
    expect(xml).toContain('Second page');
  });
});
