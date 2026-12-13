import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { downloadResult, loadPdf, openTool, pdfText, processAndWait } from './helpers.ts';

test('phase 3 acceptance: a gujarati scan becomes a searchable pdf', async ({ page }, info) => {
  test.setTimeout(120_000);
  await openTool(page, 'ocr', ['scanned-guj.pdf']);
  await page.getByText('gujarati · ગુજરાતી').click();
  await processAndWait(page); // first use downloads and verifies the ocr pack
  const { bytes } = await downloadResult(page);
  expect((await loadPdf(bytes)).getPageCount()).toBe(1);
  const [text] = await pdfText(bytes); // what pdf.js's find (firefox, panna's own viewer) searches
  for (const word of ['નમસ્તે', 'ગુજરાત', 'પરીક્ષણ', 'અમદાવાદ']) expect(text).toContain(word);
  if (spawnSync('pdftotext', ['-v']).error === undefined) {
    const path = info.outputPath('searchable.pdf');
    writeFileSync(path, bytes);
    expect(spawnSync('pdftotext', [path, '-'], { encoding: 'utf8' }).stdout).toContain('અમદાવાદ શહેર');
  }
});

test('ocr: english scan to a text file @mobile', async ({ page }) => {
  test.setTimeout(120_000);
  await openTool(page, 'ocr', ['scanned-eng.pdf']);
  await page.getByText('text file', { exact: true }).click();
  await processAndWait(page);
  const { file, bytes } = await downloadResult(page);
  expect(file).toBe('scanned-eng-text.txt');
  const text = new TextDecoder().decode(bytes);
  expect(text).toContain('--- page 1 ---');
  expect(text).toMatch(/Invoice number 4471/);
  expect(text).toMatch(/Total due: 12,480 rupees/);
});

test('ocr: pages that already have text are skipped', async ({ page }) => {
  await openTool(page, 'ocr', ['simple.pdf']);
  await page.getByRole('button', { name: /^process/ }).click();
  await expect(page.getByText(/every page already has text/)).toBeVisible();
});

test('phase 3 acceptance: compare highlights a one-word change', async ({ page }, info) => {
  const make = async (word: string) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const [i, line] of ['first page stays exactly the same', `the quick ${word} fox jumps over the lazy dog`].entries()) {
      doc.addPage([595, 842]).drawText(line, { x: 72, y: 760 - i * 40, size: 18, font });
    }
    const path = info.outputPath(`${word}.pdf`);
    writeFileSync(path, await doc.save());
    return path;
  };
  const [before, after] = [await make('brown'), await make('red')];
  await openTool(page, 'compare');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  await (await chooser).setFiles([before, after]);
  await expect(page.getByText('1 change: 1 word out, 1 in.')).toBeVisible();
  const change = page.locator('.pn-change');
  await expect(change).toHaveCount(1);
  await expect(change.locator('del')).toHaveText('brown');
  await expect(change.locator('ins')).toHaveText('red');
  // one red box on the old page 2, one green on the new page 2, none on page 1
  await expect(page.locator('.pn-mark[data-kind="-"]')).toHaveCount(1);
  await expect(page.locator('.pn-mark[data-kind="+"]')).toHaveCount(1);
  const box = await page.locator('.pn-mark[data-kind="+"]').boundingBox();
  const pg = await page.locator('#cmp-1').locator('xpath=following-sibling::div[1]').boundingBox();
  expect(box && pg && box.y > pg.y && box.y < pg.y + pg.height * 0.2).toBe(true); // sits on the second page's first line

  await page.getByText('show pixel differences').click();
  await expect(page.locator('.pn-pixdiff[src]').first()).toBeAttached();

  await processAndWait(page);
  const { file, bytes } = await downloadResult(page, /download all|^download/);
  expect(file).toMatch(/\.zip$|\.pdf$/);
  expect(bytes.length).toBeGreaterThan(500);
});

test('scan: a photo of a page on a desk becomes a straight, searchable pdf page', async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.setContent(`<body style="margin:0;background:#3b2e25;width:1200px;height:900px;display:grid;place-items:center">
    <div style="width:520px;height:735px;background:#f7f5ef;transform:rotate(-7deg);padding:70px 50px;box-sizing:border-box;font:600 40px/1.7 sans-serif;color:#222">
    <div>Invoice number 4471</div><div>Total due: 12,480</div></div></body>`);
  const photo = info.outputPath('desk.jpg');
  writeFileSync(photo, await page.screenshot({ type: 'jpeg', quality: 90 }));

  await openTool(page, 'scan');
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('pick photos').click();
  await (await chooser).setFiles(photo);
  await expect(page.getByRole('img', { name: 'page 1' })).toBeVisible();
  await page.getByText('make it searchable (ocr)').click();
  await processAndWait(page);
  const { file, bytes } = await downloadResult(page);
  expect(file).toMatch(/^scan-.*\.pdf$/);
  writeFileSync(info.outputPath('scanned.pdf'), bytes);
  const doc = await loadPdf(bytes);
  expect(doc.getPageCount()).toBe(1);
  const { width, height } = doc.getPage(0).getSize();
  expect(Math.abs(height / width - 735 / 520)).toBeLessThan(0.05); // the sheet, squared up, not the desk
  expect(Math.round(Math.max(width, height))).toBe(842); // a4 long side
  const [text] = await pdfText(bytes);
  expect(text?.replace(/\s+/g, ' ')).toContain('Invoice number 4471'); // word by word layer: spacing is the viewer's
});

test('edit: english, gujarati and ₹ text, shapes, highlight and whiteout @mobile', async ({ page }, info) => {
  await openTool(page, 'edit', ['simple.pdf']);
  await page.getByRole('button', { name: '+ text' }).click();
  await page.getByLabel('text', { exact: true }).fill('hello નમસ્તે ₹12');
  for (const k of ['highlight', 'whiteout', 'box', 'circle', 'line']) await page.getByRole('button', { name: `+ ${k}` }).click();
  await expect(page.getByText(/6 things on 1 page/)).toBeVisible();
  await processAndWait(page);
  const { bytes } = await downloadResult(page);
  const [text] = await pdfText(bytes);
  expect(text).toContain('hello');
  expect(text).toContain('નમસ્તે');
  if (spawnSync('pdffonts', ['-v']).error === undefined) {
    const path = info.outputPath('edited.pdf');
    writeFileSync(path, bytes);
    expect(spawnSync('pdffonts', [path], { encoding: 'utf8' }).stdout).toMatch(/NotoSansGujarati/);
  }
});
