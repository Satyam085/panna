// Phase 4 acceptance: a saved workflow runs on 20 files unattended; a shared pdf opens in panna.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { corpus, downloadResult, openTool, pdfText, processAndWait, unzip } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

test('phase 4 acceptance: a saved workflow runs on 20 files unattended', async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.goto('/workflows');
  await page.getByRole('link', { name: 'send safely' }).click();
  await page.getByRole('button', { name: 'save a copy' }).click();
  await expect(page.getByText('saved as your own copy')).toBeVisible();
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);
  await page.reload(); // what was saved, not what is on screen
  await expect(page.getByRole('heading', { name: 'send safely', level: 1 })).toBeVisible();

  const pdf = readFileSync(corpus('simple.pdf')[0] as string);
  const files = Array.from({ length: 20 }, (_, i) => ({
    name: `doc-${String(i + 1).padStart(2, '0')}.pdf`,
    mimeType: 'application/pdf',
    buffer: pdf,
  }));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  await (await chooser).setFiles(files);
  await page.getByLabel('password for step 3 · protect').fill('panna-20');
  await page.getByLabel('type it again').fill('panna-20');
  await page.getByRole('button', { name: 'run on 20 files' }).click();

  await expect(page.getByRole('heading', { name: /^done\. 20 files$/ })).toBeVisible({ timeout: 150_000 });
  await expect(page.locator('.pn-job .np-tag', { hasText: 'done' })).toHaveCount(20);
  await expect(page.getByText('→ doc-07_safe.pdf')).toBeVisible();

  const { bytes, file } = await downloadResult(page, /download all/);
  expect(file).toMatch(/^send-safely-\d{4}-\d{2}-\d{2}\.zip$/);
  const out = unzip(bytes);
  expect(Object.keys(out).sort()).toEqual(files.map((f) => f.name.replace('.pdf', '_safe.pdf')));
  if (spawnSync('pdfinfo', ['-v']).error === undefined) {
    const path = info.outputPath('doc-01_safe.pdf');
    writeFileSync(path, out['doc-01_safe.pdf'] as Uint8Array);
    const locked = spawnSync('pdfinfo', [path], { encoding: 'utf8' });
    expect(locked.stdout + locked.stderr).toMatch(/Incorrect password/);
    expect(spawnSync('pdfinfo', ['-upw', 'panna-20', path], { encoding: 'utf8' }).stdout).toMatch(/AES-256/);
  }
  // nothing from the steps in between was left behind in storage
  const kept = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('files');
    let n = 0;
    for await (const _ of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) n++;
    return n;
  });
  expect(kept).toBe(40); // 20 inputs + 20 results
});

test('workflow builder: steps in the wrong order are refused, then it runs', async ({ page }) => {
  await page.goto('/workflows/new');
  const add = page.getByLabel('add a step');
  await add.selectOption('protect');
  await add.selectOption('compress');
  await expect(page.getByRole('alert')).toHaveText(/protect has to be the last step/);
  await expect(page.getByRole('button', { name: 'save workflow' })).toBeDisabled();
  await page.getByRole('button', { name: 'move compress up' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'remove protect' }).click();
  await add.selectOption('page-numbers');
  await page.getByRole('button', { name: 'save workflow' }).click();
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  await (await chooser).setFiles(corpus('simple.pdf'));
  await page.getByRole('button', { name: 'run on 1 file' }).click();
  await expect(page.getByRole('heading', { name: /^done\. 1 file$/ })).toBeVisible({ timeout: 60_000 });
  const { bytes, file } = await downloadResult(page, /^download$/);
  expect(file).toBe('simple_page-numbers.pdf');
  const text = await pdfText(bytes);
  expect(text[0]).toMatch(/\b1\b/);
});

test('scan cleanup preset: searchable and smaller, blank pages found on their own', async ({ page }, info) => {
  test.setTimeout(120_000);
  const doc = await PDFDocument.create();
  for (const t of ['first', '', 'third']) {
    const p = doc.addPage([595, 842]);
    if (t) p.drawText(`${t} page with some words on it`, { x: 60, y: 760, size: 22 });
  }
  const withBlank = info.outputPath('blank-pages.pdf');
  writeFileSync(withBlank, await doc.save());
  await page.goto('/workflows/preset-scan-cleanup');
  await page.getByLabel('add a step').selectOption('remove-blank');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /pick files/ }).click();
  await (await chooser).setFiles([...corpus('scanned-eng.pdf'), withBlank]);
  await page.getByRole('button', { name: 'run on 2 files' }).click();
  await expect(page.getByRole('heading', { name: /^done\. 2 files$/ })).toBeVisible({ timeout: 100_000 });
  const scanned = await downloadResult(page, /download scanned-eng_clean\.pdf/);
  expect(scanned.bytes.length).toBeLessThan(readFileSync(corpus('scanned-eng.pdf')[0] as string).length * 0.4);
  expect((await pdfText(scanned.bytes)).join(' ').replace(/\s+/g, ' ')).toMatch(/Invoice number 4471/);
  const blanks = await downloadResult(page, /download blank-pages_clean\.pdf/);
  const pages = await pdfText(blanks.bytes);
  expect(pages).toHaveLength(2);
  expect(pages[1]).toContain('third');
});

