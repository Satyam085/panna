import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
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
