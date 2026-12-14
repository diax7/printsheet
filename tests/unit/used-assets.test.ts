import { describe, expect, it } from 'vitest';
import { restoreEdits, usedAssetIds } from '@/store/used-assets';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';

function image(id: string, extra: Partial<ImageAsset> = {}): ImageAsset {
  return {
    id,
    name: id,
    blob: new Blob([id]),
    widthPx: 100,
    heightPx: 50,
    hasTransparency: true,
    ...extra,
  };
}

const design = (id: string, assetId: string): Design => ({
  id,
  assetId,
  name: id,
  xMm: 10,
  yMm: 10,
  widthMm: 10,
  heightMm: 5,
  angleDeg: 0,
  flipX: false,
  flipY: false,
  locked: false,
});

const vector = {
  type: 'svg' as const,
  sourceId: 'src',
  blob: new Blob(['<svg/>']),
  page: 1,
  crop: { x: 0, y: 0, w: 1, h: 1 },
  sizeMm: { w: 10, h: 5 },
};

describe('the images a sheet needs', () => {
  it('usedAssetIds includes originalId and fromVector', () => {
    const assets = new Map([
      [
        'e',
        image('e', {
          edit: { originalId: 'r', steps: [], trim: { x: 0, y: 0, w: 1, h: 1 }, fromVector: 'v' },
        }),
      ],
      ['r', image('r')],
      ['v', image('v', { vector })],
      ['plain', image('plain')],
      ['unused', image('unused')],
    ]);
    const sheet: Sheet = {
      designs: [design('d1', 'e'), design('d2', 'plain'), design('d3', 'e')],
      settings: DEFAULT_SETTINGS,
    };
    expect([...usedAssetIds(sheet, assets)].toSorted()).toEqual(['e', 'plain', 'r', 'v']);
  });

  it('restoreEdits attaches checked edits and drops broken ones, keeping every image', () => {
    const assets = new Map([
      ['e', image('e')],
      ['bad', image('bad')],
      ['r', image('r')],
    ]);
    const raw = new Map<string, unknown>([
      [
        'e',
        {
          originalId: 'r',
          steps: [{ id: 'a', tool: 'turn', quarter: 1, flipX: false, flipY: false }],
          trim: { x: 0, y: 0, w: 1, h: 1 },
        },
      ],
      ['bad', { originalId: 'missing', steps: [] }],
    ]);
    const dropped = restoreEdits(assets, raw);
    expect(dropped).toBe(1);
    expect(assets.get('e')?.edit?.originalId).toBe('r');
    expect(assets.get('bad')?.edit).toBeUndefined();
    expect(assets.size).toBe(3);
  });

  it('an edit cannot start from another edited image, even one whose own edit is broken', () => {
    const assets = new Map([
      ['a', image('a')],
      ['b', image('b')],
      ['r', image('r')],
    ]);
    const raw = new Map<string, unknown>([
      ['a', { originalId: 'b', steps: [] }],
      ['b', { originalId: 'r', steps: 'broken' }],
    ]);
    expect(restoreEdits(assets, raw)).toBe(2);
  });
});
