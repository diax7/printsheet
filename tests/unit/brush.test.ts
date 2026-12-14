import { describe, expect, it } from 'vitest';
import { simplifyStroke } from '@/photo/ops/brush';
import { downscale } from '@/photo/ops/geometry';
import { replay } from '@/photo/recipe';
import type { EditStep, Rgba } from '@/photo/types';

function image(w: number, h: number, paint: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

const alpha = (img: Rgba, x: number, y: number): number =>
  img.data[(y * img.width + x) * 4 + 3] as number;

const at = (img: Rgba, x: number, y: number): number[] =>
  Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

const red = (): Rgba => image(40, 40, () => [200, 20, 20, 255]);

const brush = (mode: 'erase' | 'restore', radius: number, points: number[]): EditStep => ({
  id: crypto.randomUUID(),
  tool: 'brush',
  mode,
  radius,
  points,
});

/** The pixels a result has cleared, as "x,y" keys. */
function cleared(img: Rgba): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) if (alpha(img, x, y) === 0) out.add(`${x},${y}`);
  }
  return out;
}

describe('the brush', () => {
  it('an erase stroke clears a capsule and nothing outside it', () => {
    const out = replay(red(), [brush('erase', 3, [10, 20, 30, 20])], { scale: 1 }).image;
    expect(alpha(out, 20, 20)).toBe(0);
    expect(alpha(out, 10, 22)).toBe(0);
    expect(alpha(out, 20, 24)).toBe(255);
    expect(alpha(out, 5, 20)).toBe(255);
    for (const key of cleared(out)) {
      const [x, y] = key.split(',').map(Number) as [number, number];
      const cx = Math.min(30, Math.max(10, x + 0.5));
      expect(Math.hypot(x + 0.5 - cx, y + 0.5 - 20)).toBeLessThanOrEqual(3);
    }
  });

  it('never leaves a soft pixel', () => {
    const out = replay(red(), [brush('erase', 4.3, [3, 7, 31, 29])], { scale: 1 }).image;
    for (let k = 3; k < out.data.length; k += 4) expect([0, 255]).toContain(out.data[k]);
  });

  it('restore brings back pixels a background step removed, in their adjusted colour', () => {
    const steps: EditStep[] = [
      { id: 'a', tool: 'adjust', brightness: 20, contrast: 0, saturation: 0 },
      {
        id: 'b',
        tool: 'background',
        colour: '#c81414',
        tolerance: 10,
        mode: 'everywhere',
        soft: false,
      },
      brush('restore', 2, [20, 20]),
    ];
    const out = replay(red(), steps, { scale: 1 }).image;
    const adjusted = replay(red(), steps.slice(0, 1), { scale: 1 }).image;
    const i = (20 * 40 + 20) * 4;
    expect(Array.from(out.data.subarray(i, i + 4))).toEqual(
      Array.from(adjusted.data.subarray(i, i + 4)),
    );
    expect(alpha(out, 5, 5)).toBe(0);
  });

  it('restore after recolour and a filter gives the recoloured, filtered pixel', () => {
    const maps: EditStep[] = [
      { id: 'r', tool: 'recolour', mode: 'colour', colour: '#3060c0' },
      { id: 'a', tool: 'adjust', brightness: 10, contrast: 0, saturation: 0 },
      {
        id: 'f',
        tool: 'filter',
        filter: 'posterize',
        strength: 100,
        level: 3,
        dark: '#000000',
        light: '#ffffff',
      },
    ];
    const steps: EditStep[] = [
      ...maps,
      brush('erase', 4, [20, 20]),
      { id: 'i', tool: 'recolour', mode: 'invert', colour: '#000000' },
      brush('restore', 4, [20, 20]),
    ];
    const out = replay(red(), steps, { scale: 1 }).image;
    // Restored pixels come back as the colour maps before the stroke left them, inverted by the
    // one after it; an untouched pixel went through the same maps.
    const expected = at(replay(red(), [...maps, steps[4] as EditStep], { scale: 1 }).image, 5, 5);
    expect(at(out, 20, 20)).toEqual(expected);
    expect(at(out, 5, 5)).toEqual(expected);
  });

  it('a stroke after a crop stays in place when the crop is removed', () => {
    const crop: EditStep = { id: 'c', tool: 'crop', rect: { x: 10, y: 10, w: 20, h: 20 } };
    const stroke = brush('erase', 2, [25, 15]);
    const withCrop = replay(red(), [crop, stroke], { scale: 1 }).image;
    // In the cropped image the root point (25, 15) is (15, 5).
    expect(alpha(withCrop, 15, 5)).toBe(0);
    const without = replay(red(), [stroke], { scale: 1 }).image;
    expect(alpha(without, 25, 15)).toBe(0);
    expect(alpha(without, 15, 5)).toBe(255);
  });

  it('a stroke follows a quarter turn before it', () => {
    const turn: EditStep = { id: 't', tool: 'turn', quarter: 1, flipX: false, flipY: false };
    const out = replay(red(), [turn, brush('erase', 1, [5, 30])], { scale: 1 }).image;
    // A quarter turn clockwise takes root (x, y) to (h - 1 - y, x) on a 40 × 40 image.
    expect(alpha(out, 9, 5)).toBe(0);
  });

  it('on a quarter-size preview it matches the full size within one preview pixel', () => {
    for (const stroke of [brush('erase', 8, [8, 8, 32, 32]), brush('erase', 3, [4, 30, 35, 6])]) {
      const full = replay(red(), [stroke], { scale: 1 }).image;
      const small = replay(downscale(red(), 0.25), [stroke], { scale: 0.25 }).image;
      expect(agreesWithinOne(full, small, 4)).toBe(true);
    }
  });

  it('restore after a turn and an adjust brings back the adjusted colour in place', () => {
    const steps: EditStep[] = [
      { id: 't', tool: 'turn', quarter: 1, flipX: true, flipY: false },
      { id: 'a', tool: 'adjust', brightness: 30, contrast: 10, saturation: -40 },
      { id: 'e', tool: 'brush', mode: 'erase', radius: 6, points: [12, 9] },
      brush('restore', 2, [12, 9]),
    ];
    const gradientRoot = image(40, 30, (x, y) => [x * 6, y * 8, 100, 255]);
    const out = replay(gradientRoot, steps, { scale: 1 }).image;
    const adjusted = replay(gradientRoot, steps.slice(0, 2), { scale: 1 }).image;
    // The turned image is 30 × 40; root (12, 9) lands inside it, restored as Adjust left it.
    let restored = 0;
    for (let y = 0; y < out.height; y++) {
      for (let x = 0; x < out.width; x++) {
        if (alpha(out, x, y) === 0) continue;
        expect(at(out, x, y)).toEqual(at(adjusted, x, y));
        restored++;
      }
    }
    expect(restored).toBeGreaterThan(out.width * out.height - 200);
  });

  it('a stroke after a turn stays in place when the turn is removed', () => {
    const turn: EditStep = { id: 't', tool: 'turn', quarter: 1, flipX: false, flipY: false };
    const stroke = brush('erase', 1, [5, 30]);
    const turned = replay(red(), [turn, stroke], { scale: 1 }).image;
    const plain = replay(red(), [stroke], { scale: 1 }).image;
    expect(cleared(turned).size).toBe(cleared(plain).size);
    expect(alpha(plain, 5, 30)).toBe(0);
  });

  it('a stroke too thin for the preview still shows there', () => {
    const small = replay(downscale(red(), 0.25), [brush('erase', 0.5, [20, 20])], {
      scale: 0.25,
    }).image;
    expect(cleared(small).size).toBeGreaterThan(0);
  });
});

