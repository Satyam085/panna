// Phase 2 tools, each checked on its real output.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { PDFDict, PDFDocument, PDFHexString, PDFName, type PDFRawStream } from 'pdf-lib';
import { CORPUS, downloadResult, loadPdf, openTool, pdfText, processAndWait } from './helpers.ts';

test('protect: aes-256, opens only with the password @mobile', async ({ page }) => {
  await openTool(page, 'protect', ['simple.pdf']);
  await page.getByLabel('password to open it').fill('s3cret!');
  await page.getByLabel('same password again').fill('s3cret!');
  await processAndWait(page);
  const { bytes } = await downloadResult(page);
  await expect(PDFDocument.load(bytes)).rejects.toThrow(/encrypted/i);
  expect((await loadPdf(bytes, 's3cret!')).getPageCount()).toBe(3);
});

test('unlock: right password works, wrong one says so', async ({ page }) => {
  await openTool(page, 'unlock', ['encrypted-aes256.pdf']);
  await page.getByLabel('password').fill('nope');
  await page.getByRole('button', { name: 'process' }).click();
  await expect(page.getByText('wrong password').first()).toBeVisible();
  await page.getByLabel('password').fill('panna-user');
  await processAndWait(page);
  const doc = await PDFDocument.load((await downloadResult(page)).bytes);
  expect(doc.isEncrypted).toBe(false);
  expect(doc.getPageCount()).toBe(2);
});

test('repair: a broken xref comes back as a clean file', async ({ page }) => {
  await openTool(page, 'repair', ['corrupt-xref.pdf']);
  await processAndWait(page);
  const { bytes } = await downloadResult(page);
  expect((await PDFDocument.load(bytes, { throwOnInvalidObject: true })).getPageCount()).toBe(2);
});

test('compress: photos re-encoded, never bigger', async ({ page }, info) => {
  // one big flate-encoded gradient "photo": very compressible as jpeg
  const doc = await PDFDocument.create();
  const pg = doc.addPage([595, 842]);
  const w = 1200;
  const h = 900;
  const px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([(x * 255) / w, (y * 255) / h, ((x + y) * 7) % 256], (y * w + x) * 3);
  const img = doc.context.register(
    doc.context.flateStream(px, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 }),
  );
  pg.node.setXObject(PDFName.of('Im1'), img);
  const path = info.outputPath('photo-flate.pdf');
  writeFileSync(path, await doc.save());
  const before = readFileSync(path).length;

  await openTool(page, 'compress');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  await (await chooser).setFiles(path);
  await page.getByText('strong', { exact: true }).click();
  await processAndWait(page);
  const { bytes } = await downloadResult(page);
  expect(bytes.length).toBeLessThan(before / 2);
  const out = await loadPdf(bytes);
  const xo = out.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
  const stream = out.context.lookup(xo?.get(PDFName.of('Im1'))) as PDFRawStream;
  expect(String(stream.dict.get(PDFName.of('Filter')))).toBe('/DCTDecode');
});

test('remove blank pages: finds the empty one', async ({ page }, info) => {
  const doc = await PDFDocument.create();
  for (const t of ['first', '', 'third']) {
    const p = doc.addPage([595, 842]);
    if (t) p.drawText(`${t} page with some words on it`, { x: 60, y: 760, size: 22 });
  }
  const path = info.outputPath('with-blank.pdf');
  writeFileSync(path, await doc.save());
  await openTool(page, 'remove-blank');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  await (await chooser).setFiles(path);
  await expect(page.getByText(/1 of 3 pages marked/)).toBeVisible();
  await processAndWait(page);
  const text = await pdfText((await downloadResult(page)).bytes);
  expect(text).toHaveLength(2);
  expect(text[1]).toContain('third');
});

test('bates: numbering continues across files', async ({ page }) => {
  await openTool(page, 'bates', ['simple.pdf', 'merge-a.pdf']);
  await processAndWait(page);
  await expect(page.getByText('simple-PANNA000001-PANNA000003.pdf')).toBeVisible();
  const { bytes } = await downloadResult(page, /download all/);
  const { unzipSync } = await import('fflate');
  const files = unzipSync(bytes);
  const second = await pdfText(files['merge-a-PANNA000004-PANNA000005.pdf'] as Uint8Array);
  expect(second[0]).toContain('PANNA000004');
  expect(second[1]).toContain('PANNA000005');
});

test('n-up and booklet', async ({ page }) => {
  await openTool(page, 'nup', ['simple.pdf']);
  await processAndWait(page);
  let doc = await loadPdf((await downloadResult(page)).bytes);
  expect(doc.getPageCount()).toBe(2); // 3 pages, 2 per sheet
  const { width, height } = doc.getPage(0).getSize();
  expect(width).toBeGreaterThan(height);
  expect((await pdfText(await doc.save()))[0]).toMatch(/page 1[\s\S]*page 2/);

  await page.getByRole('button', { name: 'start over' }).click();
  await page.getByText('booklet', { exact: true }).click();
  await processAndWait(page);
  doc = await loadPdf((await downloadResult(page)).bytes);
  expect(doc.getPageCount()).toBe(2); // 3 pages → padded to 4 → one sheet, two sides
  const sides = await pdfText(await doc.save());
  expect(sides[0]).toContain('page 1'); // front: [blank, 1]
  expect(sides[1]).toMatch(/page 2[\s\S]*page 3/); // back: [2, 3]
});

