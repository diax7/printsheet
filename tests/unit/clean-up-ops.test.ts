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

const solid = (w: number, h: number): Rgba => image(w, h, () => [0, 90, 200, 255]);
const alpha = (img: Rgba, x: number, y: number): number => pixel(img, x, y)[3] ?? -1;
const round = (img: Rgba, radius: number, scale = 1): number =>
  applyEdges(img, { shrink: 0, fringe: false, round: radius }, scale);

describe('round corners', () => {
  it('round 0 changes nothing', () => {
    const img = solid(20, 20);
    expect(round(img, 0)).toBe(0);
    expect(inkedCount(img)).toBe(400);
  });

  it('clears each corner, keeps the middle and the straight edges, and softens the curve', () => {
    const img = solid(40, 30);
    expect(round(img, 10)).toBeGreaterThan(0);
    for (const [x, y] of [
      [0, 0],
      [39, 0],
      [0, 29],
      [39, 29],
    ] as const)
      expect(alpha(img, x, y)).toBe(0);
    expect(alpha(img, 20, 15)).toBe(255);
    expect(alpha(img, 20, 0)).toBe(255);
    expect(alpha(img, 0, 15)).toBe(255);
    // Pixels the curve crosses are partly clear.
    const corner = Array.from({ length: 100 }, (_, i) => alpha(img, i % 10, Math.floor(i / 10)));
    expect(corner.filter((a) => a > 0 && a < 255).length).toBeGreaterThan(5);
  });

  it('is symmetric in all four corners', () => {
    const img = solid(30, 20);
    round(img, 7);
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 30; x++) {
        expect(alpha(img, x, y)).toBe(alpha(img, 29 - x, y));
        expect(alpha(img, x, y)).toBe(alpha(img, x, 19 - y));
      }
  });

  it('a square at half its side is a circle', () => {
    const img = solid(40, 40);
    round(img, 20);
    // The circle touches the middle of each side: those pixels are nearly solid, the next solid.
    expect(alpha(img, 20, 20)).toBe(255);
    expect(alpha(img, 20, 0)).toBeGreaterThan(240);
    expect(alpha(img, 20, 1)).toBe(255);
    expect(alpha(img, 1, 20)).toBe(255);
    expect(alpha(img, 4, 4)).toBe(0);
    // The ink left, edge pixels counted by their share, is pi r^2.
    let ink = 0;
    for (let k = 3; k < img.data.length; k += 4) ink += (img.data[k] as number) / 255;
    expect(Math.abs(ink - Math.PI * 400)).toBeLessThan(3);
  });

  it('a radius past half the shorter side is a pill', () => {
    const img = solid(60, 20);
    const pill = solid(60, 20);
    round(img, 500);
    round(pill, 10);
    expect(img.data).toEqual(pill.data);
    expect(alpha(img, 30, 0)).toBe(255);
    expect(alpha(img, 0, 10)).toBeGreaterThan(240);
    expect(alpha(img, 1, 10)).toBe(255);
    expect(alpha(img, 1, 1)).toBe(0);
  });

  it('on a preview at scale 0.5 the radius halves', () => {
    const preview = solid(20, 20);
    const full = solid(20, 20);
    round(preview, 12, 0.5);
    round(full, 6);
    expect(preview.data).toEqual(full.data);
  });

  it('with a shrink, rounds inside the shrunk box: no flat spot where the curve meets it', () => {
    // An opaque square, shrunk 1 px and fully rounded, is the 38 px circle one pixel in.
    const shrunk = solid(40, 40);
    applyEdges(shrunk, { shrink: 1, fringe: false, round: 20 });
    const inner = solid(38, 38);
    round(inner, 19);
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++) {
        const inside = x > 0 && y > 0 && x < 39 && y < 39;
        expect(alpha(shrunk, x, y)).toBe(inside ? alpha(inner, x - 1, y - 1) : 0);
      }
  });

  it('only lowers alpha, so a clear pixel stays clear and colours are untouched', () => {
    const img = image(20, 20, (x) => (x < 10 ? [0, 0, 0, 0] : [9, 8, 7, 255]));
    round(img, 8);
    expect(pixel(img, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(img, 19, 10)).toEqual([9, 8, 7, 255]);
    expect(pixel(img, 19, 0).slice(0, 3)).toEqual([9, 8, 7]);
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