/** Two white squares on red; the left one is tapped. */
const twoSquares = (): Rgba =>
  image(40, 20, (x, y) => {
    const inSquare = y >= 5 && y < 15 && ((x >= 5 && x < 15) || (x >= 25 && x < 35));
    return inSquare ? [250, 250, 250, 255] : [200, 20, 20, 255];
  });
const tap = (x: number, y: number, tolerance = 10): EditStep => ({
  id: crypto.randomUUID(),
  tool: 'area',
  x,
  y,
  colour: '#fafafa',
  tolerance,
  reach: 4,
});

/**
 * Whether the small result matches the full one within one small pixel: each cleared small
 * pixel has a cleared full pixel within one small pixel of it, and each inked one an inked one.
 */
function agreesWithinOne(full: Rgba, small: Rgba, factor: number): boolean {
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const want = alpha(small, x, y) === 0;
      let found = false;
      for (
        let fy = Math.max(0, (y - 1) * factor);
        fy < Math.min(full.height, (y + 2) * factor);
        fy++
      ) {
        for (
          let fx = Math.max(0, (x - 1) * factor);
          fx < Math.min(full.width, (x + 2) * factor);
          fx++
        ) {
          if ((alpha(full, fx, fy) === 0) === want) found = true;
        }
      }
      if (!found) return false;
    }
  }
  return true;
}