test('bookmarks: add a nested outline', async ({ page }) => {
  await openTool(page, 'bookmarks', ['simple.pdf']);
  await page.getByRole('button', { name: 'add bookmark' }).click();
  await page.getByRole('button', { name: 'add bookmark' }).click();
  await page.getByLabel('title (level 1)').first().fill('chapter one');
  await page.getByRole('button', { name: 'indent' }).nth(1).click();
  await processAndWait(page);
  const doc = await loadPdf((await downloadResult(page)).bytes);
  const outlines = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict);
  const first = outlines.lookup(PDFName.of('First'), PDFDict);
  expect(first.lookup(PDFName.of('Title'), PDFHexString).decodeText()).toBe('chapter one');
  expect(first.has(PDFName.of('First'))).toBe(true); // the second bookmark is nested under it
});

test('inspector: flags scripts and exports a report', async ({ page }) => {
  await openTool(page, 'inspector', ['js-attach.pdf']);
  await expect(page.getByText('secret author')).toBeVisible();
  await processAndWait(page);
  const { bytes, file } = await downloadResult(page);
  expect(file).toBe('js-attach-report.txt');
  const text = new TextDecoder().decode(bytes);
  expect(text).toContain('javascript: yes');
  expect(text).toContain('attachments: yes');
});

test('redact (agpl pack): covered text is removed from the file, the rest stays', async ({ page }) => {
  await openTool(page, 'redact', ['simple.pdf']);
  const layer = page.locator('.pn-redactor');
  await expect(layer.locator('xpath=..').locator('img')).toBeVisible();
  const b = (await layer.boundingBox()) as { x: number; y: number; width: number; height: number };
  // the heading and first line of page 1 sit in the top fifth
  await page.mouse.move(b.x + b.width * 0.03, b.y + b.height * 0.02);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.97, b.y + b.height * 0.2, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText(/1 box on 1 page/)).toBeVisible();
  await processAndWait(page); // first use downloads and verifies the agpl pack
  const text = await pdfText((await downloadResult(page)).bytes);
  expect(text).toHaveLength(3);
  expect(text[0]).not.toContain('panna corpus page 1');
  expect(text[0]).not.toContain('quick brown fox');
  expect(text[1]).toContain('panna corpus page 2');
});

test('phase 2 acceptance: recommended compress cuts the scanned sample by ≥ 60%', async ({ page }) => {
  await openTool(page, 'compress', ['scanned-eng.pdf']);
  await page.getByText('recommended', { exact: true }).click();
  await processAndWait(page);
  const { bytes } = await downloadResult(page);
  const before = readFileSync(join(CORPUS, 'scanned-eng.pdf')).length;
  console.log(`scanned-eng.pdf: ${before} → ${bytes.length} bytes (${Math.round((1 - bytes.length / before) * 100)}% smaller)`);
  expect(bytes.length).toBeLessThanOrEqual(before * 0.4);
  expect((await loadPdf(bytes)).getPageCount()).toBe((await loadPdf(readFileSync(join(CORPUS, 'scanned-eng.pdf')))).getPageCount());
});

test('phase 2 acceptance: protected output carries the chosen permissions (poppler)', async ({ page }, info) => {
  test.skip(spawnSync('pdfinfo', ['-v']).error !== undefined, 'poppler not installed');
  await openTool(page, 'protect', ['simple.pdf']);
  await page.getByLabel('password to open it').fill('s3cret!');
  await page.getByLabel('same password again').fill('s3cret!');
  await processAndWait(page);
  const path = info.outputPath('protected.pdf');
  writeFileSync(path, (await downloadResult(page)).bytes);
  const out = spawnSync('pdfinfo', ['-upw', 's3cret!', path], { encoding: 'utf8' }).stdout;
  expect(out).toMatch(/Encrypted:\s+yes \(print:yes copy:no change:no addNotes:no algorithm:AES-256\)/);
  expect(spawnSync('pdfinfo', [path], { encoding: 'utf8' }).stderr).toMatch(/Incorrect password/);
});

test('phase 2 acceptance: redacted text is gone for poppler too', async ({ page }, info) => {
  test.skip(spawnSync('pdftotext', ['-v']).error !== undefined, 'poppler not installed');
  await openTool(page, 'redact', ['simple.pdf']);
  await page.getByRole('button', { name: 'whole page' }).click();
  await processAndWait(page);
  const path = info.outputPath('redacted.pdf');
  writeFileSync(path, (await downloadResult(page)).bytes);
  const text = spawnSync('pdftotext', ['-f', '1', '-l', '1', path, '-'], { encoding: 'utf8' }).stdout;
  expect(text.trim()).toBe('');
  expect(spawnSync('pdftotext', ['-f', '2', '-l', '2', path, '-'], { encoding: 'utf8' }).stdout).toContain('panna corpus page 2');
});

test.describe('redact without the agpl pack', () => {
  test.use({ serviceWorkers: 'block' }); // so page.route sees the pack download
  test('falls back to flattening the redacted pages, and says so', async ({ page }) => {
    await page.route(/\/engines\/agpl\//, (r) => r.abort());
    await openTool(page, 'redact', ['simple.pdf']);
    await page.getByRole('button', { name: 'whole page' }).click();
    await processAndWait(page);
    await expect(page.getByText('redacted pages were flattened to pictures')).toBeVisible();
    const text = await pdfText((await downloadResult(page)).bytes);
    expect(text).toHaveLength(3);
    expect(text[0]?.trim()).toBe('');
    expect(text[1]).toContain('panna corpus page 2');
  });
});
