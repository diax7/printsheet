import { describe, expect, it } from 'vitest';
import {
  applyFilter,
  applyRecolour,
  FILTER_DEFAULTS,
  type FilterSettings,
} from '@/photo/ops/colour';
import type { Rgba } from '@/photo/types';

/** Every colour step of 17 with a spread of alphas, including clear and solid. */
function sampler(): Rgba {
  const values: number[] = [];
  for (let r = 0; r < 256; r += 17)
    for (let g = 0; g < 256; g += 51)
      for (let b = 0; b < 256; b += 85) values.push(r, g, b, (r + g + b) % 256);
  const data = Uint8ClampedArray.from(values);
  return { width: data.length / 4, height: 1, data };
}

const grey = (v: number): Rgba => ({
  width: 1,
  height: 1,
  data: Uint8ClampedArray.of(v, v, v, 255),
});

const alphas = (img: Rgba): number[] => Array.from(img.data.filter((_, i) => i % 4 === 3));

describe('colour maps', () => {
  it('recolour keeps alpha exactly', () => {
    const img = sampler();
    const before = alphas(img);
    applyRecolour(img, { mode: 'colour', colour: '#12ab34' });
    expect(alphas(img)).toEqual(before);
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] === 0) continue;
      expect(Array.from(img.data.subarray(i, i + 3))).toEqual([0x12, 0xab, 0x34]);
    }
  });

  it('invert twice is the identity', () => {
    const img = sampler();
    const before = img.data.slice();
    applyRecolour(img, { mode: 'invert', colour: '#000000' });
    expect(img.data).not.toEqual(before);
    applyRecolour(img, { mode: 'invert', colour: '#000000' });
    expect(img.data).toEqual(before);
  });

  it('posterize 2 leaves only 0 or 255 per channel', () => {
    const img = sampler();
    applyFilter(img, { ...FILTER_DEFAULTS, filter: 'posterize', level: 2, strength: 100 });
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) expect([0, 255]).toContain(img.data[i + c]);
    }
  });

  it('threshold cuts at the level; duotone runs dark to light', () => {
    const cut = { ...FILTER_DEFAULTS, filter: 'threshold' as const, level: 128, strength: 100 };
    const below = grey(127);
    const at = grey(128);
    applyFilter(below, cut);
    applyFilter(at, cut);
    expect(Array.from(below.data)).toEqual([0, 0, 0, 255]);
    expect(Array.from(at.data)).toEqual([255, 255, 255, 255]);
    const duo: FilterSettings = {
      ...FILTER_DEFAULTS,
      filter: 'duotone',
      strength: 100,
      dark: '#200040',
      light: '#ffe0a0',
    };
    const black = grey(0);
    const white = grey(255);
    applyFilter(black, duo);
    applyFilter(white, duo);
    expect(Array.from(black.data)).toEqual([0x20, 0x00, 0x40, 255]);
    expect(Array.from(white.data)).toEqual([0xff, 0xe0, 0xa0, 255]);
  });

  it('filters never change alpha, and strength 0 changes nothing', () => {
    for (const filter of ['grayscale', 'posterize', 'threshold', 'duotone'] as const) {
      const img = sampler();
      const before = img.data.slice();
      applyFilter(img, { ...FILTER_DEFAULTS, filter, strength: 0 });
      expect(img.data).toEqual(before);
      applyFilter(img, { ...FILTER_DEFAULTS, filter, strength: 100 });
      expect(alphas(img)).toEqual(alphas({ ...img, data: before }));
    }
  });
});
