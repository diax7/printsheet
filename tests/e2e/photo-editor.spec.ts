/**
 * The Photo Editor, end to end on a computer (1440 × 900) and a phone (390 × 844): opening it,
 * the tools, compare, History, Undo, Cancel and Done. Results are read from the model through
 * `window.__printsheet`.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  addImages,
  clickDesign,
  collectErrors,
  designs,
  openApp,
  selectInList,
  showsOwnImages,
  state,
  typeField,
} from './helpers';
import type { ImageAsset } from '@/model/types';
import type { AppState } from '@/store/store';

const SHOTS = process.env['PE_SHOTS'];

/** The edit recipe of every image, by asset id. */
async function edits(page: Page): Promise<Record<string, ImageAsset['edit'] | null>> {
  return page.evaluate(() => {
    const s = (window as unknown as { __printsheet: { state(): AppState } }).__printsheet.state();
    return Object.fromEntries([...s.assets.values()].map((a) => [a.id, a.edit ?? null]));
  });
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/**
 * Adds the photo and opens the editor on it: from the inspector on a computer, from the bottom
 * bar's More menu on a phone.
 */
async function openEditor(page: Page, image = 'f-shape.png'): Promise<void> {
  await addImages(page, [image]);
  const phone = (page.viewportSize()?.width ?? 0) <= 820;
  if (phone) {
    const [d] = await designs(page);
    if (!d) throw new Error('no design');
    await page.keyboard.press('Escape');
    await clickDesign(page, d);
    await page.locator('#phone-bar').getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit photo' }).click();
  } else {
    await selectInList(page, image.replace(/\.\w+$/, ''));
    await page.locator('#inspector .pe-open').click();
  }
  await expect(page.locator('.pe')).toBeVisible();
  await expect(page.locator('.pe-busy')).toBeHidden();
  // The sheet's offer to remove backgrounds would cover the editor's controls: it closes.
  await expect(page.locator('.toast.has-action')).toHaveCount(0);
}

/** Selects the first design and opens the editor on it again. */
async function reopen(page: Page): Promise<void> {
  const phone = (page.viewportSize()?.width ?? 0) <= 820;
  const [d] = await designs(page);
  if (!d) throw new Error('no design');
  await clickDesign(page, d);
  if (phone) {
    await page.locator('#phone-bar').getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit photo' }).click();
  } else {
    await page.locator('#inspector .pe-open').click();
  }
  await expect(page.locator('.pe')).toBeVisible();
  await expect(page.locator('.pe-busy')).toBeHidden();
}

/** The stage's pixel at a point given as fractions of its size. */
async function stagePixel(page: Page, fx: number, fy: number): Promise<number[]> {
  return page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('.pe-canvas');
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return [];
      const px = Math.floor(canvas.width * (x ?? 0));
      const py = Math.floor(canvas.height * (y ?? 0));
      return Array.from(ctx.getImageData(px, py, 1, 1).data);
    },
    [fx, fy],
  );
}

/** A point in the middle of white-logo's ring once its white margin is trimmed (280 px wide). */
const RING: [number, number] = [0.5, 0.5 + 110 / 280];

/** Alpha of the pixels of an asset's image at points given as fractions of its size. */
async function assetAlpha(
  page: Page,
  assetId: string,
  points: Array<[number, number]>,
): Promise<number[]> {
  return page.evaluate(
    async ([id, at]) => {
      const s = (window as unknown as { __printsheet: { state(): AppState } }).__printsheet.state();
      const asset = s.assets.get(id);
      if (!asset) return [];
      const bitmap = await createImageBitmap(asset.blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return [];
      ctx.drawImage(bitmap, 0, 0);
      return at.map(([fx, fy]) => {
        const x = Math.min(bitmap.width - 1, Math.floor(bitmap.width * fx));
        const y = Math.min(bitmap.height - 1, Math.floor(bitmap.height * fy));
        return ctx.getImageData(x, y, 1, 1).data[3] ?? -1;
      });
    },
    [assetId, points] as const,
  );
}

/** How many pixels of an asset's image are neither clear nor solid. */
async function softPixels(page: Page, assetId: string): Promise<number> {
  return page.evaluate(async (id) => {
    const s = (window as unknown as { __printsheet: { state(): AppState } }).__printsheet.state();
    const asset = s.assets.get(id);
    if (!asset) return -1;
    const bitmap = await createImageBitmap(asset.blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return -1;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let soft = 0;
    for (let i = 3; i < data.length; i += 4) soft += data[i] && data[i] !== 255 ? 1 : 0;
    return soft;
  }, assetId);
}

/** How many pixels of the stage's middle row are white. */
async function whiteOnMiddleRow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pe-canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return -1;
    const row = ctx.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;
    let white = 0;
    for (let i = 0; i < row.length; i += 4)
      white += row[i] === 255 && row[i + 1] === 255 && row[i + 2] === 255 ? 1 : 0;
    return white;
  });
}

/** The distinct RGBA values of an asset's pixels that are not clear. */
async function inkedColours(page: Page, assetId: string): Promise<string[]> {
  return page.evaluate(async (id) => {
    const s = (window as unknown as { __printsheet: { state(): AppState } }).__printsheet.state();
    const asset = s.assets.get(id);
    if (!asset) return [];
    const bitmap = await createImageBitmap(asset.blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const seen = new Set<string>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]) seen.add(Array.from(data.subarray(i, i + 4)).join(','));
    }
    return [...seen];
  }, assetId);
}

/** The page point over the first stage pixel along the middle row near `colour`. */
async function stagePointWhere(
  page: Page,
  colour: [number, number, number],
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate((want) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pe-canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return null;
    const y = Math.floor(canvas.height / 2);
    const row = ctx.getImageData(0, y, canvas.width, 1).data;
    const rect = canvas.getBoundingClientRect();
    for (let x = 0; x < canvas.width; x++) {
      const i = x * 4;
      const near = want.every((c, k) => Math.abs((row[i + k] ?? 0) - c) <= 4);
      // Twelve matching pixels in a row: the middle of the band, never its blended edge.
      if (near && want.every((c, k) => Math.abs((row[i + 48 + k] ?? 0) - c) <= 4))
        return {
          x: rect.left + ((x + 6) * rect.width) / canvas.width,
          y: rect.top + (y * rect.height) / canvas.height,
        };
    }
    return null;
  }, colour);
  if (!point) throw new Error(`no stage pixel near ${colour.join(', ')}`);
  return point;
}

/**
 * The page point over a square image at fractions of its size, with the stage at Fit: the
 * image is centred with a 16 px margin on its shorter side.
 */
async function stageAt(page: Page, fx: number, fy: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('.pe-canvas').boundingBox();
  if (!box) throw new Error('no stage canvas');
  const side = Math.min(box.width, box.height) - 32;
  const left = box.x + (box.width - side) / 2;
  const top = box.y + (box.height - side) / 2;
  return { x: left + side * fx, y: top + side * fy };
}

/** The stage's pixel over a square image at fractions of its size, with the stage at Fit. */
async function imagePixel(page: Page, fx: number, fy: number): Promise<number[]> {
  const box = await page.locator('.pe-canvas').boundingBox();
  if (!box) throw new Error('no stage canvas');
  const at = await stageAt(page, fx, fy);
  return stagePixel(page, (at.x - box.x) / box.width, (at.y - box.y) / box.height);
}

