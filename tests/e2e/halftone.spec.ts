/**
 * Halftone, checked on real exports made by the app's own worker: every pixel of a halftoned
 * design is fully clear or fully inked, in PNG and in PDF (RGB and CMYK), mirrored or not, and
 * the PNG and the PDF carry the same dots. Looks are set the way a person sets them, through the
 * Halftone dialog.
 */
import { expect, test, type Page } from '@playwright/test';
import { decode } from 'fast-png';
import { unzlibSync } from 'fflate';
import { PDFDocument, PDFDict, PDFName, PDFRawStream, PDFRef } from 'pdf-lib';
import {
  addImages,
  arrange,
  chooseExport,
  clickDesign,
  collectErrors,
  designs,
  downloadBytes,
  exportFile,
  openApp,
  selectInList,
  typeField,
} from './helpers';
import { screenBox } from '@/export/halftone-pass';
import { STRIP_AREA } from '@/export/png';
import { STRIP_DOTS_MM, STRIP_H_MM, STRIP_PATCH, STRIP_W_MM, stripDots } from '@/export/test-strip';
import type { Design } from '@/model/types';

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
});
test.afterEach(() => expect(errors).toEqual([]));

/** Applies a look to the selected designs through the side panel's Halftone dialog. */
async function applyLook(page: Page, look: string): Promise<void> {
  await page.locator('#inspector .ht-open').click();
  const dialog = page.locator('#halftone-dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator(`[data-group="look"][data-value="${look}"]`).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Turns the selected design and moves it 30 mm in from the sheet's edges, so it stays on it. */
async function turnAwayFromEdges(page: Page, angle: string): Promise<void> {
  await typeField(page, '#insp-angle', angle);
  await page.locator('#scroller').focus();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
  }
}

async function only(page: Page): Promise<Design> {
  const [d] = await designs(page);
  if (!d) throw new Error('no design');
  return d;
}

/** How many alpha values are 0, 255 and anything between. */
function alphaCounts(rgba: ArrayLike<number>): { clear: number; solid: number; soft: number } {
  const out = { clear: 0, solid: 0, soft: 0 };
  for (let i = 3; i < rgba.length; i += 4) {
    const a = rgba[i] ?? 0;
    if (a === 0) out.clear++;
    else if (a === 255) out.solid++;
    else out.soft++;
  }
  return out;
}

/** The raw samples of a Flate image stream, undoing its PNG (Paeth) predictor. */
function samples(stream: PDFRawStream): Uint8Array {
  const data = unzlibSync(stream.contents);
  const parms = stream.dict.get(PDFName.of('DecodeParms')) as PDFDict | undefined;
  if (!parms) return data;
  const bpp = Number(parms.get(PDFName.of('Colors'))?.toString());
  const stride = Number(parms.get(PDFName.of('Columns'))?.toString()) * bpp;
  const rows = data.length / (stride + 1);
  const out = new Uint8Array(rows * stride);
  for (let y = 0; y < rows; y++) {
    const type = data[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? (out[y * stride + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (out[(y - 1) * stride + x - bpp] ?? 0) : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[y * stride + x] =
        ((data[y * (stride + 1) + 1 + x] ?? 0) + (type === 4 ? paeth : 0)) & 255;
    }
  }
  return out;
}

/** Every image of the PDF's first page with its soft mask's samples and size. */
async function pdfMasks(
  bytes: Buffer,
): Promise<Array<{ width: number; height: number; mask: Uint8Array }>> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const page = doc.getPages()[0];
  const xobjects = doc.context.lookup(
    page?.node.Resources()?.get(PDFName.of('XObject')),
  ) as PDFDict;
  const out = [];
  for (const [, ref] of xobjects.entries()) {
    const image = doc.context.lookup(ref as PDFRef) as PDFRawStream;
    const maskRef = image.dict.get(PDFName.of('SMask'));
    if (!maskRef) continue;
    const mask = doc.context.lookup(maskRef as PDFRef) as PDFRawStream;
    out.push({
      width: Number(image.dict.get(PDFName.of('Width'))?.toString()),
      height: Number(image.dict.get(PDFName.of('Height'))?.toString()),
      mask: samples(mask),
    });
  }
  return out;
}

test('the Halftone dialog applies a look in one undo step, and None takes it off', async ({
  page,
}) => {
  await addImages(page, ['glow.png', 'f-shape.png', 'ell.png']);
  await page.locator('#scroller').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+a');
  await expect(page.locator('#inspector .ht-current')).toHaveText('None');
  await applyLook(page, 'clean-fades');
  const dotted = await designs(page);
  expect(dotted.map((d) => d.halftone?.look)).toEqual([
    'clean-fades',
    'clean-fades',
    'clean-fades',
  ]);
  expect(dotted[0]?.halftone?.minDotMm).toBe(0.45);
  await expect(page.locator('#inspector .ht-current')).toHaveText('Clean fades');
  await page.keyboard.press('Control+z');
  expect((await designs(page)).every((d) => d.halftone === undefined)).toBe(true);
  await page.keyboard.press('Control+y');
  await applyLook(page, 'none');
  expect((await designs(page)).every((d) => d.halftone === undefined)).toBe(true);
});

test('the shirt colour is asked only for the looks that fade toward it', async ({ page }) => {
  await addImages(page, ['glow.png']);
  await selectInList(page, 'glow');
  await page.locator('#inspector .ht-open').click();
  const dialog = page.locator('#halftone-dialog');
  const shirt = dialog.getByRole('radiogroup', { name: 'Shirt colour' });
  await expect(shirt).toBeHidden();
  await dialog.locator('[data-group="look"][data-value="vintage"]').click();
  await expect(shirt).toBeVisible();
  await shirt.getByRole('radio', { name: 'White shirt' }).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await only(page)).halftone).toMatchObject({ look: 'vintage', shirt: '#ffffff' });
});

