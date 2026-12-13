// One end-to-end task per Phase 1 tool, checking the actual output file.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PDFDict, PDFName } from 'pdf-lib';
import { corpus, downloadResult, loadPdf, openTool, pdfText, processAndWait, unzip } from './helpers.ts';

test('merge: two files, bookmarks per file @mobile', async ({ page }) => {
  await openTool(page, 'merge', ['merge-a.pdf', 'merge-b.pdf']);
  await processAndWait(page);
  const { bytes } = await downloadResult(page);
  const doc = await loadPdf(bytes);
  expect(doc.getPageCount()).toBe(5);
  const outlines = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict);
  expect(outlines.lookup(PDFName.of('Count'))?.toString()).toBe('2');
});

test('merge: per-file page range', async ({ page }) => {
  await openTool(page, 'merge', ['merge-a.pdf', 'merge-b.pdf']);
  await page.getByLabel('pages (blank = all)').nth(1).fill('2-3');
  await processAndWait(page);
  expect((await loadPdf((await downloadResult(page)).bytes)).getPageCount()).toBe(4);
});

test('split: by ranges into separate files', async ({ page }) => {
  await openTool(page, 'split', ['simple.pdf']);
  await page.getByLabel(/ranges, one file each/).fill('1,2-3');
  await processAndWait(page);
  await expect(page.getByText('simple_1.pdf')).toBeVisible();
  await expect(page.getByText('simple_2-3.pdf')).toBeVisible();
  const { bytes, file } = await downloadResult(page, /download all/);
  expect(file).toMatch(/\.zip$/);
  const files = unzip(bytes);
  expect(Object.keys(files).sort()).toEqual(['simple_1.pdf', 'simple_2-3.pdf']);
  expect((await loadPdf(files['simple_2-3.pdf'] as Uint8Array)).getPageCount()).toBe(2);
});

test('organize: delete, rotate and duplicate with the keyboard', async ({ page }) => {
  await openTool(page, 'organize', ['simple.pdf']);
  const grid = page.getByRole('group', { name: /pages\. drag to reorder/ });
  await grid.getByRole('button', { name: /^page 1/ }).click();
  await page.keyboard.press('Delete');
  await expect(page.getByText(/2 pages · 0 selected|2\s+pages/).first()).toBeVisible();
  await grid.getByRole('button', { name: /^page 1/ }).click();
  await page.keyboard.press('r');
  await page.keyboard.press('Control+d');
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  expect(doc.getPageCount()).toBe(3);
  expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 90, 0]);
  const text = await pdfText(await doc.save());
  expect(text[0]).toContain('page 2');
  expect(text[2]).toContain('page 3');
});

test('organize: undo restores a deleted page', async ({ page }) => {
  await openTool(page, 'organize', ['simple.pdf']);
  const grid = page.getByRole('group', { name: /pages\. drag to reorder/ });
  await grid.getByRole('button', { name: /^page 2/ }).click();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'undo' }).click();
  await processAndWait(page);
  expect((await loadPdf((await downloadResult(page)).bytes)).getPageCount()).toBe(3);
});

test('rotate: odd pages by 180', async ({ page }) => {
  await openTool(page, 'rotate', ['simple.pdf']);
  await page.getByText('180°', { exact: true }).click();
  await page.getByText('odd', { exact: true }).click();
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([180, 0, 180]);
});

test('crop: trim 10% off the top sets the crop box', async ({ page }) => {
  await openTool(page, 'crop', ['simple.pdf']);
  for (const side of ['top', 'bottom', 'left', 'right']) await page.getByLabel(`trim ${side} %`).fill('0');
  await page.getByLabel('trim top %').fill('10');
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  const box = doc.getPage(0).getCropBox();
  expect(box.height).toBeCloseTo(841.89 * 0.9, 0);
  expect(box.y).toBeCloseTo(0, 0);
  expect(doc.getPage(0).getMediaBox().height).toBeCloseTo(841.89, 0);
});

test('images to pdf: jpg (with exif rotation), png, webp @mobile', async ({ page }) => {
  await openTool(page, 'img-to-pdf', ['photo.jpg', 'photo-rot6.jpg', 'photo.png', 'photo.webp']);
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  expect(doc.getPageCount()).toBe(4);
  const [a, b] = doc.getPages().map((p) => p.getSize());
  expect(a?.width).toBeGreaterThan(a?.height ?? 0); // 800×600 photo → landscape page
  expect(b?.height).toBeGreaterThan(b?.width ?? 0); // orientation 6: upright it is portrait
});

test('pdf to images: every page as png in a zip', async ({ page }) => {
  await openTool(page, 'pdf-to-img', ['simple.pdf']);
  await processAndWait(page);
  const { bytes } = await downloadResult(page);
  const files = unzip(bytes);
  expect(Object.keys(files).sort()).toEqual(['simple-1.png', 'simple-2.png', 'simple-3.png']);
  const png = files['simple-1.png'] as Uint8Array;
  expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  // 150 dpi A4 is 1240 px wide
  const width = new DataView(png.buffer, png.byteOffset).getUint32(16);
  expect(width).toBeGreaterThanOrEqual(1239);
});

