/**
 * The sheet switcher in the top bar: the open sheet's name, a new sheet that keeps the old one,
 * one-click switching between kept sheets, and rename.
 */
import { expect, test, type Page } from '@playwright/test';
import { addImages, collectErrors, designs, newSheet, openApp } from './helpers';

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const name = (page: Page) => page.locator('#sheet-switcher-name');
const item = (page: Page, label: string) =>
  page.getByRole('menuitem', { name: label, exact: false });

async function rename(page: Page, to: string): Promise<void> {
  await page.click('#sheet-switcher');
  await item(page, 'Rename…').click();
  await page.locator('#rename-field').fill(to);
  await page.locator('#rename-dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#rename-dialog')).toBeHidden();
}

test('an empty sheet is "New sheet" and cannot be renamed', async ({ page }) => {
  await expect(name(page)).toHaveText('New sheet');
  await page.click('#sheet-switcher');
  await expect(item(page, 'Rename…')).toBeDisabled();
});

test('the name follows the designs, and a rename survives a reload', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await expect(name(page)).toHaveText('f-shape');
  await rename(page, 'Ahmed order');
  await expect(name(page)).toHaveText('Ahmed order');
  await addImages(page, ['bordered.png']);
  await expect(name(page)).toHaveText('Ahmed order');
  await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  await expect(name(page)).toHaveText('Ahmed order');
});

test('a new sheet keeps the old one, and one click switches back', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await rename(page, 'First');
  await newSheet(page);
  await expect.poll(async () => (await designs(page)).length).toBe(0);
  await addImages(page, ['bordered.png']);
  await rename(page, 'Second');

  await page.click('#sheet-switcher');
  const current = page.locator('#popup-menu [aria-current="true"]');
  await expect(current).toContainText('Second');
  await expect(current).toContainText(/\d\.\d\d m/);
  const first = item(page, 'First');
  await expect(first).toContainText(/\d\.\d\d m/);
  await first.click();
  await expect(name(page)).toHaveText('First');
  await expect.poll(async () => (await designs(page)).length).toBe(1);

  await page.click('#sheet-switcher');
  await item(page, 'Second').click();
  await expect(name(page)).toHaveText('Second');
});

for (const width of [1000, 390]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('the switcher and Export both fit in the top bar', async ({ page }) => {
      await addImages(page, ['f-shape.png', 'bordered.png']);
      const bar = await page.locator('.topbar').boundingBox();
      for (const selector of ['#sheet-switcher', '#export']) {
        const box = await page.locator(selector).boundingBox();
        expect(box, selector).not.toBeNull();
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
          (bar?.x ?? 0) + (bar?.width ?? 0) + 0.5,
        );
      }
    });
  });
}
