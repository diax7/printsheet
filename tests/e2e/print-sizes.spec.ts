/**
 * Print sizes: a chip strip under the size fields gives the chosen designs a common print width in
 * one tap, keeping each design's proportions.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  addImages,
  clickDesign,
  collectErrors,
  designs,
  openApp,
  state,
  typeField,
} from './helpers';
import type { Design } from '@/model/types';

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const chip = (page: Page, id: string): Locator =>
  page.locator(`#inspector .size-chip[data-size="${id}"]`);

async function selectAll(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
}

test('Adult front makes the design 28 cm wide and highlights the chip', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  const [before] = await designs(page);
  await chip(page, 'adult-front').click();
  const [after] = await designs(page);
  expect(after?.widthMm).toBeCloseTo(280, 5);
  expect(after?.heightMm).toBeCloseTo(((before?.heightMm ?? 0) / (before?.widthMm ?? 1)) * 280, 5);
  await expect(page.locator('#insp-width')).toHaveValue('28.0');
  await expect(chip(page, 'adult-front')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'adult-back')).toHaveAttribute('aria-pressed', 'false');
  // Typing another width just moves the highlight away.
  await typeField(page, '#insp-width', '20');
  await expect(chip(page, 'adult-front')).toHaveAttribute('aria-pressed', 'false');
  // Keyboard focus stays on a chip after it re-renders the panel.
  await chip(page, 'sleeve').focus();
  await page.keyboard.press('Enter');
  await expect(chip(page, 'sleeve')).toBeFocused();
  await expect(chip(page, 'sleeve')).toHaveAttribute('aria-pressed', 'true');
});

test('Hat on a tall logo stops at 6 cm high and the DPI badge updates', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await page.locator('#insp-ratio').uncheck();
  await typeField(page, '#insp-width', '5');
  // The panel re-renders after each typed size and ticks Keep proportions again.
  await page.locator('#insp-ratio').uncheck();
  await typeField(page, '#insp-height', '10');
  const dpiBefore = await page.locator('#inspector .hint[class*="dpi-text"]').textContent();
  await chip(page, 'hat').click();
  const [d] = await designs(page);
  expect(d?.heightMm).toBeCloseTo(60, 5);
  expect(d?.widthMm).toBeCloseTo(30, 5);
  await expect(page.locator('#inspector .hint[class*="dpi-text"]')).not.toHaveText(dpiBefore ?? '');
});

test('a print size on three different designs is one undo step, and a locked one is kept', async ({
  page,
}) => {
  await addImages(page, ['f-shape.png', 'bordered.png', 'ell.png']);
  const before = await designs(page);
  const lockedId = before[2]?.id ?? '';
  await page.keyboard.press('Escape');
  await clickDesign(page, before[2] as Design);
  await page.locator('#inspector').getByRole('button', { name: 'Lock position' }).click();
  await selectAll(page);
  await expect.poll(async () => (await state(page)).selection.length).toBe(3);
  await chip(page, 'left-chest').click();
  await expect(page.locator('.toast').last()).toContainText('1 locked design kept its size');
  const after = await designs(page);
  for (const d of after.filter((x) => x.id !== lockedId)) {
    expect(d.widthMm).toBeCloseTo(90, 5);
  }
  const locked = after.find((x) => x.id === lockedId);
  expect(locked?.widthMm).toBe(before[2]?.widthMm);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  const undone = await designs(page);
  expect(undone.map((d) => d.widthMm)).toEqual(before.map((d) => d.widthMm));
});

test('a whole row with a locked copy has the chips disabled', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await page.locator('.design-item [data-part="qty-more"]').click();
  const [first] = await designs(page);
  await page.keyboard.press('Escape');
  await clickDesign(page, first as Design);
  await page.locator('#inspector').getByRole('button', { name: 'Lock position' }).click();
  await page.locator('.design-item .design-pick').click();
  await expect.poll(async () => (await state(page)).selection.length).toBe(2);
  await expect(chip(page, 'adult-front')).toBeDisabled();
  await expect(
    page.locator('#inspector').getByText('Unlock all to change the size.'),
  ).toBeVisible();
});

test('Save size adds an own size; Delete removes it', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '10');
  await page.locator('#inspector').getByRole('button', { name: '+ Save size' }).click();
  const dialog = page.locator('#print-sizes-dialog');
  await expect(dialog.locator('#print-size-width')).toHaveValue('10');
  await dialog.locator('#print-size-name').fill('Pocket');
  await dialog.locator('#print-size-cap').fill('999');
  await dialog.getByRole('button', { name: 'Save size' }).click();
  await expect(dialog.locator('#print-size-cap')).toHaveAttribute('aria-invalid', 'true');
  await dialog.locator('#print-size-cap').fill('');
  await dialog.getByRole('button', { name: 'Save size' }).click();
  await expect(dialog.getByRole('list', { name: 'Your sizes' })).toContainText('Pocket');
  await dialog.getByRole('button', { name: 'Close' }).click();
  const own = page.locator('#inspector .size-chip', { hasText: 'Pocket' });
  await expect(own).toHaveAttribute('aria-pressed', 'true');
  await typeField(page, '#insp-width', '4');
  await own.click();
  expect((await designs(page))[0]?.widthMm).toBeCloseTo(100, 5);
  await page.locator('#inspector').getByRole('button', { name: 'Manage sizes' }).click();
  await dialog.getByRole('button', { name: 'Delete Pocket' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(own).toHaveCount(0);
});

test('Hide removes a built-in chip, and it stays hidden after reload', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await page.locator('#inspector').getByRole('button', { name: 'Manage sizes' }).click();
  const dialog = page.locator('#print-sizes-dialog');
  await dialog.getByLabel('Show Hat').uncheck();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(chip(page, 'hat')).toHaveCount(0);
  await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  await page.locator('.design-item .design-pick').click();
  await expect(chip(page, 'adult-front')).toBeVisible();
  await expect(chip(page, 'hat')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('the strip scrolls inside itself, chips are 44 px, the page has no sideways scroll', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch is sent through the Chromium DevTools protocol');
    await addImages(page, ['f-shape.png']);
    await page.locator('#phone-bar').getByRole('button', { name: 'Size', exact: true }).click();
    const neck = chip(page, 'neck-label');
    const box = await chip(page, 'adult-front').boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    const strip = page.locator('#inspector .size-strip');
    expect(await strip.evaluate((s) => s.scrollWidth > s.clientWidth)).toBe(true);
    await neck.scrollIntoViewIfNeeded();
    await neck.tap();
    expect((await designs(page))[0]?.widthMm).toBeCloseTo(60, 5);
    await expect(neck).toBeInViewport();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
});
