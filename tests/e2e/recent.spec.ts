/**
 * Recent sheets: leaving a sheet (New, Open project, opening another recent sheet) keeps it in
 * the browser, so a reorder is a tap away.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  addImages,
  collectErrors,
  designs,
  downloadBytes,
  exportFile,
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

const dialog = (page: Page): Locator => page.locator('#recent-dialog');
const cards = (page: Page): Locator => dialog(page).locator('.recent-card');
const cardFor = (page: Page, name: string): Locator =>
  dialog(page).locator('.recent-card', { hasText: name });

async function openList(page: Page): Promise<void> {
  await page.click('#recent-sheets');
  await expect(dialog(page)).toBeVisible();
}

async function newSheet(page: Page): Promise<void> {
  await page.click('#new-sheet');
  await expect.poll(async () => (await designs(page)).length).toBe(0);
}

async function pngOf(page: Page): Promise<Buffer> {
  return downloadBytes(await exportFile(page, { format: 'png', dpi: 150 }));
}

test('New files the sheet without a confirm; Open it again brings it back', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '9');
  const before = (await state(page)).sheet;
  await page.click('#new-sheet');
  await expect(page.locator('#confirm-dialog')).toBeHidden();
  await expect.poll(async () => (await designs(page)).length).toBe(0);
  const toast = page.locator('.toast', { hasText: 'Moved to Recent sheets' });
  await toast.getByRole('button', { name: 'Open it again' }).click();
  await expect.poll(async () => (await state(page)).sheet).toEqual(before);
});

test('Recent sheets lists it with its thumbnail, date and summary', async ({ page }) => {
  await addImages(page, ['f-shape.png', 'bordered.png']);
  await page
    .locator('.design-item', { hasText: 'f-shape' })
    .locator('[data-part="qty-more"]')
    .click();
  await newSheet(page);
  await openList(page);
  await expect(cards(page)).toHaveCount(1);
  const card = cards(page).first();
  await expect(card).toContainText('f-shape, bordered');
  await expect(card).toContainText(/\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (AM|PM)/);
  await expect(card).toContainText(/\d+\.\d{2} m · 2 designs, 3 prints/);
  const size = await card
    .locator('img')
    .evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
  expect(Math.max(...size)).toBeGreaterThan(90);
  expect(size[0]).toBeLessThanOrEqual(240);
  expect(size[1]).toBeLessThanOrEqual(600);
  await expect(dialog(page)).toContainText('Kept in this browser only, which can clear them.');
});

test('opening a recent sheet files the current one and marks itself Open now', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await newSheet(page);
  await addImages(page, ['bordered.png']);
  await openList(page);
  await cardFor(page, 'f-shape').locator('.recent-open').click();
  await expect(dialog(page)).toBeHidden();
  await expect.poll(async () => (await designs(page)).map((d) => d.name)).toEqual(['f-shape']);
  await openList(page);
  await expect(cards(page)).toHaveCount(2);
  const open = cardFor(page, 'f-shape');
  await expect(open).toContainText('Open now');
  await expect(open.locator('.recent-open')).toBeDisabled();
  await open.locator('.recent-more').click();
  await expect(open.getByRole('button', { name: 'Delete' })).toBeDisabled();
  // Opening the other one updates this entry instead of adding a third.
  await cardFor(page, 'bordered').locator('.recent-open').click();
  await expect.poll(async () => (await designs(page)).map((d) => d.name)).toEqual(['bordered']);
  await openList(page);
  await expect(cards(page)).toHaveCount(2);
});

test('Open a copy leaves the original entry unchanged', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await typeField(page, '#insp-width', '9');
  await newSheet(page);
  await openList(page);
  await cards(page).first().locator('.recent-more').click();
  await cards(page).first().getByRole('button', { name: 'Open a copy' }).click();
  await expect.poll(async () => (await designs(page)).length).toBe(1);
  await page.locator('.design-item .design-pick').click();
  await typeField(page, '#insp-width', '20');
  await newSheet(page);
  await openList(page);
  await expect(cards(page)).toHaveCount(2);
  // The older entry still opens at its own width.
  await cards(page).last().locator('.recent-open').click();
  await expect.poll(async () => (await designs(page))[0]?.widthMm).toBeCloseTo(90, 5);
});

test('Rename and Delete', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await newSheet(page);
  await openList(page);
  const card = cards(page).first();
  await card.locator('.recent-more').click();
  await card.getByRole('button', { name: 'Rename' }).click();
  await card.getByRole('textbox').fill('Club reorder');
  await card.getByRole('button', { name: 'Save name' }).click();
  await expect(cards(page).first()).toContainText('Club reorder');
  await cards(page).first().locator('.recent-more').click();
  await cards(page).first().getByRole('button', { name: 'Delete' }).click();
  await expect(cards(page)).toHaveCount(0);
  await expect(dialog(page)).toContainText('No recent sheets yet.');
});

test('the empty sheet shows the latest three with a way to all of them', async ({ page }) => {
  for (const name of ['f-shape.png', 'bordered.png', 'ell.png', 'opaque.png']) {
    await addImages(page, [name]);
    await newSheet(page);
  }
  const start = page.locator('#recent-start');
  await expect(start).toBeVisible();
  await expect(start.locator('.recent-card')).toHaveCount(3);
  await expect(start.locator('.recent-card').first()).toContainText('opaque');
  await start.getByRole('button', { name: 'All recent sheets' }).click();
  await expect(cards(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await start.locator('.recent-open').first().click();
  await expect.poll(async () => (await designs(page)).map((d) => d.name)).toEqual(['opaque']);
  await expect(start).toBeHidden();
});

test('boot loads only the open sheet images, however many sheets are kept', async ({ page }) => {
  await addImages(page, ['f-shape.png', 'bordered.png']);
  await newSheet(page);
  await addImages(page, ['ell.png', 'opaque.png']);
  await newSheet(page);
  await addImages(page, ['pixel.png']);
  await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  await expect(page.locator('.design-item')).toHaveCount(1);
  expect((await state(page)).assets).toHaveLength(1);
});

test('leave, reload, reopen: the export is the same pixels', async ({ page }) => {
  await addImages(page, ['f-shape.png', 'bordered.png']);
  await page.locator('.design-item', { hasText: 'f-shape' }).locator('.design-pick').click();
  await typeField(page, '#insp-width', '7');
  const before = await pngOf(page);
  await newSheet(page);
  await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  await openList(page);
  await cards(page).first().locator('.recent-open').click();
  await expect.poll(async () => (await designs(page)).length).toBe(2);
  expect((await pngOf(page)).equals(before)).toBe(true);
});

test('deleting a recent sheet keeps the images another one shares', async ({ page }) => {
  await addImages(page, ['f-shape.png', 'bordered.png']);
  await newSheet(page);
  await addImages(page, ['f-shape.png']);
  await newSheet(page);
  await openList(page);
  await cardFor(page, 'bordered').locator('.recent-more').click();
  await cardFor(page, 'bordered').getByRole('button', { name: 'Delete' }).click();
  await expect(cards(page)).toHaveCount(1);
  await cards(page).first().locator('.recent-open').click();
  await expect.poll(async () => (await designs(page)).length).toBe(1);
  expect((await state(page)).assets.map((a) => a.name)).toEqual(['f-shape']);
  await expect(page.locator('.toast.error')).toHaveCount(0);
});

test('storage full while filing: the sheet stays, the error says why, Start new anyway works', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function put(
      this: IDBObjectStore,
      ...args: Parameters<typeof original>
    ) {
      if ((window as unknown as { failSaves?: boolean }).failSaves) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      return original.apply(this, args);
    };
  });
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  await addImages(page, ['f-shape.png']);
  await page.evaluate(() => {
    (window as unknown as { failSaves?: boolean }).failSaves = true;
  });
  await page.click('#new-sheet');
  const error = page.locator('.toast.error', { hasText: 'Could not keep this sheet' });
  await expect(error).toContainText('out of space');
  expect(await designs(page)).toHaveLength(1);
  await error.getByRole('button', { name: 'Start new anyway' }).click();
  await expect.poll(async () => (await designs(page)).length).toBe(0);
});

test('an edit made while the sheet is being kept is kept too', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  // Hold the recent-sheets lock, as another tab filing a big sheet would.
  await page.evaluate(() => {
    void navigator.locks.request(
      'printsheet-recent',
      () =>
        new Promise<void>((done) => {
          (window as unknown as { releaseLock?: () => void }).releaseLock = done;
        }),
    );
  });
  await expect
    .poll(() => page.evaluate(() => typeof (window as { releaseLock?: unknown }).releaseLock))
    .toBe('function');
  await page.click('#new-sheet');
  await expect(page.locator('#busy')).toHaveText('Keeping this sheet…');
  await typeField(page, '#insp-width', '12');
  await page.evaluate(() => (window as unknown as { releaseLock: () => void }).releaseLock());
  await expect.poll(async () => (await designs(page)).length).toBe(0);
  await openList(page);
  await expect(cards(page)).toHaveCount(1);
  await cards(page).first().locator('.recent-open').click();
  await expect.poll(async () => Math.round((await designs(page))[0]?.widthMm ?? 0)).toBe(120);
});

test('a card deleted in the dialog leaves the start screen too', async ({ page }) => {
  await addImages(page, ['f-shape.png']);
  await newSheet(page);
  const start = page.locator('#recent-start');
  await expect(start.locator('.recent-card')).toHaveCount(1);
  await start.getByRole('button', { name: 'All recent sheets' }).click();
  await cards(page).first().locator('.recent-more').click();
  await cards(page).first().getByRole('button', { name: 'Delete' }).click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(start).toBeHidden();
});

test('two tabs on the same sheet each keep their own version', async ({ page, context }) => {
  await addImages(page, ['f-shape.png']);
  await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
  const other = await context.newPage();
  await openApp(other);
  await expect(other.locator('.design-item')).toHaveCount(1);
  await typeField(page, '#insp-width', '9');
  await newSheet(page);
  await other.locator('.design-item .design-pick').click();
  await typeField(other, '#insp-width', '15');
  await other.click('#new-sheet');
  await expect.poll(async () => (await designs(other)).length).toBe(0);
  await other.close();
  await openList(page);
  await expect(cards(page)).toHaveCount(2);
  // The older entry is this tab's (9 cm); the newer one is the other tab's (15 cm).
  await cards(page).nth(1).locator('.recent-open').click();
  await expect.poll(async () => Math.round((await designs(page))[0]?.widthMm ?? 0)).toBe(90);
  await openList(page);
  await cardFor(page, 'f-shape')
    .and(page.locator(':not(.is-open)'))
    .locator('.recent-open')
    .click();
  await expect.poll(async () => Math.round((await designs(page))[0]?.widthMm ?? 0)).toBe(150);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('the dialog fits 390 px and the cards are 44 px targets', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'touch is sent through the Chromium DevTools protocol');
    await addImages(page, ['f-shape.png']);
    await page.keyboard.press('Escape');
    await page.locator('#phone-bar').getByRole('button', { name: 'More', exact: true }).click();
    await page.locator('#new-sheet').click();
    await expect.poll(async () => (await designs(page)).length).toBe(0);
    await page.keyboard.press('Escape');
    await page.locator('#recent-start .recent-open').first().tap();
    await expect.poll(async () => (await designs(page)).length).toBe(1);
    await page.keyboard.press('Escape');
    await page.locator('#phone-bar').getByRole('button', { name: 'More', exact: true }).click();
    await page.locator('#recent-sheets').click();
    await expect(dialog(page)).toBeVisible();
    const card = await cards(page).first().locator('.recent-open').boundingBox();
    expect(card?.height).toBeGreaterThanOrEqual(44);
    const more = await cards(page).first().locator('.recent-more').boundingBox();
    expect(more?.height).toBeGreaterThanOrEqual(44);
    const box = await dialog(page).boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(390);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
});