test('a pdf shared from another app opens in panna @mobile', async ({ page }) => {
  await page.goto('/');
  await page
    .waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 })
    .catch(async () => {
      await page.reload();
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    });
  // what Android does for a share target: a multipart POST navigation to the manifest's action
  await page.evaluate(() => {
    const form = Object.assign(document.createElement('form'), { method: 'post', action: '/share-target', enctype: 'multipart/form-data' });
    form.append(Object.assign(document.createElement('input'), { type: 'file', name: 'files', multiple: true }));
    document.body.append(form);
  });
  await page.setInputFiles('form[action="/share-target"] input', corpus('simple.pdf'));
  await page.evaluate(() => (document.querySelector('form[action="/share-target"]') as HTMLFormElement).submit());
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByRole('heading', { name: 'workspace', level: 1 })).toBeVisible();
  await expect(page.locator('.pn-file-name', { hasText: 'simple.pdf' })).toHaveCount(1);
  // straight on to a tool from there
  await page.getByLabel('open simple.pdf in a tool').selectOption('compress');
  await expect(page).toHaveURL(/\/compress\?f=/);
  await expect(page.getByRole('button', { name: 'process' })).toBeEnabled();
  expect(await page.evaluate(async () => (await caches.open('panna-share')).keys().then((k) => k.length))).toBe(0);
});

test('palette: forgiving search, workflows, recent tools first @mobile', async ({ page }) => {
  await page.goto('/rotate');
  await expect(page.getByRole('heading', { name: 'rotate', level: 1 })).toBeVisible();
  await page.goto('/');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'search tools and actions' });
  await expect(search).toBeFocused();
  await expect(page.getByRole('option').first()).toContainText('rotate'); // opened last
  await search.fill('cmprs');
  await expect(page.getByRole('option').first()).toContainText('compress');
  await search.fill('booklet');
  await expect(page.getByRole('option').nth(0)).toContainText('n-up & booklet');
  await expect(page.getByRole('option', { name: /print booklet/ })).toBeVisible();
  await search.fill('send saf');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/workflows\/preset-send-safely$/);
  await page.keyboard.press('Control+k');
  await search.fill('qqqzz');
  await expect(page.getByRole('status').filter({ hasText: 'nothing matches' })).toBeVisible();
});

test('pdf to word and excel (beta): libreoffice opens both, text and numbers intact', async ({ page }, info) => {
  test.skip(spawnSync('soffice', ['--version']).error !== undefined, 'needs libreoffice to read the results');
  test.setTimeout(120_000);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]);
  p1.drawText('Quarterly report', { x: 72, y: 760, size: 24, font });
  p1.drawText('Sales grew in every region this quarter, led by the west, where two new', { x: 72, y: 720, size: 11, font });
  p1.drawText('stores opened in August.', { x: 72, y: 706, size: 11, font });
  const right = (t: string, y: number) => p1.drawText(t, { x: 400 - font.widthOfTextAtSize(t, 11), y, size: 11, font });
  for (const [k, [item, qty, price]] of [
    ['Item', 'Qty', 'Price'],
    ['Tea', '2', '40'],
    ['Coffee beans', '1', '12,480'],
  ].entries()) {
    const y = 660 - k * 16;
    p1.drawText(item as string, { x: 72, y, size: 11, font });
    right(qty as string, y);
    p1.drawText(price as string, { x: 480 - font.widthOfTextAtSize(price as string, 11), y, size: 11, font });
  }
  doc.addPage([595, 842]).drawText('Notes on page two', { x: 72, y: 760, size: 11, font });
  const pdf = info.outputPath('report.pdf');
  writeFileSync(pdf, await doc.save());
  const profile = `-env:UserInstallation=file://${info.outputPath('lo-profile')}`;
  const convert = (file: string, to: string) => {
    const r = spawnSync('soffice', ['--headless', profile, '--convert-to', to, '--outdir', info.outputPath('lo'), file], {
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(r.status, r.stderr).toBe(0);
    return readFileSync(info.outputPath('lo', `report.${to.split(':')[0]}`), 'utf8');
  };

  for (const [tool, ext] of [
    ['pdf-to-word', 'docx'],
    ['pdf-to-excel', 'xlsx'],
  ] as const) {
    await openTool(page, tool);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /pick files/ }).click();
    await (await chooser).setFiles(pdf);
    await processAndWait(page);
    const { bytes, file } = await downloadResult(page);
    expect(file).toBe(`report.${ext}`);
    writeFileSync(info.outputPath(file), bytes);
    if (ext === 'docx') {
      const text = convert(info.outputPath(file), 'txt:Text');
      expect(text).toContain('Quarterly report');
      expect(text).toContain('where two new stores opened in August.'); // one paragraph, not two lines
      expect(text).toMatch(/Coffee beans\t1\t12,480/);
      expect(text).toContain('Notes on page two');
    } else {
      expect(new TextDecoder().decode(unzip(bytes)['xl/worksheets/sheet1.xml'])).toMatch(/<v>12480<\/v>/);
      const csv = convert(info.outputPath(file), 'csv');
      expect(csv).toMatch(/^Item,Qty,Price$/m);
      expect(csv).toMatch(/^Coffee beans,1,12480$/m);
    }
  }
});

test('focusing a field never zooms on iOS; elsewhere pinch-zoom stays', async ({ page }) => {
  const viewport = page.locator('meta[name="viewport"]');
  await page.goto('/');
  await expect(viewport).not.toHaveAttribute('content', /maximum-scale/);
  // pose as iOS WebKit, the only engine with -webkit-touch-callout
  await page.addInitScript(() => {
    const real = CSS.supports.bind(CSS) as (...a: string[]) => boolean;
    (CSS as { supports: (...a: string[]) => boolean }).supports = (...a) => a[0] === '-webkit-touch-callout' || real(...a);
  });
  await page.reload();
  await expect(viewport).toHaveAttribute('content', /maximum-scale=1/);
});
