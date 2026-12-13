// Plan §8 performance budgets, measured against the production build.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { openTool } from './helpers.ts';

const DIST = join(import.meta.dirname, '../../apps/web/dist');

test('initial JS is at most 250 KB gzipped', () => {
  const html = readFileSync(join(DIST, 'index.html'), 'utf8');
  const urls = [...html.matchAll(/<(?:script[^>]+src|link[^>]+rel="modulepreload"[^>]+href)="\/([^"]+\.js)"/g)].map((m) => m[1] as string);
  expect(urls.length).toBeGreaterThan(0);
  const kb = urls.reduce((n, u) => n + gzipSync(readFileSync(join(DIST, u))).length, 0) / 1024;
  console.log(`initial js: ${kb.toFixed(1)} KB gzip`);
  expect(kb).toBeLessThanOrEqual(250);
});

test('home LCP under 2 s', async ({ page }) => {
  await page.goto('/');
  const lcp = await page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        new PerformanceObserver((l) => resolve(l.getEntries().at(-1)?.startTime ?? 0)).observe({
          type: 'largest-contentful-paint',
          buffered: true,
        }),
      ),
  );
  console.log(`lcp: ${lcp.toFixed(0)} ms`);
  expect(lcp).toBeLessThan(2000);
});

test('520-page grid: first 20 thumbnails under 1 s, scrolling without long tasks', async ({ page }) => {
  await openTool(page, 'organize');
  await page.evaluate(() => {
    const w = window as unknown as { longTasks: number[] };
    w.longTasks = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.longTasks.push(e.duration);
    }).observe({ type: 'longtask' });
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  const fc = await chooser;
  const t0 = Date.now(); // user-perceived: from picking the file (includes adding it to the workspace)
  await fc.setFiles(join(import.meta.dirname, '../corpus/out/long-520.pdf'));
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll<HTMLImageElement>('.pn-pages .pn-thumb img')].filter((i) => i.complete && i.naturalWidth).length >= 20,
    null,
    { polling: 'raf' },
  );
  const ms = Date.now() - t0;
  console.log(`first 20 thumbs: ${ms} ms after picking the file`);
  expect(ms).toBeLessThan(1000);
  await page.evaluate(() => {
    (window as unknown as { longTasks: number[] }).longTasks = [];
  });
  for (let i = 0; i < 20; i++) {
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  console.log(`long tasks while scrolling: ${JSON.stringify(long.map(Math.round))}`);
  expect(long).toEqual([]);
});

test('merge 10 × 10 MB in under 3 s', async ({ page }, info) => {
  const files: string[] = [];
  for (let i = 0; i < 10; i++) {
    const doc = await PDFDocument.create();
    const pg = doc.addPage([595, 842]);
    pg.drawText(`file ${i + 1}`, { x: 50, y: 780, size: 24 });
    // ~10 MB of incompressible image data hung off the page's resources
    const data = new Uint8Array(10 * 1024 * 1024);
    for (let o = 0; o < data.length; o += 65536) crypto.getRandomValues(data.subarray(o, o + 65536));
    const img = doc.context.register(
      doc.context.stream(data, {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 1870,
        Height: 1870,
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: 8,
      }),
    );
    pg.node.setXObject(PDFName.of('Noise'), img);
    const path = info.outputPath(`big-${i}.pdf`);
    writeFileSync(path, await doc.save({ useObjectStreams: false }));
    files.push(path);
  }
  await openTool(page, 'merge');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  await (await chooser).setFiles(files);
  await expect(page.getByRole('button', { name: 'process' })).toBeEnabled({ timeout: 60_000 });
  const t0 = Date.now();
  await page.getByRole('button', { name: 'process' }).click();
  await expect(page.getByRole('heading', { name: /^done\./ })).toBeVisible({ timeout: 60_000 });
  const ms = Date.now() - t0;
  console.log(`merge 10×10 MB: ${ms} ms`);
  expect(ms).toBeLessThan(3000);
});
