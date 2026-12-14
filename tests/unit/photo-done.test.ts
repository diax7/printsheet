import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';
import type { Finished } from '@/photo/engine';
import { finishEdit } from '@/photo/done';
import type { EditStep, PixelRect } from '@/photo/types';

/** A 1000 × 500 px root original. */
const root: ImageAsset = {
  id: 'root',
  name: 'logo',
  blob: new Blob(['root']),
  widthPx: 1000,
  heightPx: 500,
  hasTransparency: true,
  format: 'jpg',
};

const design = (id: string, extra: Partial<Design> = {}): Design => ({
  id,
  assetId: 'root',
  name: 'logo',
  xMm: 200,
  yMm: 100,
  widthMm: 100,
  heightMm: 50,
  angleDeg: 0,
  flipX: false,
  flipY: false,
  locked: false,
  ...extra,
});

/** What the engine returns for a result `w × h` px, trimmed to `trim`. */
const finished = (trim: PixelRect, hash = 'cafe'): Finished => ({
  png: new Blob([hash]),
  hash,
  widthPx: trim.w,
  heightPx: trim.h,
  hasTransparency: true,
  mask: { cols: 1, rows: 1, cells: new Uint8Array([1]) },
  trim,
});

const crop: EditStep = { id: 'c', tool: 'crop', rect: { x: 500, y: 0, w: 500, h: 500 } };
const quarter: EditStep = { id: 't', tool: 'turn', quarter: 1, flipX: false, flipY: false };
const whole = (w: number, h: number): PixelRect => ({ x: 0, y: 0, w, h });

function run(designs: Design[], steps: EditStep[], result: Finished | null, ids = ['d1']) {
  const sheet: Sheet = { designs, settings: DEFAULT_SETTINGS };
  return finishEdit({
    sheet,
    assets: new Map([['root', root]]),
    designIds: ids,
    root,
    steps,
    finished: result,
  });
}

function near(d: Design | undefined, expected: Partial<Design>): void {
  for (const [key, value] of Object.entries(expected)) {
    const actual = d?.[key as keyof Design];
    if (typeof value === 'number') expect(actual as number).toBeCloseTo(value, 9);
    else expect(actual).toEqual(value);
  }
}