test('extract images: the jpeg comes out byte-for-byte', async ({ page }) => {
  await openTool(page, 'extract-images', ['images.pdf']);
  await processAndWait(page);
  const files = unzip((await downloadResult(page)).bytes);
  const names = Object.keys(files).sort();
  expect(names).toHaveLength(2);
  const jpg = names.find((n) => n.endsWith('.jpg')) as string;
  expect(Buffer.from(files[jpg] as Uint8Array).equals(readFileSync(corpus('photo.jpg')[0] as string))).toBe(true);
  expect(names.some((n) => n.endsWith('.png'))).toBe(true);
});

test('watermark: text on every page', async ({ page }) => {
  await openTool(page, 'watermark', ['simple.pdf']);
  await page.getByRole('textbox', { name: 'text' }).fill('draft copy');
  await processAndWait(page);
  const text = await pdfText((await downloadResult(page)).bytes);
  expect(text.every((t) => t.includes('draft copy'))).toBe(true);
});

test('page numbers: "page n of total", skipping the cover', async ({ page }) => {
  await openTool(page, 'page-numbers', ['simple.pdf']);
  await page.getByText('skip the first page (cover)').click();
  await processAndWait(page);
  const text = await pdfText((await downloadResult(page)).bytes);
  expect(text[0]).not.toContain('page 1 of');
  expect(text[1]).toContain('page 1 of 2');
  expect(text[2]).toContain('page 2 of 2');
});

test('sign: typed signature + date placed on page 1 @mobile', async ({ page }) => {
  await openTool(page, 'sign', ['simple.pdf']);
  await page.getByRole('button', { name: 'new signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'new signature' });
  await dialog.getByText('type', { exact: true }).click();
  await dialog.getByRole('textbox', { name: 'your name' }).fill('asha patel');
  await dialog.getByRole('button', { name: 'save signature' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'add today’s date' }).click();
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  const xobjects = doc.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
  expect(xobjects?.keys().length).toBeGreaterThanOrEqual(1);
  const text = await pdfText(await doc.save());
  expect(text[0]).toContain(String(new Date().getFullYear()));
});

test('metadata: edit the title', async ({ page }) => {
  await openTool(page, 'metadata', ['js-attach.pdf']);
  await expect(page.getByLabel('title')).toHaveValue('scripted doc');
  await page.getByLabel('title').fill('quarterly report');
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  expect(doc.getTitle()).toBe('quarterly report');
  expect(doc.getAuthor()).toBe('secret author');
});

test('scrub: document info, xmp and javascript are gone', async ({ page }) => {
  await openTool(page, 'scrub', ['js-attach.pdf']);
  await expect(page.getByText('secret author')).toBeVisible();
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  expect(doc.getAuthor()).toBeUndefined();
  expect(doc.getCreator()).toBeUndefined();
  expect(doc.catalog.has(PDFName.of('Metadata'))).toBe(false);
  expect(doc.catalog.has(PDFName.of('OpenAction'))).toBe(false);
  const names = doc.catalog.lookup(PDFName.of('Names'), PDFDict);
  expect(names.has(PDFName.of('JavaScript'))).toBe(false);
  expect(names.has(PDFName.of('EmbeddedFiles'))).toBe(true); // attachments are content: kept
});

test('forms: fill a field, export json, flatten', async ({ page }) => {
  await openTool(page, 'forms', ['form.pdf']);
  await expect(page.getByLabel('applicant name')).toHaveValue('asha patel');
  await page.getByLabel('applicant city').fill('surat');
  await processAndWait(page);
  const filled = await loadPdf((await downloadResult(page)).bytes);
  expect(filled.getForm().getTextField('applicant.city').getText()).toBe('surat');
  expect(filled.getForm().getCheckBox('agree').isChecked()).toBe(true);

  await page.getByRole('button', { name: 'start over' }).click();
  await page.getByText('flatten (fields become plain page content)').click();
  await processAndWait(page);
  const flat = await loadPdf((await downloadResult(page)).bytes);
  expect(flat.getForm().getFields()).toHaveLength(0);
  expect((await pdfText(await flat.save()))[0]).toContain('surat');
});

test('forms: xfa forms get a clear message', async ({ page }) => {
  await openTool(page, 'forms', ['xfa.pdf']);
  await expect(page.getByText('this is an xfa form')).toBeVisible();
  await expect(page.getByRole('button', { name: 'process' })).toBeDisabled();
});

test('continue with another tool: merge → page numbers keeps the merged file', async ({ page }) => {
  await openTool(page, 'merge', ['merge-a.pdf', 'merge-b.pdf']);
  await processAndWait(page);
  await page.getByRole('region', { name: 'continue with another tool' }).getByRole('link', { name: 'page numbers', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'page numbers' })).toBeVisible();
  await processAndWait(page);
  const text = await pdfText((await downloadResult(page)).bytes);
  expect(text).toHaveLength(5);
  expect(text[4]).toContain('page 5 of 5');
});

test('long jobs can be cancelled and the tool stays usable', async ({ page }) => {
  await openTool(page, 'pdf-to-img', ['long-520.pdf']);
  await page.getByRole('button', { name: 'process' }).click();
  const cancel = page.getByRole('button', { name: 'cancel' });
  await expect(cancel).toBeVisible();
  await cancel.click();
  await expect(page.getByText('cancelled', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'process' })).toBeEnabled();
  // the worker was terminated; the next run starts a fresh one
  await page.getByText('range', { exact: true }).click();
  await page.getByRole('textbox', { name: /pages/ }).fill('1-2');
  await processAndWait(page);
  expect(Object.keys(unzip((await downloadResult(page)).bytes))).toHaveLength(2);
});
