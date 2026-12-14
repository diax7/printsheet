import { describe, expect, it } from 'vitest';
import { upscale2x } from '@/photo/ops/upscale';
import type { Rgba } from '@/photo/types';

function image(w: number, h: number, paint: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

function mirror(img: Rgba): Rgba {
  return image(img.width, img.height, (x, y) => {
    const i = (y * img.width + (img.width - 1 - x)) * 4;
    return Array.from(img.data.subarray(i, i + 4));
  });
}

describe('upscale 2x', () => {
  it('doubles the size and keeps a plain colour exactly', () => {
    const out = upscale2x(image(7, 5, () => [30, 140, 220, 255]));
    expect([out.width, out.height]).toEqual([14, 10]);
    for (let i = 0; i < out.data.length; i += 4) {
      expect(Array.from(out.data.subarray(i, i + 4))).toEqual([30, 140, 220, 255]);
    }
  });

  it('upscale of a red square on clear black keeps edge RGB red', () => {
    const src = image(12, 12, (x, y) =>
      x >= 3 && x < 9 && y >= 3 && y < 9 ? [255, 0, 0, 255] : [0, 0, 0, 0],
    );
    const out = upscale2x(src);
    let edge = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      const a = out.data[i + 3] as number;
      if (a === 0) {
        expect(Array.from(out.data.subarray(i, i + 3))).toEqual([0, 0, 0]);
        continue;
      }
      if (a < 255) edge++;
      expect(Array.from(out.data.subarray(i, i + 3))).toEqual([255, 0, 0]);
    }
    // The square's edge is blended in alpha only.
    expect(edge).toBeGreaterThan(0);
  });

  it('mirroring then upscaling equals upscaling then mirroring: no half-pixel shift', () => {
    let seed = 11;
    const random = (): number => (seed = (seed * 16807) % 2147483647) % 256;
    const src = image(9, 6, () => [random(), random(), random(), random()]);
    const a = upscale2x(mirror(src));
    const b = mirror(upscale2x(src));
    let worst = 0;
    for (let i = 0; i < a.data.length; i++) {
      worst = Math.max(worst, Math.abs((a.data[i] as number) - (b.data[i] as number)));
    }
    expect(worst).toBeLessThanOrEqual(1);
  });

  it('a single opaque pixel stays centred on its own 2 × 2 block', () => {
    const src = image(5, 5, (x, y) => (x === 2 && y === 2 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
    const out = upscale2x(src);
    const alpha = (x: number, y: number): number => out.data[(y * 10 + x) * 4 + 3] as number;
    // The four pixels the source pixel became are the strongest and equal.
    const centre = [alpha(4, 4), alpha(5, 4), alpha(4, 5), alpha(5, 5)];
    expect(new Set(centre).size).toBe(1);
    expect(alpha(3, 4)).toBeLessThan(centre[0] as number);
    expect(alpha(3, 4)).toBe(alpha(6, 4));
  });
});
