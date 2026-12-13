import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Download, expect, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const CORPUS = join(import.meta.dirname, '..', 'corpus', 'out');
export const corpus = (...names: string[]) => names.map((n) => join(CORPUS, n));

/** Open a tool and feed it files through its own "pick files" button. */
export async function openTool(page: Page, id: string, files: string[] = []) {
  // the File System Access save dialog can't be driven headless; use the plain download path
  await page.addInitScript(() => {
    (window as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await page.goto(`/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (files.length) {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /pick files/ }).click();
    await (await chooser).setFiles(corpus(...files));
    await expect(page.getByRole('button', { name: /change files?/ })).toBeVisible();
  }
}

export async function processAndWait(page: Page) {
  const btn = page.getByRole('button', { name: 'process' });
  await expect(btn).toBeEnabled();
  await btn.click();
  await expect(page.getByRole('heading', { name: /^done\./ })).toBeVisible({ timeout: 60_000 });
}

/** Click the main download button; returns the file's bytes. */
export async function downloadResult(
  page: Page,
  name: RegExp = /^download/,
): Promise<{ bytes: Uint8Array; file: string; download: Download }> {
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name }).first().click();
  const download = await dl;
  const path = await download.path();
  return { bytes: new Uint8Array(readFileSync(path)), file: download.suggestedFilename(), download };
}

export const loadPdf = (bytes: Uint8Array, password?: string) =>
  PDFDocument.load(bytes, { updateMetadata: false, ...(password ? { password } : {}) });

/** Text of every page, via pdf.js (what a viewer's Ctrl+F would search). */
export async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    out.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  await task.destroy();
  return out;
}

export const unzip = (bytes: Uint8Array) => unzipSync(bytes);