test('a halftoned design at 17 degrees, mirrored, exports a PNG with alpha only 0 or 255', async ({
  page,
}) => {
  test.slow();
  await addImages(page, ['glow.png']);
  await selectInList(page, 'glow');
  await turnAwayFromEdges(page, '17');
  const plain = decode(await downloadBytes(await exportFile(page, { format: 'png', dpi: 300 })));
  // The source really is soft: without halftone, the glow exports as part-transparent pixels.
  expect(alphaCounts(plain.data).soft).toBeGreaterThan(10_000);
  await applyLook(page, 'clean-fades');
  const png = decode(
    await downloadBytes(await exportFile(page, { format: 'png', dpi: 300, mirror: true })),
  );
  const counts = alphaCounts(png.data);
  expect(counts.soft).toBe(0);
  // The glow became dots: fewer inked pixels than the soft export touched, but many.
  const touched = alphaCounts(plain.data).solid + alphaCounts(plain.data).soft;
  expect(counts.solid).toBeGreaterThan(touched * 0.3);
  expect(counts.solid).toBeLessThan(touched * 0.95);
});

test('a halftoned design exports a CMYK compact PDF at 600 DPI with a binary mask', async ({
  page,
}) => {
  test.slow();
  await addImages(page, ['glow.png']);
  await selectInList(page, 'glow');
  await turnAwayFromEdges(page, '17');
  await applyLook(page, 'soft-feel');
  const bytes = await downloadBytes(
    await exportFile(page, {
      format: 'pdf',
      color: 'cmyk',
      compression: 'compact',
      quality: 'original',
      mirror: true,
    }),
  );
  const [image] = await pdfMasks(bytes);
  const box = screenBox(await only(page), 600);
  expect(image?.width).toBe(box.width);
  expect(image?.height).toBe(box.height);
  const values = new Set(image?.mask);
  expect([...values].toSorted((a, b) => a - b)).toEqual([0, 255]);
});

test('the same design gives the same dots in PNG and PDF, across a PNG strip boundary', async ({
  page,
}) => {
  test.slow();
  await addImages(page, ['glow.png']);
  await selectInList(page, 'glow');
  await turnAwayFromEdges(page, '-33');
  // Down to where the PNG's first strip of rows ends (about 20.7 cm on a 58 cm sheet at 300 DPI).
  for (let i = 0; i < 16; i++) await page.keyboard.press('Shift+ArrowDown');
  await applyLook(page, 'clean-fades');
  const png = decode(await downloadBytes(await exportFile(page, { format: 'png', dpi: 300 })));
  const stripEnd = Math.floor(STRIP_AREA / png.width);
  const spans = screenBox(await only(page), 300);
  expect(spans.top < stripEnd && spans.top + spans.height > stripEnd).toBe(true);
  const pdf = await downloadBytes(
    await exportFile(page, {
      format: 'pdf',
      color: 'rgb',
      compression: 'lossless',
      quality: '300',
    }),
  );
  const [image] = await pdfMasks(pdf);
  const box = screenBox(await only(page), 300);
  expect(image?.width).toBe(box.width);
  let differ = 0;
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      const fromPng = png.data[((box.top + y) * png.width + box.left + x) * 4 + 3] ?? 0;
      if (fromPng !== (image?.mask[y * box.width + x] ?? -1)) differ++;
    }
  }
  expect(differ).toBe(0);
});

