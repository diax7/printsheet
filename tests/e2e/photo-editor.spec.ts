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
  state,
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
      for (const tool of ['crop', 'adjust', 'halftone']) {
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
  });
}
