// Reordering by pointer: the page under the pointer follows it, the others slide aside to open the
// gap where it will land, and it glides in on release (FLIP), unless the system asks for reduced motion.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { downloadResult, openTool, pdfText, processAndWait } from './helpers.ts';

const centre = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not on screen');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height };
};
const flips = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.id === 'flip').length);
const keys = (l: Locator) => l.evaluateAll((els) => els.map((e) => e.getAttribute('data-key')));

test('organize: drag a page; the others make room as it moves, then it slides into the gap', async ({ page }) => {
  await openTool(page, 'organize', ['simple.pdf']);
  const grid = page.getByRole('group', { name: /pages\. drag to reorder/ });
  const cards = grid.locator('[data-key]');
  const [k1, k2, k3] = (await keys(cards)) as [string, string, string];
  const card = (k: string) => grid.locator(`[data-key="${k}"]`);
  await expect(card(k3).locator('img')).toBeVisible();
  const a = await centre(card(k1));
  const c = await centre(card(k3));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  const [px, py] = [c.x + c.w * 0.3, c.y]; // off-centre, so there's a glide left to see on release
  await page.mouse.move(px, py, { steps: 12 });
  // pages 2 and 3 slid left while it passed over them; the lifted page rides under the pointer
  expect(await flips(page)).toBeGreaterThan(0);
  expect(await keys(cards)).toEqual([k2, k3, k1]);
  await expect(card(k1)).toHaveAttribute('data-lifted', 'true');
  await expect(card(k1)).toHaveAccessibleName(/^page 3/);
  const lifted = await centre(card(k1));
  expect(Math.hypot(lifted.x - px, lifted.y - py)).toBeLessThan(12);
  await page.mouse.up();
  expect(await flips(page)).toBeGreaterThan(0); // the glide into the gap
  await expect(card(k1)).not.toHaveAttribute('data-lifted');
  await expect(card(k1)).toHaveAttribute('aria-pressed', 'true');
  await processAndWait(page);
  const text = await pdfText((await downloadResult(page)).bytes);
  expect(text.map((t) => /page (\d)/.exec(t)?.[1])).toEqual(['2', '3', '1']);
});

test('organize: escape puts the page back', async ({ page }) => {
  await openTool(page, 'organize', ['simple.pdf']);
  const grid = page.getByRole('group', { name: /pages\. drag to reorder/ });
  const cards = grid.locator('[data-key]');
  const before = await keys(cards);
  const a = await centre(cards.nth(0));
  const c = await centre(cards.nth(2));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(c.x, c.y, { steps: 8 });
  expect(await keys(cards)).not.toEqual(before);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await keys(cards)).toEqual(before);
  await expect(grid.locator('[data-lifted]')).toHaveCount(0);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('keyboard moves keep focus on the page, without sliding', async ({ page }) => {
    await openTool(page, 'organize', ['simple.pdf']);
    const grid = page.getByRole('group', { name: /pages\. drag to reorder/ });
    await grid.getByRole('button', { name: /^page 1/ }).click();
    await page.keyboard.press('Alt+ArrowRight');
    const moved = grid.getByRole('button', { name: /^page 2/ });
    await expect(moved).toHaveAttribute('aria-pressed', 'true');
    await expect(moved).toBeFocused();
    expect(await flips(page)).toBe(0);
  });
});

test('merge: drag a file one place down, the rows make room; keys and escape too @mobile', async ({ page }) => {
  await openTool(page, 'merge', ['merge-a.pdf', 'merge-b.pdf', 'simple.pdf']);
  const rows = page.locator('.pn-sortable > li');
  const names = () => rows.locator('.pn-file-name').allInnerTexts();
  const grip = (n: string) => page.getByRole('button', { name: new RegExp(`^move ${n}`) });
  const g = await centre(grip('merge-a.pdf'));
  const next = await centre(rows.nth(1));
  await page.mouse.move(g.x, g.y);
  await page.mouse.down();
  await page.mouse.move(g.x, next.y + next.h * 0.4, { steps: 10 });
  // merge-b already slid up into the first place; merge-a hangs over the gap it left
  expect(await names()).toEqual(['merge-b.pdf', 'merge-a.pdf', 'simple.pdf']);
  await expect(rows.nth(1)).toHaveAttribute('data-lifted', 'true');
  await page.mouse.up();
  expect(await names()).toEqual(['merge-b.pdf', 'merge-a.pdf', 'simple.pdf']);
  await expect(page.locator('.pn-sortable > li[data-lifted]')).toHaveCount(0);

  // keyboard: ↓ on a grip moves it, slides, and keeps focus on that grip
  await grip('merge-b.pdf').focus();
  await page.keyboard.press('ArrowDown');
  expect(await names()).toEqual(['merge-a.pdf', 'merge-b.pdf', 'simple.pdf']);
  expect(await flips(page)).toBeGreaterThan(0);
  await expect(grip('merge-b.pdf')).toBeFocused();

  // escape mid-drag puts everything back
  const s = await centre(grip('simple.pdf'));
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x, s.y - next.h * 1.2, { steps: 6 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await names()).toEqual(['merge-a.pdf', 'merge-b.pdf', 'simple.pdf']);
});