describe('Done puts the edit on the sheet', () => {
  it('crop keeps printed scale and position', async () => {
    const out = await run([design('d1')], [crop], finished(whole(500, 500)));
    near(out.sheet.designs[0], { widthMm: 50, heightMm: 50, xMm: 225, yMm: 100, angleDeg: 0 });
    expect(out.sheet.designs[0]?.assetId).toBe(out.asset?.id);
    expect(out.asset).toMatchObject({
      name: 'logo',
      format: 'jpg',
      widthPx: 500,
      edit: { originalId: 'root', steps: [crop], trim: whole(500, 500) },
    });
  });

  it('crop on a rotated, flipped design moves the centre along the rotated axes', async () => {
    const turned = design('d1', { angleDeg: 90, flipX: true });
    const out = await run([turned], [crop], finished(whole(500, 500)));
    near(out.sheet.designs[0], { xMm: 200, yMm: 75, angleDeg: 90, flipX: true, flipY: false });
  });

  it('the trimmed margin is folded into the centre', async () => {
    // The crop's result is 500 × 500; its right 100 px were clear and trimmed away.
    const out = await run([design('d1')], [crop], finished({ x: 0, y: 0, w: 400, h: 500 }));
    near(out.sheet.designs[0], { widthMm: 40, heightMm: 50, xMm: 220, yMm: 100 });
  });

  it('a quarter turn turns the design back so the art prints as before', async () => {
    const out = await run([design('d1')], [quarter], finished(whole(500, 1000)));
    near(out.sheet.designs[0], { widthMm: 50, heightMm: 100, xMm: 200, yMm: 100, angleDeg: 270 });
  });

  it('a mirrored design turns the other way, so the root corner prints where it did', async () => {
    // Root pixel (0, 0) printed at (250, 75) mm before; after the turn it still does.
    const out = await run([design('d1', { flipX: true })], [quarter], finished(whole(500, 1000)));
    near(out.sheet.designs[0], { widthMm: 50, heightMm: 100, angleDeg: 90, flipX: true });
  });

  it('a stretched design keeps each axis scale through a quarter turn', async () => {
    const stretched = design('d1', { heightMm: 25 });
    const out = await run([stretched], [quarter], finished(whole(500, 1000)));
    near(out.sheet.designs[0], { widthMm: 25, heightMm: 100, angleDeg: 270 });
  });

  it('a mirror in the edit toggles the design mirror, so the print does not change', async () => {
    const mirror: EditStep = { id: 'm', tool: 'turn', quarter: 0, flipX: true, flipY: false };
    const out = await run([design('d1', { angleDeg: 45 })], [mirror], finished(whole(1000, 500)));
    near(out.sheet.designs[0], { xMm: 200, yMm: 100, angleDeg: 45, flipX: true, flipY: false });
  });

  it('re-edit removing an earlier crop restores the uncropped size and place', async () => {
    const first = await run(
      [design('d1', { angleDeg: 30, flipY: true })],
      [quarter, crop],
      finished({ x: 10, y: 20, w: 300, h: 400 }),
    );
    const edited = first.asset as ImageAsset;
    const again = await finishEdit({
      sheet: first.sheet,
      assets: new Map([
        ['root', root],
        [edited.id, edited],
      ]),
      designIds: ['d1'],
      root,
      steps: [],
      finished: null,
    });
    expect(again.asset).toBeNull();
    near(again.sheet.designs[0], { ...design('d1', { angleDeg: 30, flipY: true }) });
  });

  it('upscale keeps the printed size and place through every move', async () => {
    // Off-centre art, turned and cropped: the result is 500 × 500 root px, trimmed unevenly.
    const steps = [quarter, crop];
    const trim = { x: 10, y: 20, w: 300, h: 400 };
    const twice = { x: 20, y: 40, w: 600, h: 800 };
    const start = [design('d1', { angleDeg: 30, flipY: true })];
    const plain = await run(start, steps, finished(trim));
    const sheet: Sheet = { designs: start, settings: DEFAULT_SETTINGS };
    const at = (assets: ImageAsset[]) =>
      new Map([['root', root], ...assets.map((a) => [a.id, a] as const)]);
    // 1 → 2: the root's design onto an upscaled edit.
    const up = await finishEdit({
      sheet,
      assets: at([]),
      designIds: ['d1'],
      root,
      steps,
      finished: finished(twice, 'up'),
      upscale: 2,
    });
    expect(up.asset?.edit?.upscale).toBe(2);
    const { assetId: _p, ...samePlace } = plain.sheet.designs[0] as Design;
    near(up.sheet.designs[0], samePlace);
    expect(up.sheet.designs[0]?.assetId).toBe(up.asset?.id);
    const upAsset = up.asset as ImageAsset;
    // 2 → 2 with one more crop, against the same crop without the upscale.
    const more: EditStep = { id: 'c2', tool: 'crop', rect: { x: 600, y: 0, w: 300, h: 500 } };
    const moreTrim = { x: 4, y: 6, w: 200, h: 290 };
    const plainMore = await finishEdit({
      sheet: plain.sheet,
      assets: at([plain.asset as ImageAsset]),
      designIds: ['d1'],
      root,
      steps: [...steps, more],
      finished: finished(moreTrim, 'pm'),
    });
    const upMore = await finishEdit({
      sheet: up.sheet,
      assets: at([upAsset]),
      designIds: ['d1'],
      root,
      steps: [...steps, more],
      finished: finished({ x: 8, y: 12, w: 400, h: 580 }, 'um'),
      upscale: 2,
    });
    const { assetId: _a, ...sameMore } = plainMore.sheet.designs[0] as Design;
    near(upMore.sheet.designs[0], sameMore);
    // 2 → 1: the upscale removed, the steps kept.
    const down = await finishEdit({
      sheet: up.sheet,
      assets: at([upAsset]),
      designIds: ['d1'],
      root,
      steps,
      finished: finished(trim, 'down'),
    });
    const { assetId: _b, ...samePlain } = plain.sheet.designs[0] as Design;
    near(down.sheet.designs[0], samePlain);
    // 2 → root: back to the original.
    const back = await finishEdit({
      sheet: up.sheet,
      assets: at([upAsset]),
      designIds: ['d1'],
      root,
      steps: [],
      finished: null,
    });
    near(back.sheet.designs[0], { ...design('d1', { angleDeg: 30, flipY: true }) });
  });

  it('back to original returns the root id and creates no asset', async () => {
    const out = await run([design('d1')], [], null);
    expect(out.asset).toBeNull();
    expect(out.mask).toBeNull();
    near(out.sheet.designs[0], { ...design('d1') });
  });

  it('only this one leaves the copies on the old image', async () => {
    const out = await run([design('d1'), design('d2')], [crop], finished(whole(500, 500)));
    expect(out.sheet.designs.map((d) => d.assetId)).toEqual([out.asset?.id, 'root']);
    expect(out.sheet.designs[1]).toEqual(design('d2'));
  });

  it('all copies move every design with that assetId', async () => {
    const designs = [design('d1'), design('d2', { xMm: 400 })];
    const out = await run(designs, [crop], finished(whole(500, 500)), ['d1', 'd2']);
    expect(out.sheet.designs.map((d) => [d.assetId, d.xMm])).toEqual([
      [out.asset?.id, 225],
      [out.asset?.id, 425],
    ]);
  });

  it('the same pixels from another recipe get another id', async () => {
    const a = await run([design('d1')], [crop], finished(whole(500, 500)));
    const b = await run(
      [design('d1')],
      [crop, quarter, quarter, quarter, quarter],
      finished(whole(500, 500)),
    );
    expect(a.asset?.id).not.toBe(b.asset?.id);
    expect(a.asset?.id).toMatch(/^img-[0-9a-f]{24}$/);
  });
});
