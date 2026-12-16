/**
 * Pasting designs in every engine: Chromium, Firefox and WebKit (projects `file`/`served`,
 * `firefox`, `webkit`). The copy is made here with the app's own encoder, the way another
 * browser would have made it, and pasted (see `paste`). Firefox also copies with a real key
 * press and pastes back.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { addImages, designs, fixture, openApp } from './helpers';
import { encodeDesigns } from '@/store/clipboard';
import { DEFAULT_SETTINGS, type Design, type ImageAsset } from '@/model/types';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

/** A copy of two designs of f-shape.png, one turned, as PrintSheet in another browser makes it. */
async function madeElsewhere(): Promise<{ text: string; designs: Design[] }> {
  const bytes = readFileSync(fixture('f-shape.png'));
  // The PNG's own size, from its IHDR chunk.
  const asset: ImageAsset = {
    id: 'img-engines-test',
    name: 'f-shape',
    blob: new Blob([bytes], { type: 'image/png' }),
    widthPx: bytes.readUInt32BE(16),
    heightPx: bytes.readUInt32BE(20),
    hasTransparency: true,
  };
  const base = { assetId: asset.id, name: 'f-shape', flipX: false, flipY: false, locked: false };
  const copied: Design[] = [
    { ...base, id: 'a', xMm: 30, yMm: 40, widthMm: 40, heightMm: 60, angleDeg: 0 },
    { ...base, id: 'b', xMm: 120, yMm: 40, widthMm: 40, heightMm: 60, angleDeg: 90 },
  ];
  const sheet = { designs: copied, settings: { ...DEFAULT_SETTINGS, sheetWidthMm: 600 } };
  const result = await encodeDesigns(sheet, new Map([[asset.id, asset]]), ['a', 'b']);
  if ('tooLarge' in result) throw new Error('the test copy is too large');
  return { text: result.text, designs: copied };
}

const shape = (d: Design) => [d.widthMm, d.heightMm, d.angleDeg];

/**
 * Puts `text` on the page's clipboard and pastes it. Firefox hands a script-made paste event
 * empty data, so there the text goes on the real clipboard from a clicked button (a click lets a
 * page write) and Ctrl+V pastes it; elsewhere a real `paste` event carries it.
 */
async function paste(page: Page, browserName: string, text: string): Promise<void> {
  if (browserName === 'firefox') {
    await page.evaluate((clip) => {
      const button = document.createElement('button');
      button.id = 'test-write-clip';
      button.textContent = 'write';
      button.addEventListener('click', () => void navigator.clipboard.writeText(clip));
      document.body.append(button);
    }, text);
    await page.locator('#test-write-clip').click();
    await page.evaluate(() => document.querySelector('#test-write-clip')?.remove());
    await page.keyboard.press(`${mod}+V`);
    return;
  }
  await page.evaluate((clip) => {
    const data = new DataTransfer();
    data.setData('text/plain', clip);
    document.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
}

test('a copy from another browser pastes here with its print sizes and turn', async ({
  page,
  browserName,
}) => {
  const { text, designs: copied } = await madeElsewhere();
  await openApp(page);
  await paste(page, browserName, text.replace('\n', '\r\n'));
  await expect(page.locator('.toast', { hasText: 'Pasted 2 designs.' })).toBeVisible();
  const pasted = await designs(page);
  expect(pasted.map(shape)).toEqual(copied.map(shape));
  // The two keep their layout: the same distance apart as when copied.
  expect((pasted[1]?.xMm ?? 0) - (pasted[0]?.xMm ?? 0)).toBeCloseTo(90);
});

test('Firefox copies with a key press and pastes it back', async ({ page, browserName }) => {
  test.skip(
    browserName !== 'firefox',
    'Chromium copies in clipboard.spec.ts; WebKit has no clipboard write here',
  );
  await openApp(page);
  await addImages(page, ['f-shape.png']);
  await page.keyboard.press(`${mod}+C`);
  await expect(page.locator('.toast', { hasText: 'Copied 1 design.' })).toBeVisible();
  await page.keyboard.press(`${mod}+V`);
  await expect.poll(async () => (await designs(page)).length).toBe(2);
  await expect(page.locator('.toast', { hasText: 'Pasted 1 design.' })).toBeVisible();
});