test('a halftoned vector design prints dots', async ({ page }) => {
  test.slow();
  await addImages(page, ['corner.svg']);
  await selectInList(page, 'corner');
  await turnAwayFromEdges(page, '17');
  await applyLook(page, 'clean-fades');
  const png = decode(await downloadBytes(await exportFile(page, { format: 'png', dpi: 300 })));
  const counts = alphaCounts(png.data);
  expect(counts.soft).toBe(0);
  expect(counts.solid).toBeGreaterThan(1000);
});

test('a design too large to screen is refused with the largest size that fits', async ({
  page,
}) => {
  await addImages(page, ['glow.png']);
  await selectInList(page, 'glow');
  await typeField(page, '#insp-width', '40');
  await applyLook(page, 'clean-fades');
  await chooseExport(page, { format: 'pdf', quality: 'original' });
  const dialog = page.locator('#export-dialog');
  await expect(dialog.locator('.notice.danger')).toContainText(
    /too large to print as dots at 600 DPI\. Largest at 600 DPI: \d+\.\d × \d+\.\d cm\./,
  );
  await expect(dialog.locator('#export-go')).toBeDisabled();
  await dialog.locator('[data-group="quality"][data-value="300"]').click();
  await expect(dialog.locator('.notice.danger')).toBeHidden();
});

type Shown = { key: string; width: number; height: number } | null;

async function shownDots(page: Page, id: string): Promise<Shown> {
  return page.evaluate(
    (designId) =>
      (
        window as unknown as { __printsheet: { shownDots(i: string): Shown } }
      ).__printsheet.shownDots(designId),
    id,
  );
}

test('the sheet shows the dots: copies share one render, a resize keeps the mm pitch', async ({
  page,
}) => {
  await addImages(page, ['glow.png']);
  await selectInList(page, 'glow');
  await applyLook(page, 'clean-fades');
  await page.locator('#scroller').focus();
  await page.keyboard.press('Control+d');
  const [a, b] = await designs(page);
  if (!a || !b) throw new Error('two designs expected');
  await expect.poll(async () => (await shownDots(page, a.id))?.key).toBeTruthy();
  const first = (await shownDots(page, a.id)) as NonNullable<Shown>;
  await expect.poll(async () => (await shownDots(page, b.id))?.key).toBe(first.key);
  // The copy is selected after duplicating: make it twice as wide.
  await typeField(page, '#insp-width', String(Math.round(b.widthMm / 5) / 1));
  const resized = (await designs(page)).find((d) => d.id === b.id) as Design;
  expect(resized.widthMm).not.toBeCloseTo(b.widthMm, 1);
  await expect.poll(async () => (await shownDots(page, b.id))?.key).not.toBe(first.key);
  const after = (await shownDots(page, b.id)) as NonNullable<Shown>;
  expect(after.width / resized.widthMm).toBeCloseTo(first.width / a.widthMm, 1);
  // The other copy keeps its own render.
  expect((await shownDots(page, a.id))?.key).toBe(first.key);
  await applyLook(page, 'none');
  await expect.poll(() => shownDots(page, b.id)).toBeNull();
});

/** Groups of touching pixels that pass `inked`, with their pixel count and centre. */
function blobs(
  png: { width: number; height: number; data: ArrayLike<number> },
  inked: (i: number) => boolean,
): Array<{ area: number; x: number; y: number }> {
  const { width: w, height: h } = png;
  const seen = new Uint8Array(w * h);
  const out: Array<{ area: number; x: number; y: number }> = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !inked(start)) continue;
    seen[start] = 1;
    const stack = [start];
    let area = 0;
    let sx = 0;
    let sy = 0;
    while (stack.length) {
      const k = stack.pop() as number;
      area++;
      sx += k % w;
      sy += Math.floor(k / w);
      for (const n of [k - 1, k + 1, k - w, k + w]) {
        if (n < 0 || n >= w * h || seen[n] || !inked(n)) continue;
        if (Math.abs((n % w) - (k % w)) > 1) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    out.push({ area, x: sx / area, y: sy / area });
  }
  return out;
}

