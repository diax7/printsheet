import { describe, expect, it } from 'vitest';
import { fullMask } from '@/model/mask';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';
import { removeBackgrounds, type Made } from '@/photo/batch-background';
import { createStore } from '@/store/store';

const image = (id: string): ImageAsset => ({
  id,
  name: id,
  blob: new Blob([id]),
  widthPx: 400,
  heightPx: 400,
  hasTransparency: false,
  format: 'png',
});

const design = (id: string, assetId: string, locked = false): Design => ({
  id,
  assetId,
  name: assetId,
  xMm: 50,
  yMm: 50,
  widthMm: 100,
  heightMm: 100,
  angleDeg: 0,
  flipX: false,
  flipY: false,
  locked,
});

/** The edited image of `root`: same size, its background gone. */
const edited = (root: ImageAsset): Made => ({
  root,
  asset: { ...image(`${root.id}-edited`), hasTransparency: true },
  mask: fullMask(),
});

function setUp(designs: Design[], roots: ImageAsset[]) {
  const sheet: Sheet = { designs, settings: { ...DEFAULT_SETTINGS } };
  const store = createStore(sheet);
  store.addAssets(roots);
  return store;
}

describe('removeBackgrounds', () => {
  it('moves every unlocked design onto its edited image, in one undo step', async () => {
    const a = image('a');
    const b = image('b');
    const store = setUp([design('d1', 'a'), design('d2', 'a'), design('d3', 'b')], [a, b]);
    const result = await removeBackgrounds(
      store,
      [a, b],
      () => {},
      async (r) => edited(r),
    );
    expect(result.removed.map((r) => r.id)).toEqual(['a', 'b']);
    expect(store.get().sheet.designs.map((d) => d.assetId)).toEqual([
      'a-edited',
      'a-edited',
      'b-edited',
    ]);
    expect(store.get().assets.get('a')).toBeDefined();
    store.undo();
    expect(store.get().sheet.designs.map((d) => d.assetId)).toEqual(['a', 'a', 'b']);
  });

  it('leaves a locked copy on its original image', async () => {
    const a = image('a');
    const store = setUp([design('d1', 'a', true), design('d2', 'a')], [a]);
    await removeBackgrounds(
      store,
      [a],
      () => {},
      async (r) => edited(r),
    );
    expect(store.get().sheet.designs.map((d) => d.assetId)).toEqual(['a', 'a-edited']);
  });

  it('skips an image whose designs were deleted while it was worked on', async () => {
    const a = image('a');
    const store = setUp([design('d1', 'a')], [a]);
    const result = await removeBackgrounds(
      store,
      [a],
      () => {},
      async (r) => {
        store.commit({ ...store.get().sheet, designs: [] });
        return edited(r);
      },
    );
    expect(result.removed).toEqual([]);
    expect(store.get().assets.has('a-edited')).toBe(false);
  });

  it('keeps going past a failed image and says why it failed', async () => {
    const a = image('a');
    const b = image('b');
    const c = image('c');
    const store = setUp([design('d1', 'a'), design('d2', 'b'), design('d3', 'c')], [a, b, c]);
    const progress: number[] = [];
    const result = await removeBackgrounds(
      store,
      [a, b, c],
      (done) => progress.push(done),
      async (r) => {
        if (r.id === 'a') throw new Error('Nothing left to print: everything was removed.');
        return r.id === 'b' ? null : edited(r);
      },
    );
    expect(progress).toEqual([1, 2, 3]);
    expect(result.failed).toEqual([
      { asset: a, reason: 'the whole image is close to the background colour' },
    ]);
    expect(result.kept).toEqual([b]);
    expect(result.removed).toEqual([c]);
    expect(store.get().sheet.designs.map((d) => d.assetId)).toEqual(['a', 'b', 'c-edited']);
  });
});
