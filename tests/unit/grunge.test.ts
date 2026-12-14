import { describe, expect, it } from 'vitest';
import { applyGrunge, type GrungeSettings } from '@/photo/ops/grunge';
import { downscale } from '@/photo/ops/geometry';
import { replay } from '@/photo/recipe';
import type { EditStep, Rgba } from '@/photo/types';

function solid(w: number, h: number, alpha = 255): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([30, 90, 200, alpha], i);
  return { width: w, height: h, data };
}

const identity = (x: number, y: number): [number, number] => [x + 0.5, y + 0.5];

const holes = (img: Rgba): boolean[] =>
  Array.from({ length: img.width * img.height }, (_, k) => img.data[k * 4 + 3] === 0);

const share = (mask: boolean[]): number => mask.filter(Boolean).length / mask.length;

const SETTINGS: GrungeSettings = { amount: 40, cell: 10, seed: 7 };

describe('grunge', () => {
  it('leaves only 0 or the original alpha', () => {
    const img = solid(120, 80, 180);
    applyGrunge(img, SETTINGS, identity);
    for (let i = 3; i < img.data.length; i += 4) expect([0, 180]).toContain(img.data[i]);
    expect(share(holes(img))).toBeGreaterThan(0.1);
  });

  it('is the same for the same seed and differs for another', () => {
    const a = solid(100, 100);
    const b = solid(100, 100);
    const c = solid(100, 100);
    applyGrunge(a, SETTINGS, identity);
    applyGrunge(b, SETTINGS, identity);
    applyGrunge(c, { ...SETTINGS, seed: 8 }, identity);
    expect(a.data).toEqual(b.data);
    expect(a.data).not.toEqual(c.data);
  });

  it('takes more of the art as the amount grows, about the amount asked', () => {
    const taken = [10, 30, 50, 70, 90].map((amount) => {
      const img = solid(300, 300);
      applyGrunge(img, { ...SETTINGS, amount }, identity);
      return share(holes(img));
    });
    for (let i = 1; i < taken.length; i++) expect(taken[i]).toBeGreaterThan(taken[i - 1] as number);
    taken.forEach((t, i) => expect(Math.abs(t - [0.1, 0.3, 0.5, 0.7, 0.9][i]!)).toBeLessThan(0.04));
    const all = solid(50, 50);
    applyGrunge(all, { ...SETTINGS, amount: 100 }, identity);
    expect(share(holes(all))).toBe(1);
  });

  it('grunge cell is 1 mm at two resolutions: the same pattern, scaled', () => {
    // One design printed 50 mm wide from a 500 px and a 1000 px image: 10 and 20 px per mm.
    const small = solid(500, 500);
    const large = solid(1000, 1000);
    applyGrunge(small, { ...SETTINGS, cell: 10 }, identity);
    applyGrunge(large, { ...SETTINGS, cell: 20 }, identity);
    const a = holes(small);
    const b = holes(large);
    let agree = 0;
    for (let y = 0; y < 500; y++) {
      for (let x = 0; x < 500; x++) if (a[y * 500 + x] === b[2 * y * 1000 + 2 * x]) agree++;
    }
    expect(agree / a.length).toBeGreaterThan(0.95);
  });

  it('the preview shows the pattern Done prints, and a crop keeps it in place', () => {
    const root = solid(400, 400);
    const step: EditStep = { id: 'g', tool: 'grunge', ...SETTINGS, cell: 24 };
    const full = holes(replay(root, [step], { scale: 1 }).image);
    const preview = holes(replay(downscale(root, 0.5), [step], { scale: 0.5 }).image);
    let agree = 0;
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < 200; x++) if (preview[y * 200 + x] === full[2 * y * 400 + 2 * x]) agree++;
    }
    expect(agree / preview.length).toBeGreaterThan(0.95);
    const crop: EditStep = { id: 'c', tool: 'crop', rect: { x: 100, y: 60, w: 200, h: 200 } };
    const cropped = holes(replay(root, [crop, step], { scale: 1 }).image);
    for (let y = 0; y < 200; y += 7) {
      for (let x = 0; x < 200; x += 7)
        expect(cropped[y * 200 + x]).toBe(full[(y + 60) * 400 + x + 100]);
    }
  });
});
