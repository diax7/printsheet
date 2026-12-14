import { describe, expect, it } from 'vitest';
import { recipeProblem, resultFrame, frameSize } from '@/photo/frame';
import { downscale } from '@/photo/ops/geometry';
import { applyOutline, outlineWidth, type OutlineSettings } from '@/photo/ops/outline';
import { replay } from '@/photo/recipe';
import type { EditStep, Rgba } from '@/photo/types';

function image(w: number, h: number, paint: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

const pixel = (img: Rgba, x: number, y: number): number[] =>
  Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

const WHITE: OutlineSettings = { width: 3, colour: '#ffffff', minArea: 0 };

const restore = (id: string, points: number[]): EditStep => ({
  id,
  tool: 'brush',
  mode: 'restore',
  radius: 1,
  points,
});

/** 300 DPI: mm per pixel. */
const MM_300 = 25.4 / 300;

const square = (): Rgba =>
  image(20, 20, (x, y) => (x >= 5 && x < 15 && y >= 5 && y < 15 ? [200, 0, 0, 255] : [0, 0, 0, 0]));

describe('outline', () => {
  it('a 2 mm outline on a 300 DPI design adds 24 px each side', () => {
    const width = outlineWidth(2, MM_300);
    expect(width).toBe(24);
    const step: EditStep = { id: 'o', tool: 'outline', width, colour: '#ffffff', minArea: 0 };
    const out = replay(square(), [step], { scale: 1 }).image;
    expect([out.width, out.height]).toEqual([20 + 48, 20 + 48]);
    expect(resultFrame([step], { w: 20, h: 20 }).size).toEqual({ w: 68, h: 68 });
  });

  it('outline pixels are opaque, the art keeps its colour and the far corner stays clear', () => {
    const out = applyOutline(square(), WHITE, 1);
    expect(pixel(out, 3 + 5 - 3, 3 + 10)).toEqual([255, 255, 255, 255]);
    expect(pixel(out, 3 + 10, 3 + 10)).toEqual([200, 0, 0, 255]);
    // The square's corner is 3 px from (2, 2) along each axis: past the outline's round corner.
    expect(pixel(out, 3 + 2, 3 + 2)[3]).toBe(0);
    for (let i = 3; i < out.data.length; i += 4) expect([0, 255]).toContain(out.data[i]);
  });

  it('the distance is exact: the outline is every pixel within the width of the shape', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const art = image(30, 24, () => (random() < 0.03 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
    const out = applyOutline(art, { ...WHITE, width: 4 }, 1);
    const shape: Array<[number, number]> = [];
    for (let y = 0; y < art.height; y++)
      for (let x = 0; x < art.width; x++) if (pixel(art, x, y)[3]) shape.push([x + 4, y + 4]);
    for (let y = 0; y < out.height; y++) {
      for (let x = 0; x < out.width; x++) {
        const near = shape.some(([sx, sy]) => (sx - x) ** 2 + (sy - y) ** 2 <= 16);
        expect(pixel(out, x, y)[3]).toBe(near ? 255 : 0);
      }
    }
  });

  it('a soft edge becomes opaque on the outline colour', () => {
    const art = image(9, 9, (x, y) => (x === 4 && y === 4 ? [0, 0, 0, 128] : [0, 0, 0, 0]));
    const out = applyOutline(art, WHITE, 1);
    // Half black over white.
    expect(pixel(out, 7, 7)).toEqual([127, 127, 127, 255]);
  });

  it('haze does not grow the outline', () => {
    const art = image(20, 20, (x, y) => {
      if (x >= 8 && x < 12 && y >= 8 && y < 12) return [0, 0, 0, 255];
      return [0, 0, 0, 8];
    });
    const out = applyOutline(art, WHITE, 1);
    // A hazy pixel far from the square keeps its haze and gets no outline.
    expect(pixel(out, 3 + 1, 3 + 1)).toEqual([0, 0, 0, 8]);
  });

  it('an isolated 1 px opaque pixel gets no outline at full size or at scale 0.2', () => {
    // 300 DPI: 0.05 mm² is about 7 px².
    const minArea = 0.05 / MM_300 ** 2;
    const art = image(200, 200, (x, y) => {
      if (x === 30 && y === 30) return [0, 0, 0, 255];
      return x >= 100 && x < 160 && y >= 100 && y < 160 ? [0, 0, 0, 255] : [0, 0, 0, 0];
    });
    const step: EditStep = { id: 'o', tool: 'outline', width: 10, colour: '#ffffff', minArea };
    const full = replay(art, [step], { scale: 1 }).image;
    expect(pixel(full, 10 + 30 + 3, 10 + 30)).toEqual([0, 0, 0, 0]);
    expect(pixel(full, 10 + 95, 10 + 130)).toEqual([255, 255, 255, 255]);
    const preview = replay(downscale(art, 0.2), [step], { scale: 0.2 }).image;
    expect(pixel(preview, 2 + 6, 2 + 7)[3]).toBe(0);
    expect(pixel(preview, 2 + 19, 2 + 26)[3]).toBe(255);
  });

  it('a 0.5 mm round dot keeps its outline at full size and at scale 0.2', () => {
    const minArea = 0.05 / MM_300 ** 2;
    const r = 0.25 / MM_300;
    const art = image(100, 100, (x, y) =>
      (x + 0.5 - 50) ** 2 + (y + 0.5 - 50) ** 2 <= r * r ? [0, 0, 0, 255] : [0, 0, 0, 0],
    );
    const step: EditStep = { id: 'o', tool: 'outline', width: 10, colour: '#ffffff', minArea };
    const full = replay(art, [step], { scale: 1 }).image;
    expect(pixel(full, 10 + 50 + 6, 10 + 50)).toEqual([255, 255, 255, 255]);
    const preview = replay(downscale(art, 0.2), [step], { scale: 0.2 }).image;
    expect(pixel(preview, 2 + 10 + 2, 2 + 10)[3]).toBe(255);
  });

  it('outline then turn then crop keeps the frame and the pixels in step', () => {
    const art = image(40, 30, (x, y) => (x < 10 && y < 10 ? [0, 0, 255, 255] : [0, 0, 0, 0]));
    const steps: EditStep[] = [
      { id: 'o', tool: 'outline', width: 4, colour: '#00ff00', minArea: 0 },
      { id: 't', tool: 'turn', quarter: 1, flipX: false, flipY: false },
      // The outline reaches 4 px past the root, so a crop may start there.
      { id: 'c', tool: 'crop', rect: { x: -4, y: -4, w: 20, h: 20 } },
    ];
    const out = replay(art, steps, { scale: 1 }).image;
    const frame = resultFrame(steps, { w: 40, h: 30 });
    expect({ w: out.width, h: out.height }).toEqual(frameSize(frame));
    // Turned clockwise: the root's top-left corner is now top-right. Outline then blue.
    expect(pixel(out, 19, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(out, 19, 6)).toEqual([0, 255, 0, 255]);
    expect(pixel(out, 10, 10)).toEqual([0, 0, 255, 255]);
  });

  it('restore inside the outline margin is clear; restore on the art brings it back', () => {
    // Red to the root's left edge, so the outline reaches past it; the last column is inked too,
    // so a margin pixel read from the wrong place would not come back clear by luck.
    const art = image(20, 20, (x) => (x < 10 || x === 19 ? [200, 0, 0, 255] : [0, 0, 0, 0]));
    const outline: EditStep = { id: 'o', tool: 'outline', width: 3, colour: '#ffffff', minArea: 0 };
    const erase: EditStep = { id: 'e', tool: 'brush', mode: 'erase', radius: 1, points: [5, 10] };
    const before = replay(art, [outline, erase], { scale: 1 }).image;
    expect(pixel(before, 3 - 2, 3 + 10)).toEqual([255, 255, 255, 255]);
    expect(pixel(before, 3 + 5, 3 + 10)[3]).toBe(0);
    const steps = [outline, erase, restore('r1', [-2, 10]), restore('r2', [5, 10])];
    const out = replay(art, steps, { scale: 1 }).image;
    expect(pixel(out, 3 - 2, 3 + 10)).toEqual([0, 0, 0, 0]);
    expect(pixel(out, 3 + 5, 3 + 10)).toEqual([200, 0, 0, 255]);
  });

  it('an outline that would pass the size limit is refused, naming the limit', () => {
    const steps: EditStep[] = [
      { id: 'o', tool: 'outline', width: 4000, colour: '#ffffff', minArea: 0 },
      { id: 'p', tool: 'outline', width: 4000, colour: '#ffffff', minArea: 0 },
    ];
    expect(recipeProblem(steps.slice(0, 1), { w: 2000, h: 1000 })).toBeNull();
    expect(recipeProblem(steps, { w: 2000, h: 1000 })).toMatch(
      /^Too large: 18000 × 17000 px\. The most is 16384 px a side and 100 MP\.$/,
    );
    // A crop afterwards does not help: the large image is made first.
    const cropped = [...steps, { id: 'c', tool: 'crop', rect: { x: 0, y: 0, w: 10, h: 10 } }];
    expect(recipeProblem(cropped as EditStep[], { w: 2000, h: 1000 })).not.toBeNull();
  });
});