/** One mouse drag across the stage, from and to fractions of the image. */
async function dragOnStage(
  page: Page,
  from: [number, number],
  to: [number, number],
): Promise<void> {
  const a = await stageAt(page, ...from);
  const b = await stageAt(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

for (const size of [
  { name: 'computer', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test.describe(`Photo Editor on a ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('opens on the image and closes with no change', async ({ page }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page);
      await shot(page, `${size.name}-open`);
      await expect(page.locator('#app')).toHaveAttribute('inert', '');
      await expect(page.locator('.pe-title')).toHaveText('f-shape');
      await page.locator('.pe-top .icon-btn[aria-label^="Close"]').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
      expect(errors).toEqual([]);
    });

    test('adjust, Apply, Done puts an edited image on the sheet in one undo', async ({ page }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page);
      const before = (await designs(page))[0];
      await page.locator('.pe-tool-btn[data-tool="adjust"]').click();
      await page.locator('.pe-slider', { hasText: 'Brightness' }).locator('.pe-number').fill('40');
      await page
        .locator('.pe-slider', { hasText: 'Brightness' })
        .locator('.pe-number')
        .press('Tab');
      await shot(page, `${size.name}-adjust`);
      await page.locator('.pe-apply').click();
      await expect(page.locator('.pe-step')).toHaveCount(2);
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect(after?.assetId).not.toBe(before?.assetId);
      expect([after?.widthMm, after?.heightMm, after?.xMm]).toEqual([
        before?.widthMm,
        before?.heightMm,
        before?.xMm,
      ]);
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.originalId).toBe(before?.assetId);
      expect(recipe?.steps).toMatchObject([{ tool: 'adjust', brightness: 40 }]);
      await page.keyboard.press('Control+z');
      expect((await designs(page))[0]?.assetId).toBe(before?.assetId);
      expect(errors).toEqual([]);
    });

    test('Cancel with changes asks, Discard closes without touching the sheet', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page);
      const sheet = (await state(page)).sheet;
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      await page.locator('.pe-tool .btn', { hasText: 'Rotate 90°' }).click();
      await expect(page.locator('.pe-step')).toHaveCount(2);
      await page.locator('.pe-top .icon-btn[aria-label^="Close"]').click();
      await expect(page.locator('#confirm-dialog')).toContainText('Discard 1 change?');
      await page.locator('#confirm-dialog button', { hasText: 'Keep editing' }).click();
      await expect(page.locator('.pe')).toBeVisible();
      await page.locator('.pe-top .icon-btn[aria-label^="Close"]').click();
      await page.locator('#confirm-dialog button', { hasText: 'Discard' }).click();
      await expect(page.locator('.pe')).toHaveCount(0);
      expect((await state(page)).sheet).toEqual(sheet);
    });

    test('History remove brings the image back to its earlier pixels', async ({ page }) => {
      await openApp(page);
      await openEditor(page);
      await page.waitForTimeout(100);
      const original = await stagePixel(page, 0.5, 0.5);
      await page.locator('.pe-tool-btn[data-tool="adjust"]').click();
      const field = page.locator('.pe-slider', { hasText: 'Brightness' }).locator('.pe-number');
      await field.fill('-100');
      await field.press('Tab');
      await page.locator('.pe-apply').click();
      await expect.poll(() => stagePixel(page, 0.5, 0.5)).not.toEqual(original);
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await page.locator('.pe-step-btn', { hasText: 'Remove' }).click();
      await expect.poll(() => stagePixel(page, 0.5, 0.5)).toEqual(original);
      await page.keyboard.press('Control+z');
      await expect(page.locator('.pe-step')).toHaveCount(2);
    });

    test('hold to compare shows the photo as it was', async ({ page }) => {
      await openApp(page);
      await openEditor(page);
      await page.locator('.pe-tool-btn[data-tool="adjust"]').click();
      const field = page.locator('.pe-slider', { hasText: 'Brightness' }).locator('.pe-number');
      await field.fill('-100');
      await field.press('Tab');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-top .icon-btn[aria-label^="Compare"]').click();
      await expect(page.locator('.pe-stage')).toHaveClass(/is-before/);
      await expect(page.locator('.pe-top .icon-btn[aria-label^="Compare"]')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const box = await page.locator('.pe-stage').boundingBox();
      if (!box) throw new Error('no stage');
      await page.locator('.pe-top .icon-btn[aria-label^="Compare"]').click();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await expect(page.locator('.pe-stage')).toHaveClass(/is-before/);
      await page.mouse.up();
      await expect(page.locator('.pe-stage')).not.toHaveClass(/is-before/);
    });

    test('crop, Apply, Done shrinks the design on the sheet with no jump', async ({ page }) => {
      await openApp(page);
      await openEditor(page);
      const before = (await designs(page))[0];
      if (!before) throw new Error('no design');
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      const sizeOf = async (): Promise<number[]> =>
        ((await page.locator('.pe-readout').textContent()) ?? '').match(/\d+/g)?.map(Number) ?? [];
      const [w = 0, h = 0] = await sizeOf();
      const handle = page.locator('.pe-handle-se');
      const box = await handle.boundingBox();
      const frame = await page.locator('.pe-crop').boundingBox();
      if (!box || !frame) throw new Error('no crop frame');
      // Drag the bottom-right corner to the middle: the top-left quarter stays.
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2, { steps: 5 });
      await page.mouse.up();
      await expect
        .poll(async () => (await sizeOf()).map((v, i) => Math.abs(v - [w, h][i]! / 2) <= 1))
        .toEqual([true, true]);
      await shot(page, `${size.name}-crop`);
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      if (!after) throw new Error('no design');
      // The kept quarter prints where it did: same top-left corner, same millimetres per pixel.
      const [cw = 0, ch = 0] = [after.widthMm / before.widthMm, after.heightMm / before.heightMm];
      expect(Math.abs(cw - 0.5)).toBeLessThan(1 / w + 1e-9);
      expect(Math.abs(ch - 0.5)).toBeLessThan(1 / h + 1e-9);
      expect(after.xMm - after.widthMm / 2).toBeCloseTo(before.xMm - before.widthMm / 2, 6);
      expect(after.yMm - after.heightMm / 2).toBeCloseTo(before.yMm - before.heightMm / 2, 6);
      // The sheet and the list show the cropped picture at once, not the old one until a reload.
      expect(await showsOwnImages(page)).toEqual([true]);
      await expect(page.locator('#design-list img.thumb')).toHaveCount(1);
    });

    test('a preview that cannot be made never blocks Done: the sheet marks the design', async ({
      page,
    }) => {
      // From the moment the flag is set, the browser refuses to draw any image (as an iPhone
      // can for a very large one).
      await page.addInitScript(() => {
        const real = window.createImageBitmap.bind(window);
        (window as unknown as { createImageBitmap: unknown }).createImageBitmap = (
          ...args: Parameters<typeof createImageBitmap>
        ) =>
          (window as unknown as { failBitmaps?: boolean }).failBitmaps
            ? Promise.reject(new Error('no memory'))
            : real(...args);
      });
      await openApp(page);
      await openEditor(page);
      const before = (await designs(page))[0];
      if (!before) throw new Error('no design');
      await page.keyboard.press('o');
      await page.locator('.pe-apply').click();
      await page.evaluate(() => {
        (window as unknown as { failBitmaps: boolean }).failBitmaps = true;
      });
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect(after?.assetId).not.toBe(before.assetId);
      await expect(
        page.locator('.toast', { hasText: 'could not be shown on screen. It is marked in red' }),
      ).toBeVisible();
      expect(await showsOwnImages(page)).toEqual([false]);
    });

    test('Edges rounds the corners in pixels; Done, reload and History keep it', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page, 'opaque.png');
      await page.locator('.pe-tool-btn[data-tool="edges"]').click();
      const radius = page.locator('.pe-slider', { hasText: 'Round corners' }).locator('.pe-number');
      await radius.fill('40');
      await radius.press('Tab');
      await shot(page, `${size.name}-edges-round`);
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      if (!after) throw new Error('no design');
      expect((await edits(page))[after.assetId]?.steps).toMatchObject([
        { tool: 'edges', shrink: 1, fringe: true, round: 40 },
      ]);
      // The corners are clear, the middle and the middle of each side solid.
      expect(
        await assetAlpha(page, after.assetId, [
          [0, 0],
          [0.999, 0],
          [0, 0.999],
          [0.999, 0.999],
          [0.5, 0.5],
          [0.5, 0.01],
          [0.01, 0.5],
        ]),
      ).toEqual([0, 0, 0, 0, 255, 255, 255]);
      expect(await showsOwnImages(page)).toEqual([true]);
      await expect(page.locator('#save-status')).toHaveText('Saved in this browser');
      await page.reload();
      await expect(page.locator('#save-status')).toHaveText('Restored your last sheet');
      const restored = (await designs(page))[0];
      expect((await edits(page))[restored?.assetId ?? '']?.steps).toMatchObject([
        { tool: 'edges', round: 40 },
      ]);
      await reopen(page);
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await page.locator('.pe-step-btn', { hasText: 'Edit' }).first().click();
      await expect(radius).toHaveValue('40');
      await expect(page.locator('.pe-tool-body button', { hasText: 'Circle' })).toHaveCount(0);
    });

    test('Circle crops the middle square and rounds it fully, in one undo', async ({ page }) => {
      await openApp(page);
      await openEditor(page, 'opaque.png');
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      const rows = await page.locator('.pe-step-pick').count();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await page.locator('.pe-tool-btn[data-tool="edges"]').click();
      // With the tool's defaults (shrink 1 px, fringe) the panel has a pending step of its
      // own: Circle must not add it too.
      await page.getByRole('button', { name: 'Circle', exact: true }).click();
      // One tap is the whole result: no tool stays open to add its own step at Done.
      await expect(page.locator('.pe-apply')).toBeHidden();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await expect(page.locator('.pe-step-pick')).toHaveCount(rows + 2);
      await page.keyboard.press('Control+z');
      await expect(page.locator('.pe-step-pick')).toHaveCount(rows);
      await page.keyboard.press('Control+Shift+z');
      await expect(page.locator('.pe-step-pick')).toHaveCount(rows + 2);
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      if (!after) throw new Error('no design');
      // opaque.png is 400 x 300: the middle 300 px square, rounded by half its side.
      expect((await edits(page))[after.assetId]?.steps).toMatchObject([
        { tool: 'crop', rect: { x: 50, y: 0, w: 300, h: 300 } },
        { tool: 'edges', shrink: 1, fringe: true, round: 150 },
      ]);
      expect((await edits(page))[after.assetId]?.steps).toHaveLength(2);
      const asset = (await state(page)).assets.find((a) => a.id === after.assetId);
      expect(asset?.widthPx).toBe(asset?.heightPx);
      expect(
        await assetAlpha(page, after.assetId, [
          [0.05, 0.05],
          [0.95, 0.95],
          [0.5, 0.5],
          [0.5, 0.02],
        ]),
      ).toEqual([0, 0, 255, 255]);
    });

    test('reload mid-edit offers to continue at the same step', async ({ page }) => {
      await openApp(page);
      await openEditor(page);
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      await page.locator('.pe-tool .btn', { hasText: 'Rotate 90°' }).click();
      await page.locator('.pe-tool .btn', { hasText: 'Rotate 90°' }).click();
      await expect(page.locator('.pe-step')).toHaveCount(3);
      // The session is saved half a second after the last change.
      await page.waitForTimeout(800);
      await page.reload();
      await page.waitForSelector('body[data-ready="true"]');
      await page
        .locator('.toast', { hasText: 'Continue editing "f-shape"?' })
        .getByRole('button', { name: 'Continue' })
        .click();
      await expect(page.locator('.pe')).toBeVisible();
      await expect(page.locator('.pe-step')).toHaveCount(3);
      await expect(page.locator('.pe-tool-btn[data-tool="crop"]')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.keyboard.press('Control+z');
      await expect(page.locator('.pe-step')).toHaveCount(1);
    });

    test('undo on the sheet shows the older recipe; Done, reload, reopen shows History intact', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page);
      await expect(page.locator('.pe')).toHaveAttribute('data-engine', 'worker');
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      await page.locator('.pe-tool .btn', { hasText: 'Rotate 90°' }).click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      // A second edit on top: 2 steps.
      await reopen(page);
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      await page.locator('.pe-tool .btn', { hasText: 'Flip' }).click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      // One sheet undo puts the first edit back, and the editor shows its recipe.
      await page.keyboard.press('Control+z');
      await reopen(page);
      await expect(page.locator('.pe-step')).toHaveCount(2);
      await page.locator('.pe-top .icon-btn[aria-label^="Close"]').click();
      await page.keyboard.press('Control+Shift+z');
      await page.waitForTimeout(800);
      await page.reload();
      await page.waitForSelector('body[data-ready="true"]');
      await reopen(page);
      await expect(page.locator('.pe-step')).toHaveCount(3);
    });

    test('Trim to design matches the ink box, and a slider double-click resets it', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      const whole = await page.locator('.pe-readout').textContent();
      await page.locator('.pe-tool .btn', { hasText: 'Trim to design' }).click();
      // An imported image is already trimmed to its ink: the frame stays on the whole image.
      await expect(page.locator('.pe-readout')).toHaveText(whole ?? '');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-tool-btn[data-tool="adjust"]').click();
      const slider = page.locator('.pe-slider', { hasText: 'Contrast' });
      await slider.locator('.pe-number').fill('55');
      await slider.locator('.pe-number').press('Tab');
      await expect(slider.locator('.pe-range')).toHaveValue('55');
      await slider.locator('.pe-range').dblclick();
      await expect(slider.locator('.pe-number')).toHaveValue('0');
    });

    test('Done asks about copies: only this one, or all of them', async ({ page }) => {
      await openApp(page);
      await openEditor(page);
      await page.locator('.pe-top .icon-btn[aria-label^="Close"]').click();
      await page.keyboard.press('Control+d');
      await expect.poll(async () => (await designs(page)).length).toBe(2);
      await reopen(page);
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      await page.locator('.pe-tool .btn', { hasText: 'Rotate 90°' }).click();
      await page.locator('.pe-done').click();
      await expect(page.locator('#confirm-dialog h2')).toHaveText(
        'This image is on the sheet 2 times',
      );
      await page.locator('#confirm-dialog button', { hasText: 'Only this one' }).click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const ids = new Set((await designs(page)).map((d) => d.assetId));
      expect(ids.size).toBe(2);
      // Change all: both designs on the new image, one sheet undo.
      await page.keyboard.press('Control+z');
      await reopen(page);
      await page.locator('.pe-tool-btn[data-tool="crop"]').click();
      await page.locator('.pe-tool .btn', { hasText: 'Flip' }).click();
      await page.locator('.pe-done').click();
      await page.locator('#confirm-dialog button', { hasText: 'Change all 2' }).click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const all = (await designs(page)).map((d) => d.assetId);
      expect(new Set(all).size).toBe(1);
      expect((await edits(page))[all[0] ?? '']?.steps).toHaveLength(1);
    });

    test('a halftone-only Done on all copies sets the look on each, in one undo, same image', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page, 'glow.png');
      await page.locator('.pe-top .icon-btn[aria-label^="Close"]').click();
      await page.keyboard.press('Control+d');
      await expect.poll(async () => (await designs(page)).length).toBe(2);
      const before = await designs(page);
      await reopen(page);
      await page.locator('.pe-tool-btn[data-tool="halftone"]').click();
      await page.locator('.pe-look[data-look="vintage"]').click();
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await page.locator('#confirm-dialog button', { hasText: 'Change all 2' }).click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = await designs(page);
      expect(after.map((d) => d.assetId)).toEqual(before.map((d) => d.assetId));
      expect(after.map((d) => d.halftone?.look)).toEqual(['vintage', 'vintage']);
      await page.keyboard.press('Control+z');
      expect((await designs(page)).map((d) => d.halftone)).toEqual([undefined, undefined]);
    });

    test('no sideways overflow', async ({ page }) => {
      await openApp(page);
      await openEditor(page);
      for (const tool of [
        'crop',
        'background',
        'edges',
        'knockout',
        'transparency',
        'adjust',
        'halftone',
      ]) {
        await page.locator(`.pe-tool-btn[data-tool="${tool}"]`).click();
        const overflow = await page.evaluate(() => {
          const pe = document.querySelector('.pe');
          return pe ? pe.scrollWidth - pe.clientWidth : -1;
        });
        expect(overflow).toBe(0);
        await page.locator('.pe-apply').click();
      }
    });

    test('look thumbnails render from the image and Clean fades is chosen on open', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'glow.png');
      await page.locator('.pe-tool-btn[data-tool="halftone"]').click();
      await expect(page.locator('.pe-look[data-look="clean-fades"]')).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(page.locator('.pe-look')).toHaveCount(5);
      // Every thumbnail is drawn from the photo; the screened ones hold only solid or clear ink.
      await expect
        .poll(() =>
          page.evaluate(() =>
            [...document.querySelectorAll<HTMLCanvasElement>('.pe-look-thumb')].map((c) => {
              const data = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? [];
              let inked = 0;
              let soft = 0;
              for (let i = 3; i < data.length; i += 4) {
                inked += data[i] ? 1 : 0;
                soft += data[i] && data[i] !== 255 ? 1 : 0;
              }
              return { look: c.closest<HTMLElement>('.pe-look')?.dataset['look'], inked, soft };
            }),
          ),
        )
        .toEqual([
          expect.objectContaining({ look: 'none' }),
          { look: 'clean-fades', inked: expect.any(Number), soft: 0 },
          { look: 'soft-feel', inked: expect.any(Number), soft: 0 },
          { look: 'vintage', inked: expect.any(Number), soft: 0 },
          { look: 'fine-detail', inked: expect.any(Number), soft: 0 },
        ]);
      const counts = await page.$$eval('.pe-look-thumb', (all) =>
        all.map((c) => (c as HTMLCanvasElement).width * (c as HTMLCanvasElement).height),
      );
      expect(Math.min(...counts)).toBeGreaterThan(1000);
      await page.locator('.pe-look[data-look="fine-detail"]').click();
      await expect(page.locator('.pe-halftone .hint')).toHaveText('Print the test strip first.');
      await page.locator('.pe-look[data-look="vintage"]').click();
      await expect(page.locator('.pe-halftone .hint')).toBeHidden();
      await shot(page, `${size.name}-halftone`);
      expect(errors).toEqual([]);
    });

    test('Halftone, Apply, Done sets the look in one undo, keeps the image, survives a reload', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'glow.png');
      const before = (await designs(page))[0];
      await page.locator('.pe-tool-btn[data-tool="halftone"]').click();
      await page.locator('.pe-look[data-look="vintage"]').click();
      await page.locator('.shirt-chip[data-shirt="#1f2a44"]').click();
      await page.locator('.pe-apply').click();
      await expect(page.locator('.pe-step-halftone')).toHaveText(/Halftone: Vintage/);
      // The session is saved half a second after the last change.
      await page.waitForTimeout(800);
      await page.reload();
      await page.waitForSelector('body[data-ready="true"]');
      await page
        .locator('.toast', { hasText: 'Continue editing "glow"?' })
        .getByRole('button', { name: 'Continue' })
        .click();
      await expect(page.locator('.pe-busy')).toBeHidden();
      await expect(page.locator('.pe-step-halftone')).toHaveText(/Halftone: Vintage/);
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect(after?.assetId).toBe(before?.assetId);
      expect(after?.halftone).toMatchObject({ look: 'vintage', shirt: '#1f2a44', mode: 'whole' });
      await page.keyboard.press('Control+z');
      expect((await designs(page))[0]?.halftone).toBeUndefined();
      expect(errors).toEqual([]);
    });

    test('a pixel step and a halftone save together in one undo; Remove takes the halftone off', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page, 'glow.png');
      const before = (await designs(page))[0];
      await page.locator('.pe-tool-btn[data-tool="adjust"]').click();
      await page.locator('.pe-slider', { hasText: 'Contrast' }).locator('.pe-number').fill('20');
      await page.locator('.pe-slider', { hasText: 'Contrast' }).locator('.pe-number').press('Tab');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-tool-btn[data-tool="halftone"]').click();
      await page.locator('.pe-more summary').click();
      const dot = page
        .locator('.pe-slider', { hasText: 'holds dots down to' })
        .locator('.pe-number');
      await dot.fill('0.6');
      await dot.press('Tab');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect(after?.assetId).not.toBe(before?.assetId);
      expect(after?.halftone).toMatchObject({ look: 'clean-fades', minDotMm: 0.6 });
      // The calibration is kept for the next look.
      expect(
        await page.evaluate(() => JSON.parse(localStorage.getItem('printsheet:prefs:v1') ?? '{}')),
      ).toMatchObject({ smallestDotMm: 0.6 });
      await page.keyboard.press('Control+z');
      const undone = (await designs(page))[0];
      expect([undone?.assetId, undone?.halftone]).toEqual([before?.assetId, undefined]);
      await page.keyboard.press('Control+Shift+z');
      await reopen(page);
      if ((page.viewportSize()?.width ?? 0) <= 820)
        await page.locator('.pe-history-toggle').click();
      await page.getByRole('button', { name: 'Remove halftone' }).click();
      await expect(page.locator('.pe-step-halftone')).toHaveCount(0);
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      expect((await designs(page))[0]?.halftone).toBeUndefined();
    });

    test('Background finds the white border, removes it from the edges and keeps the enclosed white', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'white-logo.png');
      const before = (await designs(page))[0];
      await page.locator('.pe-tool-btn[data-tool="background"]').click();
      const auto = page.locator('.pe-colour[data-source="auto"]');
      await expect(auto).toBeEnabled();
      await expect(auto).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.pe-hex')).toHaveValue('#ffffff');
      await expect(page.getByText('No background colour at the edges')).toBeHidden();
      await shot(page, `${size.name}-background`);
      await page.locator('.pe-apply').click();
      await expect(page.locator('.pe-step-pick', { hasText: 'Remove background' })).toHaveCount(1);
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      // The white margin is trimmed away; the ring prints where it printed.
      // Within half a pixel: the soft edge can trim one more pixel on one side.
      expect(after?.xMm ?? 0).toBeCloseTo(before?.xMm ?? 0, 1);
      expect(after?.yMm ?? 0).toBeCloseTo(before?.yMm ?? 0, 1);
      expect((after?.widthMm ?? 0) / (before?.widthMm ?? 1)).toBeCloseTo(280 / 400, 1);
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([
        { tool: 'background', colour: '#ffffff', mode: 'edges', tolerance: 20, soft: true },
      ]);
      // Outside the ring is clear; the ring and the white eye inside it stay.
      expect(
        await assetAlpha(page, after?.assetId ?? '', [[0.02, 0.02], RING, [0.5, 0.5]]),
      ).toEqual([0, 255, 255]);
      await page.keyboard.press('Control+z');
      expect((await designs(page))[0]?.assetId).toBe(before?.assetId);
      expect(errors).toEqual([]);
    });

    test('the eyedropper picks the pixel under the loupe', async ({ page }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'white-logo.png');
      await page.locator('.pe-tool-btn[data-tool="background"]').click();
      await expect(page.locator('.pe-colour[data-source="auto"]')).toBeEnabled();
      // The stage shows the photo as it is before this tool; find the ring's red on it.
      await page.locator('.pe-colour[data-source="black"]').click();
      await expect(page.locator('.pe-hex')).toHaveValue('#000000');
      await expect.poll(() => stagePixel(page, 0.5, 0.5).then((p) => p[3])).toBe(255);
      const pick = page.locator('.pe-pick');
      await pick.click();
      await expect(pick).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.pe-overlay')).toHaveClass(/is-picking/);
      const red = await stagePointWhere(page, [210, 30, 40]);
      await page.mouse.move(red.x, red.y);
      await page.mouse.down();
      await expect(page.locator('.pe-loupe')).toBeVisible();
      await page.mouse.up();
      await expect(page.locator('.pe-loupe')).toBeHidden();
      await expect(pick).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('.pe-hex')).toHaveValue('#d21e28');
      await expect(page.locator('.pe-colour[aria-checked="true"]')).toHaveCount(0);
      await expect(pick).toHaveAccessibleName('Pick colour from the photo, picked #d21e28');
      await expect(pick.locator('.pe-colour-swatch')).toBeVisible();
      await page.locator('.pe-colour[data-source="white"]').click();
      await expect(pick.locator('.pe-colour-swatch')).toBeHidden();
      expect(errors).toEqual([]);
    });

    test('Background says so when the edges have no one colour', async ({ page }) => {
      await openApp(page);
      await openEditor(page, 'photo.jpg');
      await page.locator('.pe-tool-btn[data-tool="background"]').click();
      await expect(page.getByText('No background colour at the edges')).toBeVisible();
      await expect(page.locator('.pe-colour[data-source="auto"]')).toBeDisabled();
      await page.locator('.pe-colour[data-source="white"]').click();
      await expect(page.locator('.pe-hex')).toHaveValue('#ffffff');
    });

    test('Edges and Knockout each add one step with their settings', async ({ page }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'white-logo.png');
      await page.locator('.pe-tool-btn[data-tool="background"]').click();
      await expect(page.locator('.pe-hex')).toHaveValue('#ffffff');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-tool-btn[data-tool="edges"]').click();
      await page.locator('[data-group="pe-edges-shrink"][data-value="2"]').click();
      await shot(page, `${size.name}-edges`);
      await page.locator('.pe-apply').click();
      await page.locator('.pe-tool-btn[data-tool="knockout"]').click();
      await page.locator('[data-group="pe-knockout-colour"][data-value="white"]').click();
      await shot(page, `${size.name}-knockout`);
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([
        { tool: 'background' },
        { tool: 'edges', shrink: 2, fringe: true },
        { tool: 'knockout', colour: 'white', tolerance: 10, fade: 30 },
      ]);
      // White knocked out: the eye is clear now; the ring stays.
      expect(await assetAlpha(page, after?.assetId ?? '', [[0.5, 0.5], RING])).toEqual([0, 255]);
      expect(errors).toEqual([]);
    });

    test('Transparency counts the soft pixels, offers Halftone, and Make solid leaves none', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'glow.png');
      await page.locator('.pe-tool-btn[data-tool="transparency"]').click();
      await expect(page.locator('.pe-readout')).toHaveText(/^Soft pixels: \d+% of the design$/);
      const instead = page.getByRole('button', { name: 'Use halftone instead' });
      await expect(instead).toBeVisible();
      // The soft pixels show in magenta.
      await shot(page, `${size.name}-transparency`);
      await instead.click();
      await expect(page.locator('.pe-halftone')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel this tool (Esc)' }).click();
      await page.locator('.pe-tool-btn[data-tool="transparency"]').click();
      await page.locator('[data-group="pe-transparency-fix"][data-value="solid"]').click();
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([
        { tool: 'transparency', mode: 'solid', threshold: 128 },
      ]);
      expect(await softPixels(page, after?.assetId ?? '')).toBe(0);
      expect(errors).toEqual([]);
    });

    test('White ink view shows the ink in white on dark film', async ({ page }) => {
      await openApp(page);
      await openEditor(page, 'glow.png');
      await page.getByRole('button', { name: 'White ink view' }).click();
      await expect(page.getByRole('button', { name: 'White ink view' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      // The disc's opaque middle prints white ink.
      await expect.poll(() => stagePixel(page, 0.5, 0.5)).toEqual([255, 255, 255, 255]);
    });

    test('Erase and Restore: each drag is one step, and Restore brings back what Background took', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'white-logo.png');
      await page.locator('.pe-tool-btn[data-tool="background"]').click();
      await expect(page.locator('.pe-hex')).toHaveValue('#ffffff');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-tool-btn[data-tool="erase"]').click();
      const mode = (value: string) =>
        page.locator(`[data-group="pe-erase-mode"][data-value="${value}"]`);
      await expect(mode('erase')).toHaveAttribute('aria-checked', 'true');
      // Across the bottom of the ring, then back over the cleared middle with Restore.
      const ringY = 0.5 + 110 / 400;
      await dragOnStage(page, [0.47, ringY], [0.53, ringY]);
      await mode('restore').click();
      await dragOnStage(page, [0.47, 0.5], [0.53, 0.5]);
      // The tool reopened after each stroke, keeping its mode.
      await expect(mode('restore')).toHaveAttribute('aria-checked', 'true');
      await shot(page, `${size.name}-erase`);
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([
        { tool: 'background' },
        { tool: 'brush', mode: 'erase' },
        { tool: 'brush', mode: 'restore' },
      ]);
      expect(await assetAlpha(page, after?.assetId ?? '', [[0.5, 0.5], RING])).toEqual([255, 0]);
      expect(errors).toEqual([]);
    });

    test('Tap area clears only the tapped region, and two quick taps keep the zoom', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'white-logo.png');
      await page.locator('.pe-tool-btn[data-tool="erase"]').click();
      await page.locator('[data-group="pe-erase-mode"][data-value="area"]').click();
      await expect(page.locator('#pe-erase-tolerance')).toBeVisible();
      const zoom = await page.locator('.pe .zoom-value').textContent();
      const middle = await stageAt(page, 0.5, 0.5);
      const corner = await stageAt(page, 0.05, 0.05);
      await page.mouse.click(middle.x, middle.y);
      await page.mouse.click(corner.x, corner.y);
      await expect(page.locator('.pe .zoom-value')).toHaveText(zoom ?? '');
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([
        { tool: 'area', colour: '#ffffff', tolerance: 15 },
        { tool: 'area', colour: '#ffffff', tolerance: 15 },
      ]);
      // Both whites are gone and the ring stays: the image is trimmed to the ring.
      expect(await assetAlpha(page, after?.assetId ?? '', [[0.5, 0.5], RING])).toEqual([0, 255]);
      expect(errors).toEqual([]);
    });

    test('Fix for print removes faint specks and prints the glow as dots, in one undo', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'glow-specks.png');
      const before = (await designs(page))[0];
      await page.locator('.pe-tool-btn[data-tool="fix"]').click();
      const fixes = page.locator('.pe-tool-body label.checkbox');
      await expect(fixes.first()).toBeVisible();
      await expect(fixes).toHaveText([
        'Remove 43 faint specks',
        'Print the soft parts as halftone dots',
      ]);
      await shot(page, `${size.name}-fix-for-print`);
      await page.locator('.pe-apply').click();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await expect(page.locator('.pe-step-pick')).toHaveCount(2);
      await expect(page.locator('.pe-step-halftone')).toHaveText(/Halftone: Clean fades/);
      // One undo takes the steps and the halftone off together.
      await page.keyboard.press('Control+z');
      await expect(page.locator('.pe-step-pick')).toHaveCount(1);
      await expect(page.locator('.pe-step-halftone')).toHaveCount(0);
      await page.keyboard.press('Control+Shift+z');
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect(after?.assetId).not.toBe(before?.assetId);
      expect(after?.halftone).toMatchObject({ look: 'clean-fades', mode: 'soft' });
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([{ tool: 'specks', maxAlpha: 40 }]);
      // The specks are gone, so the image is trimmed to the glow.
      expect((after?.widthMm ?? 0) / (before?.widthMm ?? 1)).toBeLessThan(0.95);
      expect(errors).toEqual([]);
    });

    test('Fix for print: a fix switched off shows its pixels again and is not applied', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page, 'white-logo.png');
      // White outside the ring, over a black stage so its removal shows.
      await page.getByRole('button', { name: 'Black shirt' }).click();
      const border = await imagePixel(page, 0.5, 0.06);
      await page.locator('.pe-tool-btn[data-tool="fix"]').click();
      const fix = page.locator('.pe-tool-body label.checkbox', {
        hasText: 'Remove the white background',
      });
      await expect(fix).toBeVisible();
      await expect.poll(() => imagePixel(page, 0.5, 0.06)).not.toEqual(border);
      await fix.locator('input').uncheck();
      await expect.poll(() => imagePixel(page, 0.5, 0.06)).toEqual(border);
      // The edge clean-up only follows the background removal: it goes off with it.
      const edge = page.locator('.pe-tool-body label.checkbox', { hasText: 'Clean the edge' });
      await expect(edge.locator('input')).toBeDisabled();
      await page.locator('.pe-apply').click();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      // Only the Original row: nothing was added.
      await expect(page.locator('.pe-step-pick')).toHaveCount(1);
    });

    test('Fix for print removes faint specks; a clean image has nothing to fix', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'specks.png');
      await page.locator('.pe-tool-btn[data-tool="fix"]').click();
      await expect(page.locator('.pe-tool-body label.checkbox')).toHaveText([
        'Remove 64 faint specks',
      ]);
      await page.locator('.pe-apply').click();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await expect(page.locator('.pe-step-pick', { hasText: 'Remove faint specks' })).toHaveCount(
        1,
      );
      // Specks come only from Fix for print: History can remove the step but not open it.
      await expect(page.getByRole('button', { name: /^Edit Remove faint specks/ })).toHaveCount(0);
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await page.locator('.pe-tool-btn[data-tool="fix"]').click();
      await expect(page.locator('.pe-tool-body .pe-readout')).toHaveText('Nothing to fix');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      // Only the square is left: the specks are gone and the image is trimmed to it.
      expect(await softPixels(page, after?.assetId ?? '')).toBe(0);
      expect(after?.widthMm ?? 0).toBeGreaterThan(0);
      expect(errors).toEqual([]);
    });

    test('Recolour makes the logo one colour with its alpha kept; History edits it', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await page.locator('.pe-tool-btn[data-tool="recolour"]').click();
      await page.locator('.pe-tool-body').getByRole('radio', { name: 'Black' }).click();
      await expect.poll(() => imagePixel(page, 0.5, 0.5)).toEqual([0, 0, 0, 255]);
      await shot(page, `${size.name}-recolour`);
      await page.locator('.pe-apply').click();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await page.getByRole('button', { name: /^Edit Recolour/ }).click();
      await expect(page.locator('.pe-tool-title')).toHaveText('Edit Recolour');
      await page.locator('.pe-tool-body').getByRole('radio', { name: 'Invert' }).click();
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([{ tool: 'recolour', mode: 'invert' }]);
      // Orange (250, 180, 0) inverted, every pixel still solid.
      expect(await inkedColours(page, after?.assetId ?? '')).toEqual(['5,75,255,255']);
      expect(errors).toEqual([]);
    });

    test('Outline: 2 mm of white grows the design 2 mm each side and keeps the art in place', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'bordered.png');
      const before = (await designs(page))[0];
      await page.getByRole('button', { name: 'Black shirt' }).click();
      await expect.poll(() => whiteOnMiddleRow(page)).toBe(0);
      await page.locator('.pe-tool-btn[data-tool="outline"]').click();
      await expect(
        page.locator('.pe-tool-body').getByRole('radio', { name: 'Medium' }),
      ).toHaveAttribute('aria-checked', 'true');
      // The outline shows on the preview: the middle row of the stage gains white pixels.
      await expect.poll(() => whiteOnMiddleRow(page)).toBeGreaterThan(4);
      await shot(page, `${size.name}-outline`);
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect(Math.abs((after?.widthMm ?? 0) - (before?.widthMm ?? 0) - 4)).toBeLessThan(0.2);
      expect(Math.abs((after?.heightMm ?? 0) - (before?.heightMm ?? 0) - 4)).toBeLessThan(0.2);
      expect(Math.abs((after?.xMm ?? 0) - (before?.xMm ?? 0))).toBeLessThan(0.05);
      expect(Math.abs((after?.yMm ?? 0) - (before?.yMm ?? 0))).toBeLessThan(0.05);
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([{ tool: 'outline', colour: '#ffffff' }]);
      // Only the outline's white and the logo's orange, each solid.
      expect((await inkedColours(page, after?.assetId ?? '')).toSorted()).toEqual([
        '250,180,0,255',
        '255,255,255,255',
      ]);
      expect(errors).toEqual([]);
    });

    test('Filters: a thumbnail applies; Grunge is its own step and opens from History', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await page.locator('.pe-tool-btn[data-tool="filter"]').click();
      const thumbs = page.locator('.pe-filters .pe-look');
      await expect(thumbs).toHaveText(['Grayscale', 'Posterize', 'Threshold', 'Duotone', 'Grunge']);
      await expect
        .poll(() =>
          thumbs
            .locator('canvas')
            .evaluateAll((c) => (c as HTMLCanvasElement[]).map((x) => x.width > 1)),
        )
        .toEqual([true, true, true, true, true]);
      await thumbs.filter({ hasText: 'Threshold' }).click();
      await page.locator('#pe-filter-strength').fill('100');
      await page.locator('#pe-filter-strength').dispatchEvent('change');
      await expect.poll(() => imagePixel(page, 0.5, 0.5)).toEqual([255, 255, 255, 255]);
      await page.locator('.pe-apply').click();
      await page.locator('.pe-tool-btn[data-tool="filter"]').click();
      await thumbs.filter({ hasText: 'Grunge' }).click();
      await shot(page, `${size.name}-grunge`);
      await page.locator('.pe-apply').click();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await expect(page.locator('.pe-step-pick')).toHaveText(['Grunge', 'Threshold', 'Original']);
      await page.getByRole('button', { name: /^Edit Grunge/ }).click();
      await expect(page.locator('.pe-tool-title')).toHaveText('Edit Filters');
      await expect(thumbs.filter({ hasText: 'Grunge' })).toHaveAttribute('aria-checked', 'true');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe?.steps).toMatchObject([
        { tool: 'filter', filter: 'threshold', level: 128, strength: 100 },
        { tool: 'grunge', amount: 40 },
      ]);
      // Hard holes: what is left is solid white, never a fade.
      expect(await inkedColours(page, after?.assetId ?? '')).toEqual(['255,255,255,255']);
      expect(errors).toEqual([]);
    });

    test('Upscale 2x doubles the pixels at the same printed size and place; Remove undoes it', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await expect(page.locator('.pe')).toHaveAttribute('data-engine', 'worker');
      const before = (await designs(page))[0];
      const originalAsset = before?.assetId ?? '';
      await page.locator('.pe-tool-btn[data-tool="upscale"]').click();
      const readouts = page.locator('.pe-tool-body .pe-readout');
      await expect(readouts.nth(0)).toHaveText(/^Now: 600 × 300 px · /);
      await expect(readouts.nth(1)).toHaveText(/^After: 1200 × 600 px · /);
      await shot(page, `${size.name}-upscale`);
      await page.locator('.pe-apply').click();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await expect(page.locator('.pe-step-upscale')).toContainText('Upscale 2x');
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      // An upscale alone is a change: closing asks first.
      await page.locator('.pe-top .icon-btn[aria-label^="Close"]').click();
      await expect(page.locator('#confirm-dialog')).toContainText('Discard 1 change?');
      await page.locator('#confirm-dialog button', { hasText: 'Keep editing' }).click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      const mmPerPx = (before?.widthMm ?? 0) / 600;
      expect(Math.abs((after?.widthMm ?? 0) - (before?.widthMm ?? 0))).toBeLessThan(mmPerPx);
      expect(Math.abs((after?.heightMm ?? 0) - (before?.heightMm ?? 0))).toBeLessThan(mmPerPx);
      expect(Math.abs((after?.xMm ?? 0) - (before?.xMm ?? 0))).toBeLessThan(mmPerPx);
      expect(Math.abs((after?.yMm ?? 0) - (before?.yMm ?? 0))).toBeLessThan(mmPerPx);
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe).toMatchObject({ steps: [], upscale: 2 });
      const assetPx = (id: string): Promise<number[]> =>
        page.evaluate((assetId) => {
          const s = (
            window as unknown as { __printsheet: { state(): AppState } }
          ).__printsheet.state();
          const a = s.assets.get(assetId);
          return a ? [a.widthPx, a.heightPx] : [];
        }, id);
      const [w = 0, h = 0] = await assetPx(after?.assetId ?? '');
      expect(w).toBeGreaterThanOrEqual(1200);
      expect(w).toBeLessThanOrEqual(1202);
      expect(h).toBeGreaterThanOrEqual(600);
      expect(h).toBeLessThanOrEqual(602);
      // Reopened, the upscale is still set; Remove takes it off and Done brings back the original.
      await reopen(page);
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await page.getByRole('button', { name: 'Remove upscale' }).click();
      await expect(page.locator('.pe-step-upscale')).toHaveCount(0);
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const restored = (await designs(page))[0];
      expect(restored?.assetId).toBe(originalAsset);
      expect(restored?.widthMm).toBeCloseTo(before?.widthMm ?? 0, 6);
      expect(restored?.xMm).toBeCloseTo(before?.xMm ?? 0, 6);
      expect(errors).toEqual([]);
    });

    test('a reload mid-edit keeps an applied upscale', async ({ page }) => {
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await page.locator('.pe-tool-btn[data-tool="upscale"]').click();
      await page.locator('.pe-apply').click();
      // The session is saved half a second after the last change.
      await page.waitForTimeout(800);
      await page.reload();
      await page.waitForSelector('body[data-ready="true"]');
      await page
        .locator('.toast', { hasText: 'Continue editing "bordered"?' })
        .getByRole('button', { name: 'Continue' })
        .click();
      await expect(page.locator('.pe')).toBeVisible();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await expect(page.locator('.pe-step-upscale')).toContainText('Upscale 2x');
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect((await edits(page))[after?.assetId ?? '']).toMatchObject({ steps: [], upscale: 2 });
    });

    test('a worker that dies at Done shows the error and keeps the edit to continue', async ({
      page,
    }) => {
      // The engine worker fails the moment it is asked to finish, as an out-of-memory kill would.
      await page.addInitScript(() => {
        const Real = window.Worker;
        window.Worker = class extends Real {
          override postMessage(message: unknown, transfer?: unknown): void {
            if ((message as { type?: string }).type === 'finish') {
              this.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));
              return;
            }
            super.postMessage(message, transfer as Transferable[]);
          }
        };
      });
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await expect(page.locator('.pe')).toHaveAttribute('data-engine', 'worker');
      await page.locator('.pe-tool-btn[data-tool="upscale"]').click();
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(
        page.locator('.toast', { hasText: 'The editor stopped: out of memory' }),
      ).toBeVisible();
      await expect(page.locator('.pe')).toBeVisible();
      await expect(page.locator('.pe-done')).toBeEnabled();
      await page.waitForTimeout(800);
      await page.reload();
      await page.waitForSelector('body[data-ready="true"]');
      await page
        .locator('.toast', { hasText: 'Continue editing "bordered"?' })
        .getByRole('button', { name: 'Continue' })
        .click();
      await expect(page.locator('.pe')).toBeVisible();
      if (size.name === 'phone') await page.locator('.pe-history-toggle').click();
      await expect(page.locator('.pe-step-upscale')).toContainText('Upscale 2x');
    });

    test('a reopened upscaled design still gets a 2 mm outline', async ({ page }) => {
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await page.locator('.pe-tool-btn[data-tool="upscale"]').click();
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const before = (await designs(page))[0];
      await reopen(page);
      await page.locator('.pe-tool-btn[data-tool="outline"]').click();
      await page.locator('.pe-apply').click();
      await page.locator('.pe-done').click();
      await expect(page.locator('.pe')).toHaveCount(0);
      const after = (await designs(page))[0];
      expect(Math.abs((after?.widthMm ?? 0) - (before?.widthMm ?? 0) - 4)).toBeLessThan(0.2);
      const recipe = (await edits(page))[after?.assetId ?? ''];
      expect(recipe).toMatchObject({ steps: [{ tool: 'outline' }], upscale: 2 });
    });

    test('Upscale refuses a design that would pass the size limits', async ({ page }) => {
      await openApp(page);
      await openEditor(page, 'large-8000.png');
      await page.locator('.pe-tool-btn[data-tool="upscale"]').click();
      // 8000 × 8000 doubled is 256 MP, past the 100 MP a design may have.
      await expect(page.locator('.pe-tool-body .pe-refusal')).toHaveText(
        'Too large: 16000 × 16000 px. The most is 16384 px a side and 100 MP.',
      );
      await expect(page.locator('.pe-apply')).toBeDisabled();
      await page.locator('.pe-tool-body').getByRole('checkbox', { name: 'Upscale 2x' }).uncheck();
      await expect(page.locator('.pe-tool-body .pe-refusal')).toBeHidden();
    });

    test('Upscale names the fix when only a cleared margin is too large', async ({ page }) => {
      await openApp(page);
      await openEditor(page, 'padded-6000.png');
      await page.locator('.pe-tool-btn[data-tool="background"]').click();
      await expect(page.locator('.pe-hex')).toHaveValue('#ffffff');
      await page.locator('.pe-apply').click();
      await page.locator('.pe-tool-btn[data-tool="upscale"]').click();
      // 12000 × 12000 is past 100 MP; the 4000 px art left doubled is 64 MP.
      await expect(page.locator('.pe-tool-body .pe-refusal')).toHaveText(
        'Too large: 12000 × 12000 px. The most is 16384 px a side and 100 MP. Crop the clear margin first.',
      );
      await expect(page.locator('.pe-apply')).toBeDisabled();
    });
  });
}

test.describe('Erase on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('a second finger cancels the stroke and adds nothing', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await openEditor(page, 'white-logo.png');
    await page.locator('.pe-tool-btn[data-tool="erase"]').click();
    const a = await stageAt(page, 0.4, 0.3);
    const b = await stageAt(page, 0.6, 0.3);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, points: Array<{ x: number; y: number }>) =>
      cdp.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
      });
    await touch('touchStart', [a]);
    await touch('touchMove', [{ x: a.x + 20, y: a.y }]);
    await touch('touchStart', [{ x: a.x + 20, y: a.y }, b]);
    await touch('touchMove', [
      { x: a.x + 10, y: a.y },
      { x: b.x + 10, y: b.y },
    ]);
    await touch('touchEnd', [{ x: a.x + 10, y: a.y }]);
    await touch('touchEnd', []);
    // Nothing was added, so leaving the tool and the editor asks nothing.
    await page.getByRole('button', { name: 'Cancel this tool (Esc)' }).click();
    await page.locator('.pe-done').click();
    await expect(page.locator('.pe')).toHaveCount(0);
    expect(Object.values(await edits(page)).every((e) => e === null)).toBe(true);
    expect(errors).toEqual([]);
  });
});

/** Orange (the bordered logo) pixels across the stage's middle row, in CSS px. */
async function orangeCssWidth(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pe-canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return -1;
    const row = ctx.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;
    let orange = 0;
    for (let i = 0; i < row.length; i += 4) {
      const [r = 0, g = 0, b = 255] = [row[i], row[i + 1], row[i + 2]];
      orange += r > 200 && g > 100 && g < 230 && b < 128 ? 1 : 0;
    }
    return orange / (canvas.width / canvas.clientWidth);
  });
}

test.describe('Print size', () => {
  test('at a saved 4 px per mm a 50 mm design shows 200 CSS px wide', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('printsheet:screen:v1', '4'));
    await openApp(page);
    await addImages(page, ['bordered.png']);
    await selectInList(page, 'bordered');
    await typeField(page, '#insp-width', '5');
    await page.locator('#inspector .pe-open').click();
    await expect(page.locator('.pe-busy')).toBeHidden();
    await page.getByRole('button', { name: 'White shirt' }).click();
    await page.keyboard.press('Control+2');
    await expect(page.locator('.pe .zoom-value')).toHaveText('Print size');
    await expect.poll(() => orangeCssWidth(page)).toBeGreaterThan(197);
    expect(await orangeCssWidth(page)).toBeLessThan(203);
    // A zoom step leaves Print size.
    await page.keyboard.press('Control+=');
    await expect(page.locator('.pe .zoom-value')).toHaveText(/%$/);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('Print size asks for the card first; a card at 6.1 px per mm fits; Calibrate… shows it', async ({
      page,
    }) => {
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await page.locator('.pe .zoom-value').click();
      await page.getByRole('menuitem', { name: 'Print size' }).click();
      const dialog = page.locator('#calibrate-dialog');
      await expect(dialog).toBeVisible();
      // An iPhone's real scale: a bank card 53.98 mm wide is about 329.5 CSS px.
      await dialog.locator('#calibrate-width').fill('329.5');
      const card = await dialog.locator('.calibrate-card').boundingBox();
      const box = await dialog.boundingBox();
      expect(card?.width).toBeCloseTo(329.5, 0);
      expect((card?.x ?? 0) + (card?.width ?? 0)).toBeLessThanOrEqual(
        (box?.x ?? 0) + (box?.width ?? 0),
      );
      expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('.pe .zoom-value')).toHaveText('Print size');
      const saved = await page.evaluate(() => localStorage.getItem('printsheet:screen:v1'));
      expect(Number(saved)).toBeCloseTo(329.5 / 53.98, 6);
      await page.locator('.pe .zoom-value').click();
      await page.getByRole('menuitem', { name: 'Calibrate…' }).click();
      await expect(dialog.locator('#calibrate-width')).toHaveValue('329.5');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('.pe')).toBeVisible();
    });

    test('Calibrate… keeps a card saved on a wider screen at its size', async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('printsheet:screen:v1', '12'));
      await openApp(page);
      await openEditor(page, 'bordered.png');
      await page.locator('.pe .zoom-value').click();
      await page.getByRole('menuitem', { name: 'Calibrate…' }).click();
      // 12 px per mm is a 647.76 px card, wider than this phone: the slider must not lower it.
      const value = Number(await page.locator('#calibrate-width').inputValue());
      expect(Math.abs(value - 12 * 53.98)).toBeLessThanOrEqual(0.5);
      // Save without moving the card keeps the saved value exactly.
      await page.locator('#calibrate-dialog').getByRole('button', { name: 'Save' }).click();
      expect(await page.evaluate(() => localStorage.getItem('printsheet:screen:v1'))).toBe('12');
    });
  });
});
