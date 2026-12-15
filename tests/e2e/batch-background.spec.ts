/**
 * Background removal offered after adding images with no transparency: plain backgrounds go in
 * one undo step, each as a Background step on its own edit; photos are named and left alone.
 */
import { expect, test, type Page } from '@playwright/test';
import { addImages, collectErrors, designs, openApp, showsOwnImages } from './helpers';
import type { ImageAsset } from '@/model/types';
import type { AppState } from '@/store/store';

/** Each design's name and the steps of its image's edit (none for an unedited image). */
async function editsByName(page: Page): Promise<Record<string, ImageAsset['edit'] | null>> {
  return page.evaluate(() => {
    const s = (window as unknown as { __printsheet: { state(): AppState } }).__printsheet.state();
    return Object.fromEntries(
      s.sheet.designs.map((d) => [d.name, s.assets.get(d.assetId)?.edit ?? null]),
    );
  });
}

for (const size of [
  { name: 'computer', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test.describe(`Batch background removal on a ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('removes the plain background in one undo and names the photo it left', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await addImages(page, ['white-logo.png', 'photo.jpg']);
      const before = await designs(page);
      const offer = page.locator('.toast', { hasText: '2 images have a background. Remove it?' });
      await offer.getByRole('button', { name: 'Remove' }).click();
      await expect(
        page.locator('.toast', { hasText: 'Background removed: 1 image.' }),
      ).toBeVisible();
      const kept = page.locator('.toast', {
        hasText: 'Not removed from "photo": no plain colour at the edges.',
      });
      await expect(kept).toBeVisible();
      const edits = await editsByName(page);
      expect(edits['white-logo']?.steps).toMatchObject([
        { tool: 'background', colour: '#ffffff', mode: 'edges', tolerance: 20, soft: true },
      ]);
      expect(edits['photo']).toBeNull();
      // The sheet and the list show the logo without its background at once, not after a reload.
      expect(await showsOwnImages(page)).toEqual([true, true]);
      await expect(page.locator('#design-list img.thumb')).toHaveCount(2);
      // One undo puts the logo back on its original.
      await page.keyboard.press('Control+z');
      expect((await designs(page)).map((d) => d.assetId)).toEqual(before.map((d) => d.assetId));
      await page.keyboard.press('Control+Shift+z');
      await kept.getByRole('button', { name: 'Open in the Photo Editor' }).click();
      await expect(page.locator('.pe-title')).toHaveText('photo');
      expect(errors).toEqual([]);
    });

    test('the edit and its original are still there after a reload', async ({ page }) => {
      await openApp(page);
      await addImages(page, ['white-logo.png']);
      const offer = page.locator('.toast', { hasText: 'background. Remove it?' });
      await offer.getByRole('button', { name: 'Remove' }).click();
      await expect(
        page.locator('.toast', { hasText: 'Background removed: 1 image.' }),
      ).toBeVisible();
      await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
      await page.reload();
      await expect(page.locator('#save-status')).toHaveText('Restored your last sheet');
      const edits = await editsByName(page);
      expect(edits['white-logo']?.steps).toMatchObject([{ tool: 'background' }]);
      const originalKept = await page.evaluate((id) => {
        const s = (
          window as unknown as { __printsheet: { state(): AppState } }
        ).__printsheet.state();
        return s.assets.has(id);
      }, edits['white-logo']?.originalId ?? '');
      expect(originalKept).toBe(true);
    });
  });
}
