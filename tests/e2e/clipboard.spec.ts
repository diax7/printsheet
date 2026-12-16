/**
 * Copy, cut and paste of designs through the system clipboard (Chromium; the other engines'
 * paste is in clipboard-engines.spec.ts). A copy must come back with its print size, rotation,
 * edits and original file, in this browser or another.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  addImages,
  clickDesign,
  designs,
  newSheet as clickNewSheet,
  openApp,
  selectInList,
  state,
} from './helpers';
import type { AppState } from '@/store/store';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

interface AssetInfo {
  id: string;
  steps: unknown[] | null;
  vector: string | null;
}

async function assetInfo(page: Page): Promise<AssetInfo[]> {
  return page.evaluate(() => {
    const s = (window as unknown as { __printsheet: { state(): AppState } }).__printsheet.state();
    return [...s.assets.values()].map((a) => ({
      id: a.id,
      steps: a.edit?.steps ?? null,
      vector: a.vector?.type ?? null,
    }));
  });
}

const clipText = (page: Page): Promise<string> =>
  page.evaluate(() => navigator.clipboard.readText());

/** What a design is, without where it is or its id. */
const shape = (d: { assetId: string; widthMm: number; heightMm: number; angleDeg: number }) => ({
  assetId: d.assetId,
  widthMm: Number(d.widthMm.toFixed(3)),
  heightMm: Number(d.heightMm.toFixed(3)),
  angleDeg: d.angleDeg,
});

async function newSheet(page: Page): Promise<void> {
  await clickNewSheet(page);
  await expect.poll(async () => (await designs(page)).length).toBe(0);
}

async function roundCorners(page: Page): Promise<void> {
  await addImages(page, ['opaque.png']);
  await selectInList(page, 'opaque');
  await page.locator('#inspector .pe-open').click();
  await page.locator('.pe-tool-btn[data-tool="edges"]').click();
  const radius = page.locator('.pe-slider', { hasText: 'Round corners' }).locator('.pe-number');
  await radius.fill('40');
  await radius.press('Tab');
  await page.locator('.pe-apply').click();
  await page.locator('.pe-done').click();
  await expect(page.locator('.pe')).toHaveCount(0);
}

