import { describe, expect, it } from 'vitest';
import { applyEdges } from '@/photo/ops/edges';
import { applyKnockout } from '@/photo/ops/knockout';
import { applyTransparency, softCount } from '@/photo/ops/transparency';
import type { Rgba } from '@/photo/types';

function image(w: number, h: number, paint: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

const pixel = (img: Rgba, x: number, y: number): number[] =>
  Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

const art = (): Rgba =>
  image(
    4,
    1,
    (x) =>
      [
        [0, 0, 0, 255],
        [255, 0, 0, 255],
        [128, 0, 0, 255],
        [10, 10, 10, 255],
      ][x] ?? [],
  );

const square = (): Rgba =>
  image(20, 20, (x, y) =>
    x >= 5 && x < 15 && y >= 5 && y < 15 ? [0, 90, 200, 255] : [0, 0, 0, 0],
  );

const soft = (): Rgba => image(4, 1, (x) => [9, 9, 9, [0, 60, 200, 255][x] ?? 0]);

const inkedCount = (img: Rgba): number => softCount(img).inked;

describe('knockout', () => {
  it('a full fade range clears pure black and turns dark red into see-through red', () => {
    const img = art();
    applyKnockout(img, { colour: 'black', tolerance: 0, fade: 100 });
    expect(pixel(img, 0, 0)[3]).toBe(0);
    expect(pixel(img, 1, 0)).toEqual([255, 0, 0, 255]);
    // Dark red is red at half strength: on a black shirt it looks the same.
    expect(pixel(img, 2, 0)).toEqual([255, 0, 0, 128]);
  });

  it('the tolerance clears near-black; colours past the fade range stay solid and unchanged', () => {
    const img = art();
    applyKnockout(img, { colour: 'black', tolerance: 10, fade: 30 });
    expect(pixel(img, 3, 0)[3]).toBe(0);
    expect(pixel(img, 2, 0)).toEqual([128, 0, 0, 255]);
    const hard = art();
    applyKnockout(hard, { colour: 'black', tolerance: 10, fade: 0 });
    expect(pixel(hard, 3, 0)[3]).toBe(0);
    expect(pixel(hard, 2, 0)).toEqual([128, 0, 0, 255]);
  });

  it('a colour inside the fade range fades in between and looks the same on the shirt', () => {
    // 51 of 255 is 0.2: halfway through a 0.1 tolerance and a 0.2 fade range.
    const img = image(1, 1, () => [51, 0, 0, 255]);
    applyKnockout(img, { colour: 'black', tolerance: 10, fade: 20 });
    const [r, g, b, a] = pixel(img, 0, 0) as [number, number, number, number];
    expect([r, g, b, a]).toEqual([102, 0, 0, 128]);
    expect(Math.round((r * a) / 255)).toBe(51);
  });

  it('white knocks out white and keeps black and strong red solid', () => {
    const img = image(
      3,
      1,
      (x) =>
        [
          [0, 0, 0, 255],
          [255, 255, 255, 255],
          [210, 30, 40, 255],
        ][x] ?? [],
    );
    applyKnockout(img, { colour: 'white', tolerance: 10, fade: 30 });
    expect(pixel(img, 2, 0)).toEqual([210, 30, 40, 255]);
    expect(pixel(img, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(img, 1, 0)[3]).toBe(0);
  });
});

describe('edges', () => {
  it('on a shrunk preview, 1 px and 2 px fade the outline by their share of a preview pixel', () => {
    const one = square();
    applyEdges(one, { shrink: 1, fringe: false }, 0.25);
    const two = square();
    applyEdges(two, { shrink: 2, fringe: false }, 0.25);
    expect(inkedCount(one)).toBe(10 * 10);
    expect(pixel(one, 5, 5)[3]).toBe(191);
    expect(pixel(two, 5, 5)[3]).toBe(128);
    expect(pixel(two, 6, 6)[3]).toBe(255);
  });

  it('shrink 1 px removes exactly the outer ring', () => {
    const img = square();
    applyEdges(img, { shrink: 1, fringe: false });
    expect(inkedCount(img)).toBe(8 * 8);
    expect(pixel(img, 5, 5)[3]).toBe(0);
    expect(pixel(img, 6, 6)[3]).toBe(255);
    const two = square();
    applyEdges(two, { shrink: 2, fringe: false });
    expect(inkedCount(two)).toBe(6 * 6);
  });

  it('art touching the image edge loses its outer ring there too', () => {
    const full = image(6, 6, () => [0, 90, 200, 255]);
    applyEdges(full, { shrink: 1, fringe: false });
    expect(inkedCount(full)).toBe(4 * 4);
  });

  it('remove fringe gives the edge pixels the colour of the art beside them', () => {
    // A blue square with a light rim left by a white background.
    const img = image(20, 20, (x, y) => {
      if (x < 5 || x >= 15 || y < 5 || y >= 15) return [0, 0, 0, 0];
      const rim = x === 5 || x === 14 || y === 5 || y === 14;
      return rim ? [200, 220, 255, 255] : [0, 90, 200, 255];
    });
    applyEdges(img, { shrink: 0, fringe: true });
    expect(pixel(img, 5, 9)).toEqual([0, 90, 200, 255]);
    expect(pixel(img, 9, 14)).toEqual([0, 90, 200, 255]);
    expect(inkedCount(img)).toBe(100);
  });
});

describe('transparency fixer', () => {
  it('counts the soft pixels and the inked ones', () => {
    expect(softCount(soft())).toEqual({ soft: 2, wide: 0, inked: 3 });
  });

  it('counts a wide soft area as wide and an edge ring as not', () => {
    const glow = {
      width: 20,
      height: 20,
      data: new Uint8ClampedArray(20 * 20 * 4).fill(120),
    };
    expect(softCount(glow)).toEqual({ soft: 400, wide: 400, inked: 400 });
    const ring = { width: 20, height: 20, data: new Uint8ClampedArray(20 * 20 * 4) };
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        if (x < 5 || x > 14 || y < 5 || y > 14) continue;
        const edge = x === 5 || x === 14 || y === 5 || y === 14;
        ring.data[(y * 20 + x) * 4 + 3] = edge ? 128 : 255;
      }
    }
    expect(softCount(ring)).toEqual({ soft: 36, wide: 0, inked: 100 });
  });

  it('after Make solid no pixel is soft: at or above the threshold solid, below clear', () => {
    const img = soft();
    applyTransparency(img, { mode: 'solid', threshold: 128 });
    expect(softCount(img).soft).toBe(0);
    expect([1, 2, 3].map((x) => pixel(img, x, 0)[3])).toEqual([0, 255, 255]);
  });

  it('Remove clears every soft pixel; show marks them magenta', () => {
    const removed = soft();
    applyTransparency(removed, { mode: 'remove', threshold: 128 });
    expect([1, 2, 3].map((x) => pixel(removed, x, 0)[3])).toEqual([0, 0, 255]);
    const shown = soft();
    applyTransparency(shown, { mode: 'show', threshold: 128 });
    expect(pixel(shown, 1, 0)).toEqual([255, 0, 255, 255]);
    expect(pixel(shown, 3, 0)).toEqual([9, 9, 9, 255]);
  });
});
