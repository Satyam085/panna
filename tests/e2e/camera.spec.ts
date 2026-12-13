// Chromium's fake camera (a moving test pattern) stands in for a phone camera.
import { expect, test } from '@playwright/test';
import { downloadResult, loadPdf, openTool, processAndWait } from './helpers.ts';

test.use({
  permissions: ['camera'],
  launchOptions: {
    executablePath: process.env.CHROMIUM ?? '/usr/sbin/chromium-browser',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

test('scan: camera capture to pdf @mobile', async ({ page }) => {
  await openTool(page, 'scan');
  await page.getByText('capture when the page holds still').click(); // the pattern moves; shoot by hand
  const shutter = page.getByRole('button', { name: 'capture page' });
  await expect(shutter).toBeEnabled();
  await shutter.click();
  await page.getByRole('button', { name: /review 1 page/ }).click();
  await expect(page.getByRole('img', { name: 'page 1' })).toBeVisible();
  await processAndWait(page);
  expect((await loadPdf((await downloadResult(page)).bytes)).getPageCount()).toBe(1);
});
