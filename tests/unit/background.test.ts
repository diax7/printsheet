import { describe, expect, it } from 'vitest';
import {
  applyBackground,
  detectBorderColour,
  type BackgroundSettings,
} from '@/photo/ops/background';
import type { Rgba } from '@/photo/types';

function image(w: number, h: number, paint: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

const pixel = (img: Rgba, x: number, y: number): number[] =>
  Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

/** A red disc of radius 30 on white, its edge anti-aliased over one pixel. */
const disc = (): Rgba =>
  image(100, 100, (x, y) => {
    const a = Math.min(1, Math.max(0, 30.5 - Math.hypot(x + 0.5 - 50, y + 0.5 - 50)));
    return [255, Math.round(255 * (1 - a)), Math.round(255 * (1 - a)), 255];
  });

/** A red ring (radius 15 to 30) on white, with white inside it. */
const ring = (): Rgba =>
  image(100, 100, (x, y) => {
    const r = Math.hypot(x + 0.5 - 50, y + 0.5 - 50);
    return r >= 15 && r <= 30 ? [220, 20, 30, 255] : [255, 255, 255, 255];
  });

/** Inked pixels still holding some of the white: the fringe. */
function fringe(img: Rgba): number {
  let count = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] && (img.data[i + 1] as number) > 40) count++;
  }
  return count;
}

/** A grey ramp from a white border into black: each step is a blend of black and white. */
const ramp = (): Rgba =>
  image(20, 1, (x) => {
    const v = x < 5 ? 255 : Math.max(0, 255 - (x - 4) * 40);
    return [v, v, v, 255];
  });

/** For pixels 5 to 7 of a ramp: 1 where the soft edge made it see-through. */
const softened = (img: Rgba): number[] =>
  [5, 6, 7].map((x) => pixel(img, x, 0)[3] as number).map((a) => (a < 255 ? 1 : 0));

const white: BackgroundSettings = { colour: '#ffffff', tolerance: 20, mode: 'edges', soft: true };

describe('background removal', () => {
  it('finds a white border when nearly all of it is white', () => {
    const found = detectBorderColour(disc());
    expect(found?.colour).toBe('#ffffff');
    expect(found?.share).toBeGreaterThan(0.9);
  });

  it('a gradient border, a photo-like border or a clear border has no background colour', () => {
    expect(detectBorderColour(image(100, 60, (x) => [x * 2.5, 100, 200 - x, 255]))).toBeNull();
    const noisy = image(80, 80, (x, y) => [(x * 37 + y * 91) % 256, (x * 53) % 256, y * 3, 255]);
    expect(detectBorderColour(noisy)).toBeNull();
    expect(detectBorderColour(image(50, 50, () => [255, 255, 255, 0]))).toBeNull();
  });

  it('a light border with a little noise is still found, and removed', () => {
    const jpeg = image(60, 60, (x, y) => {
      const n = ((x * 7 + y * 13) % 7) - 3;
      return x > 20 && x < 40 && y > 20 && y < 40
        ? [10, 10, 10, 255]
        : [250 + n, 248 + n, 244, 255];
    });
    const found = detectBorderColour(jpeg);
    if (!found) throw new Error('not found');
    applyBackground(jpeg, { ...white, colour: found.colour });
    expect(pixel(jpeg, 2, 2)[3]).toBe(0);
    expect(pixel(jpeg, 30, 30)).toEqual([10, 10, 10, 255]);
  });

  it('from edges keeps an enclosed white eye; everywhere clears it', () => {
    const edges = ring();
    applyBackground(edges, { ...white, soft: false });
    expect(pixel(edges, 50, 50)).toEqual([255, 255, 255, 255]);
    expect(pixel(edges, 2, 2)[3]).toBe(0);
    expect(pixel(edges, 50, 27)).toEqual([220, 20, 30, 255]);
    const everywhere = ring();
    applyBackground(everywhere, { ...white, soft: false, mode: 'everywhere' });
    expect(pixel(everywhere, 50, 50)[3]).toBe(0);
    expect(pixel(everywhere, 2, 2)[3]).toBe(0);
  });

  it('a soft edge leaves no fringe of the removed colour', () => {
    const hard = disc();
    applyBackground(hard, { ...white, soft: false });
    // Without it, the pink mix of red and white stays round the disc.
    expect(fringe(hard)).toBeGreaterThan(20);
    const soft = disc();
    applyBackground(soft, white);
    expect(fringe(soft)).toBe(0);
    expect(pixel(soft, 50, 50)).toEqual([255, 0, 0, 255]);
  });

  it('with a soft edge, a 1 px outline keeps the white inside it', () => {
    // A white square with a black outline one pixel wide, on white.
    const img = image(40, 40, (x, y) => {
      const inSquare = x >= 10 && x < 30 && y >= 10 && y < 30;
      const onLine = inSquare && (x === 10 || x === 29 || y === 10 || y === 29);
      return onLine ? [0, 0, 0, 255] : [255, 255, 255, 255];
    });
    applyBackground(img, white);
    expect(pixel(img, 5, 5)[3]).toBe(0);
    expect(pixel(img, 10, 20)).toEqual([0, 0, 0, 255]);
    // The white right inside the line, and two pixels in, are untouched.
    expect(pixel(img, 11, 20)).toEqual([255, 255, 255, 255]);
    expect(pixel(img, 12, 20)).toEqual([255, 255, 255, 255]);
  });

  it('with a soft edge, a 1 px diagonal outline keeps the white inside it', () => {
    // A white diamond whose outline pixels touch only at their corners.
    const img = image(61, 61, (x, y) =>
      Math.abs(x - 30) + Math.abs(y - 30) === 15 ? [0, 0, 0, 255] : [255, 255, 255, 255],
    );
    applyBackground(img, white);
    expect(pixel(img, 2, 2)[3]).toBe(0);
    let changed = 0;
    for (let y = 0; y < 61; y++) {
      for (let x = 0; x < 61; x++) {
        const inside = Math.abs(x - 30) + Math.abs(y - 30) < 15;
        if (inside && pixel(img, x, y).join() !== '255,255,255,255') changed++;
      }
    }
    expect(changed).toBe(0);
  });

  it('on a half-size preview the soft edge is one pixel wide, at full size two', () => {
    const full = ramp();
    applyBackground(full, { ...white, tolerance: 0 }, 1);
    const half = ramp();
    applyBackground(half, { ...white, tolerance: 0 }, 0.5);
    expect(softened(full)).toEqual([1, 1, 0]);
    expect(softened(half)).toEqual([1, 0, 0]);
  });

  it('pixels that are clear already stay clear, and their colour is not kept', () => {
    const img = image(20, 20, (x) => (x < 10 ? [0, 0, 0, 0] : [255, 255, 255, 255]));
    applyBackground(img, white);
    expect(pixel(img, 15, 5)).toEqual([0, 0, 0, 0]);
  });
});