test.describe('copy and paste designs', () => {
  test('an edited and a vector design paste with their size, turn, edits and source', async ({
    page,
  }) => {
    await openApp(page);
    await roundCorners(page);
    await addImages(page, ['corner.svg']);
    await selectInList(page, 'corner');
    await page.locator('#inspector').getByRole('button', { name: 'Rotate 90°' }).first().click();
    await page.keyboard.press(`${mod}+A`);
    const before = (await designs(page)).map(shape);
    await page.keyboard.press(`${mod}+C`);
    await expect(page.locator('.toast', { hasText: 'Copied 2 designs.' })).toBeVisible();
    expect(await clipText(page)).toMatch(/^PrintSheet designs \(2\)\. .*\r?\nPSHEET-CLIP1:/);
    await newSheet(page);
    await page.keyboard.press(`${mod}+V`);
    await expect(page.locator('.toast', { hasText: 'Pasted 2 designs.' })).toBeVisible();
    const after = await designs(page);
    expect(after.map(shape)).toEqual(before);
    expect((await state(page)).selection).toEqual(after.map((d) => d.id));
    const info = await assetInfo(page);
    expect(info.find((a) => a.steps)?.steps).toMatchObject([{ tool: 'edges', round: 40 }]);
    expect(info.some((a) => a.vector === 'svg')).toBe(true);
    await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
    await page.reload();
    await expect(page.locator('#save-status')).toHaveText('Restored your last sheet');
    expect((await designs(page)).map(shape)).toEqual(before);
  });

  test('a copy made in one browser pastes in another with the same print sizes', async ({
    browser,
  }) => {
    const one = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const two = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const a = await one.newPage();
    const b = await two.newPage();
    await openApp(a);
    await addImages(a, ['f-shape.png', 'glow.png']);
    await a.keyboard.press(`${mod}+A`);
    await a.keyboard.press(`${mod}+C`);
    await expect(a.locator('.toast', { hasText: 'Copied 2 designs.' })).toBeVisible();
    const text = await clipText(a);
    await openApp(b);
    await b.evaluate((t) => navigator.clipboard.writeText(t), text);
    await b.keyboard.press(`${mod}+V`);
    await expect.poll(async () => (await designs(b)).length).toBe(2);
    expect((await designs(b)).map(shape)).toEqual((await designs(a)).map(shape));
    await one.close();
    await two.close();
  });

  test('pasting twice lands in free space, never on top', async ({ page }) => {
    await openApp(page);
    await addImages(page, ['f-shape.png', 'glow.png']);
    await page.keyboard.press(`${mod}+A`);
    await page.keyboard.press(`${mod}+C`);
    await expect(page.locator('.toast', { hasText: 'Copied 2 designs.' })).toBeVisible();
    await page.keyboard.press(`${mod}+V`);
    await expect.poll(async () => (await designs(page)).length).toBe(4);
    await page.keyboard.press(`${mod}+V`);
    await expect.poll(async () => (await designs(page)).length).toBe(6);
    // No two of the six touch (all are unturned, so their boxes are their footprints).
    const boxes = (await designs(page)).map((d) => ({
      minX: d.xMm - d.widthMm / 2,
      maxX: d.xMm + d.widthMm / 2,
      minY: d.yMm - d.heightMm / 2,
      maxY: d.yMm + d.heightMm / 2,
    }));
    const overlapping = boxes.some((p, i) =>
      boxes.some(
        (q, j) => i < j && p.minX < q.maxX && q.minX < p.maxX && p.minY < q.maxY && q.minY < p.maxY,
      ),
    );
    expect(overlapping).toBe(false);
  });

  test('a row of 5 copies pastes as a row of 5', async ({ page }) => {
    await openApp(page);
    await addImages(page, ['f-shape.png']);
    for (let i = 0; i < 4; i++) await page.keyboard.press(`${mod}+D`);
    await expect.poll(async () => (await designs(page)).length).toBe(5);
    await page.keyboard.press('Escape');
    await selectInList(page, 'f-shape');
    expect((await state(page)).selection).toHaveLength(5);
    await page.keyboard.press(`${mod}+C`);
    await expect(page.locator('.toast', { hasText: 'Copied 5 designs.' })).toBeVisible();
    await newSheet(page);
    await page.keyboard.press(`${mod}+V`);
    await expect.poll(async () => (await designs(page)).length).toBe(5);
    await expect(page.locator('.design-item')).toHaveCount(1);
  });

  test('cut removes exactly the unlocked designs chosen at the key press, after the write', async ({
    page,
  }) => {
    // Hold every clipboard write until the test lets it go.
    await page.addInitScript(() => {
      const original = navigator.clipboard.write.bind(navigator.clipboard);
      const w = window as unknown as { releaseWrite?: () => void };
      navigator.clipboard.write = (items) =>
        new Promise<void>((resolve, reject) => {
          w.releaseWrite = () => void original(items).then(resolve, reject);
        });
    });
    await openApp(page);
    await addImages(page, ['f-shape.png', 'glow.png', 'ell.png']);
    const [first, second, third] = await designs(page);
    if (!first || !second || !third) throw new Error('three designs expected');
    await selectInList(page, 'ell');
    await page.locator('#inspector').getByRole('button', { name: 'Lock' }).first().click();
    await page.keyboard.press(`${mod}+A`);
    await page.keyboard.press(`${mod}+X`);
    await expect(page.locator('.toast', { hasText: 'Locked designs were kept' })).toBeVisible();
    // Nothing is removed while the write is pending, and a new selection changes nothing.
    await page.keyboard.press('Escape');
    await selectInList(page, 'f-shape');
    expect(await designs(page)).toHaveLength(3);
    await page.evaluate(() => (window as unknown as { releaseWrite(): void }).releaseWrite());
    await expect(page.locator('.toast', { hasText: 'Cut 2 designs.' })).toBeVisible();
    expect((await designs(page)).map((d) => d.id)).toEqual([third.id]);
    await page.keyboard.press(`${mod}+Z`);
    expect(await designs(page)).toHaveLength(3);
    // The locked design was not copied either.
    await page.keyboard.press(`${mod}+V`);
    await expect(page.locator('.toast', { hasText: 'Pasted 2 designs.' })).toBeVisible();
  });

  test('a write that fails with the picture offers Copy without picture, and only then writes', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const original = navigator.clipboard.write.bind(navigator.clipboard);
      const w = window as unknown as { writes: string[][] };
      w.writes = [];
      navigator.clipboard.write = (items) => {
        const types = items.flatMap((i) => [...i.types]);
        w.writes.push(types);
        if (types.includes('image/png'))
          return Promise.reject(new DOMException('Image refused', 'NotAllowedError'));
        return original(items);
      };
    });
    await openApp(page);
    await addImages(page, ['f-shape.png']);
    await page.keyboard.press(`${mod}+C`);
    const offer = page.locator('.toast', { hasText: 'Could not copy' });
    await expect(offer).toBeVisible();
    const writes = (): Promise<string[][]> =>
      page.evaluate(() => (window as unknown as { writes: string[][] }).writes);
    expect(await writes()).toHaveLength(1);
    await offer.getByRole('button', { name: 'Copy without picture' }).click();
    await expect(page.locator('.toast', { hasText: 'Copied 1 design.' })).toBeVisible();
    expect((await writes())[1]).toEqual(['text/plain']);
    // The picture is skipped from now on for this image.
    await page.keyboard.press(`${mod}+C`);
    await expect.poll(async () => (await writes())[2]).toEqual(['text/plain']);
  });

  test('a plain image still pastes as an image; ordinary text does nothing', async ({ page }) => {
    await openApp(page);
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(40, 30);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d');
      ctx.fillStyle = '#c00';
      ctx.fillRect(5, 5, 20, 20);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    });
    await page.keyboard.press(`${mod}+V`);
    await expect.poll(async () => (await designs(page)).length).toBe(1);
    await page.evaluate(() => navigator.clipboard.writeText('just some words'));
    await page.keyboard.press(`${mod}+V`);
    await page.waitForTimeout(300);
    expect(await designs(page)).toHaveLength(1);
  });

  test('a damaged copy says so and changes nothing', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() =>
      navigator.clipboard.writeText('PrintSheet designs (1).\nPSHEET-CLIP1:AAAA%%%broken'),
    );
    await page.keyboard.press(`${mod}+V`);
    await expect(
      page.locator('.toast', { hasText: 'The copied designs are damaged' }),
    ).toBeVisible();
    expect(await designs(page)).toHaveLength(0);
  });

  test('nothing pastes onto the sheet while the Photo Editor is open', async ({ page }) => {
    await openApp(page);
    await addImages(page, ['f-shape.png']);
    await page.keyboard.press(`${mod}+C`);
    await expect(page.locator('.toast', { hasText: 'Copied 1 design.' })).toBeVisible();
    await selectInList(page, 'f-shape');
    await page.locator('#inspector .pe-open').click();
    await expect(page.locator('.pe')).toBeVisible();
    await page.keyboard.press(`${mod}+V`);
    await page.waitForTimeout(300);
    expect(await designs(page)).toHaveLength(1);
  });
});

test.describe('copy and paste on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('Copy from the More menu and Paste from the More sheet', async ({ page }) => {
    await openApp(page);
    await addImages(page, ['f-shape.png']);
    const [d] = await designs(page);
    if (!d) throw new Error('no design');
    await page.keyboard.press('Escape');
    await clickDesign(page, d);
    await page.locator('#phone-bar').getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Copy' }).click();
    await expect(page.locator('.toast', { hasText: 'Copied 1 design.' })).toBeVisible();
    await page.locator('#phone-bar').getByRole('button', { name: 'Deselect' }).click();
    await page.locator('#phone-bar').getByRole('button', { name: 'More', exact: true }).click();
    await page.locator('#phone-paste').click();
    await expect.poll(async () => (await designs(page)).length).toBe(2);
  });
});
