/**
 * Quantity per design: one row per print in the design list, with minus, the number and plus.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  addImages,
  arrange,
  clickDesign,
  collectErrors,
  designs,
  openApp,
  state,
  typeField,
} from './helpers';

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const rows = (page: Page): Locator => page.locator('.design-item');
const row = (page: Page, name: string): Locator => page.locator('.design-item', { hasText: name });
const plus = (r: Locator): Locator => r.locator('[data-part="qty-more"]');
const minus = (r: Locator): Locator => r.locator('[data-part="qty-less"]');
const count = (r: Locator): Locator => r.locator('[data-part="qty-input"]');

test('plus twice makes one row x 3 with three copies and no warnings; one undo goes back', async ({
  page,
}) => {
  await addImages(page, ['f-shape.png']);
  const r = row(page, 'f-shape');
  await plus(r).click();
  await plus(r).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(count(r)).toHaveValue('3');
  expect(await designs(page)).toHaveLength(3);
  await expect(page.locator('.flag')).toHaveCount(0);
  await expect(page.locator('#film-counts')).toHaveText('1 design, 3 prints');
  await page.keyboard.press('Control+z');
  await expect(count(r)).toHaveValue('1');
  expect(await designs(page)).toHaveLength(1);
});

test('typing 20 then Arrange with quarter turns keeps one row x 20', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '12');
  await typeField(page, '.design-item [data-part="qty-input"]', '20');
  expect(await designs(page)).toHaveLength(20);
  await arrange(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(count(row(page, 'f-shape'))).toHaveValue('20');
});

test('plus keeps the selection; a row click selects every copy', async ({ page }) => {
  await addImages(page, ['f-shape.png', 'bordered.png']);
  const f = row(page, 'f-shape');
  await page.keyboard.press('Escape');
  await plus(f).click();
  await plus(f).click();
  expect((await state(page)).selection).toEqual([]);
  await f.locator('.design-name').click();
  const ids = (await designs(page)).filter((d) => d.name.includes('f-shape')).map((d) => d.id);
  expect((await state(page)).selection.toSorted()).toEqual(ids.toSorted());
  await expect(f).toHaveClass(/selected/);
  // The panel shows the print, its quantity, and keeps Align for the copies.
  await expect(page.locator('#inspector [data-part="qty-input"]')).toHaveValue('3');
  await expect(page.locator('#inspector #insp-width')).toBeVisible();
  await expect(page.locator('#inspector #insp-angle')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Align left' })).toBeVisible();
});

test('the whole row width typed in the panel resizes every copy and keeps one row', async ({
  page,
}) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '.design-item [data-part="qty-input"]', '4');
  await row(page, 'f-shape').locator('.design-name').click();
  await typeField(page, '#insp-width', '5');
  const all = await designs(page);
  expect(all.map((d) => Math.round(d.widthMm * 100) / 100)).toEqual([50, 50, 50, 50]);
  await expect(rows(page)).toHaveCount(1);
  await expect(count(row(page, 'f-shape'))).toHaveValue('4');
});

test('one copy picked on the sheet: plus updates its panel, minus keeps it', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '5');
  const [first] = await designs(page);
  await page.keyboard.press('Escape');
  await clickDesign(page, first as NonNullable<typeof first>);
  await expect(row(page, 'f-shape')).toHaveClass(/partial|selected/);
  await plus(row(page, 'f-shape')).click();
  await expect(row(page, 'f-shape')).toHaveClass(/partial/);
  await expect(page.locator('#inspector [data-part="qty-input"]')).toHaveValue('2');
  await page.locator('#inspector [data-part="qty-less"]').click();
  expect((await state(page)).selection).toEqual([first?.id]);
  await expect(page.locator('#insp-width')).toBeVisible();
});

test('minus stops at locked copies and says why', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '5');
  await typeField(page, '.design-item [data-part="qty-input"]', '3');
  await row(page, 'f-shape').locator('.design-name').click();
  await page.locator('#inspector').getByRole('button', { name: 'Lock all' }).click();
  const r = row(page, 'f-shape');
  await minus(r).click();
  await expect(page.locator('.toast', { hasText: 'Locked copies were kept' })).toBeVisible();
  expect(await designs(page)).toHaveLength(3);
  await expect(page.locator('#insp-width')).toBeDisabled();
});

test('the keyboard: plus keeps focus, arrows step the number, + on a row adds one', async ({
  page,
}) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '5');
  await addImages(page, ['bordered.png']);
  const f = row(page, 'f-shape');
  await plus(f).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await expect(count(f)).toHaveValue('3');
  await expect(plus(f)).toBeFocused();
  // Arrow up in the number steps the quantity and stays in the number, not the next row.
  await count(f).focus();
  await page.keyboard.press('ArrowUp');
  await expect(count(f)).toHaveValue('4');
  await expect(count(f)).toBeFocused();
  expect(await designs(page)).toHaveLength(5);
  await page.keyboard.press('Escape');
  await f.locator('.design-pick').focus();
  const zoom = (): Promise<number> =>
    page.evaluate(() =>
      (window as unknown as { __printsheet: { zoom(): number } }).__printsheet.zoom(),
    );
  const zoomBefore = await zoom();
  await page.keyboard.press('+');
  await expect(count(f)).toHaveValue('5');
  expect(await zoom()).toBe(zoomBefore);
  await expect(f.locator('.design-pick')).toBeFocused();
  const before = (await designs(page)).map((d) => [d.xMm, d.yMm]);
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'bordered').locator('.design-pick')).toBeFocused();
  expect((await designs(page)).map((d) => [d.xMm, d.yMm])).toEqual(before);
});

test('the Quantity menu item sets the quantity', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '5');
  const [d] = await designs(page);
  await clickDesign(page, d as NonNullable<typeof d>);
  await page.locator('#action-bar').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Quantity…', exact: true }).click();
  const dialog = page.locator('#quantity-dialog');
  await dialog.locator('#quantity-count').fill('6');
  await dialog.getByRole('button', { name: 'Set quantity' }).click();
  await expect(dialog).toBeHidden();
  expect(await designs(page)).toHaveLength(6);
});

test('a sheet with copies reloads as one row with its count', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '.design-item [data-part="qty-input"]', '5');
  await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  await expect(rows(page)).toHaveCount(1);
  await expect(count(row(page, 'f-shape'))).toHaveValue('5');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('44 px buttons, no sideways scroll, and the Designs sheet changes the quantity', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch is sent through the Chromium DevTools protocol');
    await addImages(page, ['f-shape.png']);
    await page.keyboard.press('Escape');
    await page.locator('#phone-bar').getByRole('button', { name: 'Designs', exact: true }).click();
    const r = row(page, 'f-shape');
    const box = await plus(r).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await plus(r).tap();
    await plus(r).tap();
    await expect(count(r)).toHaveValue('3');
    expect(await designs(page)).toHaveLength(3);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    // The row's box ticks all three copies.
    await r.locator('.design-check-hit').tap();
    await expect.poll(async () => (await state(page)).selection.length).toBe(3);
  });
});

test('Ctrl+minus on a row zooms; the mouse wheel over the number never changes it', async ({
  page,
}) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '5');
  const f = row(page, 'f-shape');
  await typeField(page, '.design-item [data-part="qty-input"]', '3');
  const zoom = (): Promise<number> =>
    page.evaluate(() =>
      (window as unknown as { __printsheet: { zoom(): number } }).__printsheet.zoom(),
    );
  await f.locator('.design-pick').focus();
  const before = await zoom();
  await page.keyboard.press('Control+Minus');
  await expect.poll(zoom).toBeLessThan(before);
  await expect(count(f)).toHaveValue('3');
  await count(f).focus();
  await count(f).hover();
  await page.mouse.wheel(0, 300);
  await page.mouse.wheel(0, -300);
  await expect(count(f)).toHaveValue('3');
  expect(await designs(page)).toHaveLength(3);
});

test('a copy picked on the sheet shows its part-selected row in view', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '3');
  await typeField(page, '.design-item [data-part="qty-input"]', '6');
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Escape');
    await addImages(page, ['ell.png']);
    await typeField(page, '#insp-width', String(2 + i * 0.25));
  }
  await page.keyboard.press('Escape');
  const [bottom] = await designs(page);
  await page
    .locator('.panel-left')
    .first()
    .evaluate((el) => (el.scrollTop = 0));
  await clickDesign(page, bottom as NonNullable<typeof bottom>);
  const r = page.locator('.design-item', { hasText: 'f-shape' });
  await expect(r).toHaveClass(/partial/);
  await expect(r).toBeInViewport();
});
