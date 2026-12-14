import { describe, expect, it } from 'vitest';
import { EmptyCropError, mapFromRoot, mapToRoot, resultFrame } from '@/photo/frame';
import { replay } from '@/photo/recipe';
import { downscale } from '@/photo/ops/geometry';
import type { EditStep, Rgba } from '@/photo/types';

/** A small deterministic random source, so failures repeat. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every pixel's red channel holds its index, so moved pixels can be traced. */
function indexed(width: number, height: number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([i, 0, 0, 255], i * 4);
  return { width, height, data };
}

const reds = (img: Rgba): number[] => Array.from(img.data.filter((_, i) => i % 4 === 0));

function noise(width: number, height: number, random: () => number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(random() * 256);
  return { width, height, data };
}

function gradient(width: number, height: number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set([60 + x * 2, 40 + y * 2, 120 + x - y, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

const turn = (quarter: 0 | 1 | 2 | 3, flipX = false, flipY = false): EditStep => ({
  id: `t${quarter}${flipX}${flipY}`,
  tool: 'turn',
  quarter,
  flipX,
  flipY,
});

describe('replaying a recipe', () => {
  it('crop then turn gives the expected pixels and centre', () => {
    // 4 × 3, indices:  0  1  2  3 /  4  5  6  7 /  8  9 10 11
    const crop: EditStep = { id: 'c', tool: 'crop', rect: { x: 1, y: 0, w: 2, h: 3 } };
    const out = replay(indexed(4, 3), [crop, turn(1)], { scale: 1 });
    expect([out.image.width, out.image.height]).toEqual([3, 2]);
    // Cropped 2 × 3 is 1 2 / 5 6 / 9 10; a quarter turn clockwise gives 9 5 1 / 10 6 2.
    expect(reds(out.image)).toEqual([9, 5, 1, 10, 6, 2]);
    expect(out.centre).toEqual({ x: 2, y: 1.5 });
    expect(out.scale).toBe(1);
  });

  it('a crop after a turn is still in root pixels', () => {
    const crop: EditStep = { id: 'c', tool: 'crop', rect: { x: 0, y: 0, w: 2, h: 3 } };
    const out = replay(indexed(4, 3), [turn(1), crop], { scale: 1 });
    // Turned, the root's left two columns are the bottom two rows: 8 4 0 / 9 5 1.
    expect(reds(out.image)).toEqual([8, 4, 0, 9, 5, 1]);
    expect(out.centre).toEqual({ x: 1, y: 1.5 });
  });

  it('flips and half turns move pixels as expected', () => {
    expect(reds(replay(indexed(3, 2), [turn(0, true)], { scale: 1 }).image)).toEqual([
      2, 1, 0, 5, 4, 3,
    ]);
    expect(reds(replay(indexed(3, 2), [turn(0, false, true)], { scale: 1 }).image)).toEqual([
      3, 4, 5, 0, 1, 2,
    ]);
    expect(reds(replay(indexed(3, 2), [turn(2)], { scale: 1 }).image)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(reds(replay(indexed(3, 2), [turn(3)], { scale: 1 }).image)).toEqual([2, 5, 1, 4, 0, 3]);
  });

  it('a crop that keeps nothing of the image is refused', () => {
    const first: EditStep = { id: 'a', tool: 'crop', rect: { x: 0, y: 0, w: 2, h: 3 } };
    const second: EditStep = { id: 'b', tool: 'crop', rect: { x: 3, y: 0, w: 1, h: 3 } };
    expect(() => replay(indexed(4, 3), [first, second], { scale: 1 })).toThrow(EmptyCropError);
  });

  it('resultFrame agrees with replay for 50 seeded geometry recipes', () => {
    const random = seeded(7);
    const int = (n: number): number => Math.floor(random() * n);
    for (let run = 0; run < 50; run++) {
      const root = indexed(2 + int(30), 2 + int(30));
      const steps: EditStep[] = [];
      for (let i = 0; i < 1 + int(5); i++) {
        if (random() < 0.5) {
          steps.push(turn(int(4) as 0 | 1 | 2 | 3, random() < 0.5, random() < 0.5));
        } else {
          const frame = resultFrame(steps, { w: root.width, h: root.height });
          const x = frame.region.x + int(frame.region.w);
          const y = frame.region.y + int(frame.region.h);
          const w = 1 + int(frame.region.x + frame.region.w - x);
          const h = 1 + int(frame.region.y + frame.region.h - y);
          steps.push({ id: `c${i}`, tool: 'crop', rect: { x, y, w, h } });
        }
        steps[steps.length - 1] = { ...steps[steps.length - 1], id: `s${i}` } as EditStep;
      }
      const out = replay(root, steps, { scale: 1 });
      const frame = resultFrame(steps, { w: root.width, h: root.height });
      expect(frame.size).toEqual({ w: out.image.width, h: out.image.height });
      expect(frame.centre).toEqual(out.centre);
    }
  });

  it('an empty recipe returns the root untouched', () => {
    const root = indexed(5, 4);
    const out = replay(root, [], { scale: 1 });
    expect(out.image.data).toEqual(root.data);
    expect(out.image.data).not.toBe(root.data);
    expect(out.centre).toEqual({ x: 2.5, y: 2 });
  });

  it('adjust at 0,0,0 is the identity', () => {
    const root = noise(32, 32, seeded(3));
    const step: EditStep = { id: 'a', tool: 'adjust', brightness: 0, contrast: 0, saturation: 0 };
    expect(replay(root, [step], { scale: 1 }).image.data).toEqual(root.data);
  });

  it('saturation -100 gives gray with alpha unchanged', () => {
    const root = noise(16, 16, seeded(4));
    const step: EditStep = {
      id: 'a',
      tool: 'adjust',
      brightness: 0,
      contrast: 0,
      saturation: -100,
    };
    const out = replay(root, [step], { scale: 1 }).image.data;
    for (let i = 0; i < out.length; i += 4) {
      expect(Math.abs((out[i] ?? 0) - (out[i + 1] ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs((out[i + 1] ?? 0) - (out[i + 2] ?? 0))).toBeLessThanOrEqual(1);
      expect(out[i + 3]).toBe(root.data[i + 3]);
    }
  });

  it('adjust never changes alpha', () => {
    const root = noise(64, 64, seeded(5));
    const steps: EditStep[] = [
      { id: 'a', tool: 'adjust', brightness: 80, contrast: -60, saturation: 100 },
      { id: 'b', tool: 'adjust', brightness: -100, contrast: 100, saturation: -40 },
    ];
    const out = replay(root, steps, { scale: 1 }).image.data;
    for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(root.data[i]);
  });

  it('two adjust steps in a row give the same pixels as replaying them one by one', () => {
    const root = noise(32, 32, seeded(6));
    const a: EditStep = { id: 'a', tool: 'adjust', brightness: 30, contrast: 20, saturation: 0 };
    const b: EditStep = { id: 'b', tool: 'adjust', brightness: -10, contrast: 40, saturation: 50 };
    const once = replay(replay(root, [a], { scale: 1 }).image, [b], { scale: 1 });
    expect(replay(root, [a, b], { scale: 1 }).image.data).toEqual(once.image.data);
    // After a step that changes saturation, the next step starts from its pixels.
    const c: EditStep = { id: 'c', tool: 'adjust', brightness: 20, contrast: -30, saturation: 0 };
    const twice = replay(once.image, [c], { scale: 1 });
    expect(replay(root, [a, b, c], { scale: 1 }).image.data).toEqual(twice.image.data);
  });

  it('mapFromRoot(mapToRoot(p)) == p for crop, turn and flip, at 20 seeded points', () => {
    const steps: EditStep[] = [
      { id: 'c', tool: 'crop', rect: { x: 10, y: 5, w: 60, h: 40 } },
      turn(1, true, false),
      { id: 'd', tool: 'crop', rect: { x: 20, y: 10, w: 30, h: 30 } },
      turn(2, false, true),
    ];
    const random = seeded(9);
    for (let upTo = 0; upTo <= steps.length; upTo++) {
      for (let i = 0; i < 20; i++) {
        const p = { x: random() * 30, y: random() * 30 };
        const back = mapFromRoot(steps, upTo, mapToRoot(steps, upTo, p, { w: 100, h: 80 }), {
          w: 100,
          h: 80,
        });
        expect(back.x).toBeCloseTo(p.x, 9);
        expect(back.y).toBeCloseTo(p.y, 9);
      }
    }
    // A quarter turn then a mirror is a transpose: the top-left corner stays the crop's.
    expect(mapToRoot(steps, 2, { x: 0, y: 0 }, { w: 100, h: 80 })).toEqual({ x: 10, y: 5 });
    // A plain quarter turn clockwise brings the root's bottom-left corner to the top-left.
    expect(mapToRoot([turn(1)], 1, { x: 0, y: 0 }, { w: 100, h: 80 })).toEqual({ x: 0, y: 80 });
  });

  it('preview replay at 0.25 matches full replay downscaled within 2 levels per channel', () => {
    const root = gradient(64, 48);
    const steps: EditStep[] = [
      { id: 'c', tool: 'crop', rect: { x: 8, y: 4, w: 40, h: 40 } },
      turn(1, true, false),
      { id: 'a', tool: 'adjust', brightness: 10, contrast: 10, saturation: 30 },
    ];
    const full = downscale(replay(root, steps, { scale: 1 }).image, 0.25);
    const preview = replay(downscale(root, 0.25), steps, { scale: 0.25 });
    expect(preview.scale).toBe(0.25);
    expect([preview.image.width, preview.image.height]).toEqual([full.width, full.height]);
    for (let i = 0; i < full.data.length; i++) {
      expect(Math.abs((preview.image.data[i] ?? 0) - (full.data[i] ?? 0))).toBeLessThanOrEqual(2);
    }
  });
});
