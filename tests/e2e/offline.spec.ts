// Phase 0 acceptance: install → every pack cached → "offline ready" → works with the network off.
import { expect, type Page, test } from '@playwright/test';
import { downloadResult, loadPdf, openTool, processAndWait, unzip } from './helpers.ts';

const serverLog = async (page: Page) => (await (await page.request.get('/__log')).json()) as string[];
const resetLog = (page: Page) => page.request.post('/__log');

async function installEverything(page: Page) {
  await page.goto('/');
  await page
    .waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 })
    .catch(async () => {
      await page.reload(); // first visit: the SW claims on activate, a reload is the fallback
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'make everything offline' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'offline ready' })).toBeVisible({ timeout: 60_000 });
}

test.describe.configure({ mode: 'serial' });

test('installs every pack, then works in airplane mode', async ({ page, context }) => {
  await installEverything(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'offline ready' })).toBeVisible();

  await openTool(page, 'merge', ['merge-a.pdf', 'merge-b.pdf']);
  await processAndWait(page);
  expect((await loadPdf((await downloadResult(page)).bytes)).getPageCount()).toBe(5);

  // rendering needs pdf.js fonts/cmaps from the engine pack
  await openTool(page, 'pdf-to-img', ['simple.pdf']);
  await processAndWait(page);
  expect(Object.keys(unzip((await downloadResult(page)).bytes))).toHaveLength(3);
});

test('warm start touches the network only for the service worker update check', async ({ page }) => {
  await installEverything(page);
  await resetLog(page);
  await page.goto('/');
  await openTool(page, 'rotate', ['simple.pdf']);
  await processAndWait(page);
  const hits = (await serverLog(page)).filter((p) => !p.startsWith('/__log'));
  expect(hits.filter((p) => p !== '/sw.js')).toEqual([]);
});
