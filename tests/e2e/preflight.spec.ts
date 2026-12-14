/**
 * The export preflight: rows for what will print badly, each with its fix, on a computer
 * (1440 × 900) and a phone (390 × 844). Results are read from the model through
 * `window.__printsheet`.
 */
import { expect, test, type Page } from '@playwright/test';
import { addImages, collectErrors, designs, openApp } from './helpers';

const SIZES = [
  { name: 'computer', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
] as const;

async function openExport(page: Page): Promise<void> {
  await page.click('#export');
  await expect(page.locator('#export-dialog')).toBeVisible();
}

/** Adds the image and gives it the Clean fades look through the preflight's Halftone…. */
async function halftoneFromPreflight(page: Page): Promise<void> {
  await openExport(page);
  const row = page.locator('#export-dialog .preflight-soft');
  await expect(row).toHaveText(/^1 design has soft parts that print as haze\./);
  await row.getByRole('button', { name: 'Halftone…' }).click();
  const halftone = page.locator('#halftone-dialog');
  await expect(halftone).toBeVisible();
  await halftone.locator('[data-group="look"][data-value="clean-fades"]').click();
  await halftone.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(halftone).toBeHidden();
}

for (const size of SIZES) {
  test.describe(`Preflight on a ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('a design with a glow shows the soft row, and Halftone… applies a look in one undo', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await addImages(page, ['glow.png']);
      await halftoneFromPreflight(page);
      // The export dialog is back, with no soft row now.
      const dialog = page.locator('#export-dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.preflight-soft')).toHaveCount(0);
      expect((await designs(page))[0]?.halftone?.look).toBe('clean-fades');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await page.locator('#undo').click();
      expect((await designs(page))[0]?.halftone).toBeUndefined();
      expect(errors).toEqual([]);
    });

    test('Use 300 DPI fixes the halftone DPI row', async ({ page }) => {
      await openApp(page);
      await addImages(page, ['glow.png']);
      await halftoneFromPreflight(page);
      const dialog = page.locator('#export-dialog');
      await dialog.locator('[data-group="format"][data-value="png"]').click();
      await dialog.locator('[data-group="dpi"][data-value="150"]').click();
      const row = dialog.locator('.preflight-halftone-dpi');
      await expect(row).toHaveText(/^Halftone needs 300 DPI or more\./);
      await row.getByRole('button', { name: 'Use 300 DPI' }).click();
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('[data-group="dpi"][data-value="300"]')).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(dialog.locator('[data-group="format"][data-value="png"]')).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(dialog.locator('.preflight-halftone-dpi')).toHaveCount(0);
    });

    test('Use the smallest dot sets it on the halftone designs in one undo', async ({ page }) => {
      await openApp(page);
      await addImages(page, ['glow.png']);
      await halftoneFromPreflight(page);
      await page.locator('#export-dialog').getByRole('button', { name: 'Cancel' }).click();
      expect((await designs(page))[0]?.halftone?.minDotMm).toBe(0.45);
      // The printer's smallest dot is raised in the settings of this browser.
      await page.evaluate(() => {
        const key = 'printsheet:prefs:v1';
        const prefs = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
        localStorage.setItem(key, JSON.stringify({ ...prefs, smallestDotMm: 0.6 }));
      });
      await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
      await page.reload();
      await page.waitForSelector('body[data-ready="true"]');
      await expect(page.locator('#save-status')).toHaveText('Restored your last sheet');
      await openExport(page);
      const row = page.locator('#export-dialog .preflight-small-dots');
      await row.getByRole('button', { name: 'Use 0.6 mm' }).click();
      await expect(page.locator('#export-dialog')).toBeVisible();
      await expect(page.locator('#export-dialog .preflight-small-dots')).toHaveCount(0);
      expect((await designs(page))[0]?.halftone?.minDotMm).toBe(0.6);
    });

    test('Edit photo opens the Photo Editor on a design with no transparency', async ({ page }) => {
      await openApp(page);
      await addImages(page, ['opaque.png']);
      await openExport(page);
      const row = page.locator('#export-dialog .preflight-no-transparency');
      await expect(row).toHaveText(/^1 design has no transparent background\./);
      await row.getByRole('button', { name: 'Edit photo' }).click();
      await expect(page.locator('#export-dialog')).toBeHidden();
      await expect(page.locator('.pe')).toBeVisible();
    });

    test('the rows fit the dialog with no sideways overflow', async ({ page }) => {
      await openApp(page);
      await addImages(page, ['glow.png', 'opaque.png']);
      await openExport(page);
      await expect(page.locator('#export-dialog .preflight-row')).toHaveCount(2);
      const over = await page
        .locator('#export-dialog')
        .evaluate((d) => d.scrollWidth - d.clientWidth);
      expect(over).toBeLessThanOrEqual(0);
    });
  });
}

test('an image over the screen preview is checked at full size: a glow is soft, fine dots are not', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openApp(page);
  await addImages(page, ['dots-8192.png', 'glow-3000.png']);
  await openExport(page);
  const row = page.locator('#export-dialog .preflight-soft');
  await expect(row).toHaveText(/^1 design has soft parts/, { timeout: 30_000 });
  // Edit photo goes to the glow: the dots are not in the row.
  const ids = (await designs(page)).map((d) => d.name);
  expect(ids.toSorted()).toEqual(['dots-8192', 'glow-3000']);
  await row.getByRole('button', { name: 'Edit photo' }).click();
  await expect(page.locator('.pe-top')).toContainText('glow-3000');
});