for (const dpi of [300, 600]) {
  test(`the test strip prints binary dots at their labelled sizes at ${dpi} DPI and moves no design`, async ({
    page,
  }) => {
    test.slow();
    await addImages(page, ['glow.png']);
    const before = await designs(page);
    await chooseExport(page, { format: 'png', dpi });
    const dialog = page.locator('#export-dialog');
    await expect(dialog.locator('#export-strip')).not.toBeChecked();
    await dialog.locator('#export-strip').check();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 110_000 }),
      dialog.locator('#export-go').click(),
    ]);
    const png = decode(await downloadBytes(download));
    const blue = (i: number): boolean =>
      png.data[i * 4 + 3] === 255 &&
      Math.abs((png.data[i * 4] as number) - 21) < 16 &&
      Math.abs((png.data[i * 4 + 1] as number) - 101) < 16 &&
      Math.abs((png.data[i * 4 + 2] as number) - 192) < 16;
    const all = blobs(png, blue);
    const pxPerMm = dpi / 25.4;
    // The first dot of the 0.3 mm patch is the strip's top-left ink: 1.15 mm in from its corner.
    const left = Math.min(...all.map((b) => b.x)) - 1.3 * pxPerMm;
    const top = Math.min(...all.map((b) => b.y)) - 1.3 * pxPerMm;
    // The strip's area holds only clear or solid pixels (the glow beside it stays soft).
    let soft = 0;
    for (let y = Math.max(0, Math.floor(top)); y < top + STRIP_H_MM * pxPerMm; y++) {
      for (let x = Math.max(0, Math.floor(left)); x < left + STRIP_W_MM * pxPerMm; x++) {
        const a = png.data[(y * png.width + x) * 4 + 3] as number;
        if (a !== 0 && a !== 255) soft++;
      }
    }
    expect(soft).toBe(0);
    for (const [column, d] of STRIP_DOTS_MM.entries()) {
      const x0 = left + (STRIP_PATCH.left + column * STRIP_PATCH.step) * pxPerMm;
      const dots = all.filter(
        (b) =>
          b.x > x0 &&
          b.x < x0 + STRIP_PATCH.w * pxPerMm &&
          b.y < top + (STRIP_PATCH.top + STRIP_PATCH.h) * pxPerMm,
      );
      // Every dot of the patch printed on its own, none lost and none merged.
      expect(dots).toHaveLength(stripDots().filter((dot) => dot.d === d).length);
      const sizes = dots.map((b) => 2 * Math.sqrt(b.area / Math.PI)).toSorted((a, b) => a - b);
      const median = sizes[Math.floor(sizes.length / 2)] as number;
      expect(Math.abs(median - d * pxPerMm)).toBeLessThan(0.7);
    }
    expect(await designs(page)).toEqual(before);
  });
}

test('the test strip is off by default and says when it makes the sheet longer', async ({
  page,
}) => {
  await addImages(page, ['glow.png']);
  await selectInList(page, 'glow');
  // Wide enough that no 6 cm strip fits beside it.
  await typeField(page, '#insp-width', '55');
  await page.click('#export');
  const dialog = page.locator('#export-dialog');
  await expect(dialog.locator('#export-strip')).not.toBeChecked();
  await dialog.locator('#export-strip').check();
  await expect(dialog.locator('.notice').last()).toContainText(
    'The test strip makes the sheet 2.0 cm longer.',
  );
  await dialog.locator('#export-strip').uncheck();
  await expect(dialog.locator('.notice').last()).not.toContainText('test strip');
});

/** The median distance from each dot to its nearest neighbour, in px. */
function dotPitch(dots: ReadonlyArray<{ x: number; y: number }>): number {
  const nearest = dots.map((a) =>
    Math.min(...dots.filter((b) => b !== a).map((b) => Math.hypot(b.x - a.x, b.y - a.y))),
  );
  return nearest.toSorted((a, b) => a - b)[Math.floor(nearest.length / 2)] as number;
}

test('two copies at different sizes have the same dot pitch in mm', async ({ page }) => {
  test.slow();
  await addImages(page, ['glow.png', 'glow.png']);
  const [, second] = await designs(page);
  if (!second) throw new Error('missing copy');
  await clickDesign(page, second);
  await typeField(page, '#insp-width', '9.2');
  await arrange(page);
  await page.locator('#scroller').focus();
  await page.keyboard.press('Control+a');
  await applyLook(page, 'clean-fades');
  const png = decode(await downloadBytes(await exportFile(page, { format: 'png', dpi: 300 })));
  const pxPerMm = 300 / 25.4;
  const solid = (i: number): boolean => png.data[i * 4 + 3] === 255;
  // Dots only: the solid middle of each disc is one big blob, left out.
  const dots = blobs(png, solid).filter((b) => b.area < 60);
  const pitches = (await designs(page)).map((d) => {
    const inside = dots.filter(
      (b) =>
        Math.abs(b.x / pxPerMm - d.xMm) < d.widthMm / 2 &&
        Math.abs(b.y / pxPerMm - d.yMm) < d.heightMm / 2,
    );
    expect(inside.length).toBeGreaterThan(40);
    return dotPitch(inside) / pxPerMm;
  });
  // Clean fades is 28 lines per inch: one dot every 0.907 mm, whatever the print size.
  for (const pitch of pitches) expect(pitch).toBeCloseTo(25.4 / 28, 1);
});