describe('restore after every turn and flip', () => {
  it('erase all, then restore all, gives back the plain replay byte for byte', () => {
    const root = image(23, 17, (x, y) => [x * 11, y * 15, (x * y) % 256, 255]);
    const everywhere = [-5, -5, 30, -5, 30, 25, -5, 25, -5, -5];
    for (const scale of [1, 0.5]) {
      const base = scale === 1 ? root : downscale(root, scale);
      for (let quarter = 0; quarter < 4; quarter++) {
        for (const [flipX, flipY] of [
          [false, false],
          [true, false],
          [false, true],
          [true, true],
        ] as const) {
          const pre: EditStep[] = [
            { id: 'c', tool: 'crop', rect: { x: 2, y: 1, w: 19, h: 14 } },
            { id: 't', tool: 'turn', quarter: quarter as 0 | 1 | 2 | 3, flipX, flipY },
            { id: 'a', tool: 'adjust', brightness: 15, contrast: -20, saturation: 40 },
          ];
          const plain = replay(base, pre, { scale }).image;
          const round = replay(
            base,
            [...pre, brush('erase', 6, everywhere), brush('restore', 6, everywhere)],
            { scale },
          ).image;
          expect(Array.from(round.data)).toEqual(Array.from(plain.data));
        }
      }
    }
  });
});

describe('many strokes on a large photo', () => {
  it('cost follows the strokes, not the photo: 200 dabs on 24 MP replay quickly', () => {
    const big: Rgba = { width: 6000, height: 4000, data: new Uint8ClampedArray(6000 * 4000 * 4) };
    big.data.fill(255);
    const dabs = Array.from({ length: 200 }, (_, i) =>
      brush('erase', 5, [100 + (i % 20) * 250, 100 + Math.floor(i / 20) * 350]),
    );
    const started = performance.now();
    const out = replay(big, dabs, { scale: 1 }).image;
    expect(performance.now() - started).toBeLessThan(1500);
    expect(alpha(out, 100, 100)).toBe(0);
    expect(alpha(out, 3000, 3900)).toBe(255);
  });
});

describe('tap area', () => {
  it('erases only the connected region', () => {
    const out = replay(twoSquares(), [tap(10, 10)], { scale: 1 }).image;
    expect(alpha(out, 10, 10)).toBe(0);
    expect(alpha(out, 5, 5)).toBe(0);
    expect(alpha(out, 30, 10)).toBe(255);
    expect(alpha(out, 2, 2)).toBe(255);
    expect(cleared(out).size).toBe(100);
  });

  it('on a quarter-size preview it fills the same region within one preview pixel', () => {
    const full = replay(twoSquares(), [tap(7, 13)], { scale: 1 }).image;
    const small = replay(downscale(twoSquares(), 0.25), [tap(7, 13)], { scale: 0.25 }).image;
    expect(cleared(small).size).toBeGreaterThan(0);
    expect(agreesWithinOne(full, small, 4)).toBe(true);
  });

  it('a tap on the edge of a preview pixel finds the region anywhere under it', () => {
    // A white square from 7 to 14 on red. Root (4, 4) is red, but its preview pixel (1, 1)
    // covers root 4 to 7, which reaches the square's corner 3 px away.
    const square = image(20, 20, (x, y) =>
      x >= 7 && x < 15 && y >= 7 && y < 15 ? [250, 250, 250, 255] : [200, 20, 20, 255],
    );
    const full = replay(square, [tap(4, 4)], { scale: 1 }).image;
    expect(cleared(full).size).toBe(64);
  });

  it('a tap on a clear pixel or off the photo changes nothing', () => {
    const once = replay(twoSquares(), [tap(10, 10), tap(10, 10)], { scale: 1 }).image;
    expect(cleared(once).size).toBe(100);
    const off = replay(twoSquares(), [tap(40, 20)], { scale: 1 }).image;
    expect(cleared(off).size).toBe(0);
  });
});

describe('simplifyStroke', () => {
  it('drops points on a straight line and keeps the corners', () => {
    const line = Array.from({ length: 11 }, (_, i) => ({ x: i, y: 0 }));
    expect(simplifyStroke(line, 0.5)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    const corner = [...line, ...Array.from({ length: 10 }, (_, i) => ({ x: 10, y: i + 1 }))];
    expect(simplifyStroke(corner, 0.5)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
  });

  it('keeps a wobble larger than the tolerance', () => {
    const wobble = [
      { x: 0, y: 0 },
      { x: 5, y: 2 },
      { x: 10, y: 0 },
    ];
    expect(simplifyStroke(wobble, 0.5)).toEqual(wobble);
    expect(simplifyStroke(wobble.slice(0, 1), 0.5)).toEqual(wobble.slice(0, 1));
  });
});
