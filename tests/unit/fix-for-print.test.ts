import { describe, expect, it } from 'vitest';
import { planFixes, type FixFacts } from '@/photo/fix-for-print';
import { replay } from '@/photo/recipe';
import type { Rgba } from '@/photo/types';

const FACTS: FixFacts = { pxPerMm: 10, halftone: false };

function image(w: number, h: number, paint: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

/** How much of pixel (x, y) a disc of radius r at the centre covers, sampled 4×4. */
function coverage(x: number, y: number, c: number, r: number): number {
  let inside = 0;
  for (let i = 0; i < 16; i++) {
    const dx = x + ((i % 4) + 0.5) / 4 - c;
    const dy = y + (Math.floor(i / 4) + 0.5) / 4 - c;
    if (dx * dx + dy * dy <= r * r) inside++;
  }
  return inside / 16;
}

/** A red disc anti-aliased onto white, with the light ring a JPEG leaves around art. */
const onWhite = (): Rgba =>
  image(240, 240, (x, y) => {
    const t = coverage(x, y, 120, 90);
    const d = Math.hypot(x + 0.5 - 120, y + 0.5 - 120);
    if (t === 0 && d < 92) return [250, 190, 190, 255];
    return [255, Math.round(255 * (1 - t)), Math.round(255 * (1 - t)), 255];
  });

/** A solid red square on a clear background. */
const cleanPng = (): Rgba =>
  image(60, 60, (x, y) =>
    x >= 10 && x < 50 && y >= 10 && y < 50 ? [220, 0, 0, 255] : [0, 0, 0, 0],
  );

const ids = (img: Rgba, facts = FACTS): string[] => planFixes(img, facts).map((f) => f.id);

describe('Fix for print', () => {
  it('white-border JPEG gets background and fringe fixes', () => {
    const fixes = planFixes(onWhite(), FACTS);
    expect(fixes.map((f) => f.id)).not.toContain('halftone');
    expect(fixes.map((f) => f.id)).toEqual(['background', 'fringe']);
    expect(fixes[0]?.label).toBe('Remove the white background');
    expect(fixes[0]?.steps[0]).toMatchObject({ tool: 'background', colour: '#ffffff' });
  });

  it('names a background that is not white or black by its colour', () => {
    const img = image(60, 60, (x, y) =>
      x >= 20 && x < 40 && y >= 20 && y < 40 ? [0, 0, 200, 255] : [0, 160, 0, 255],
    );
    expect(planFixes(img, FACTS)[0]?.label).toBe('Remove the #00a000 background');
  });

  it('an image with a few clear pixels gets no background fix', () => {
    const img = onWhite();
    img.data[(120 * 240 + 120) * 4 + 3] = 0;
    expect(ids(img)).not.toContain('background');
  });

  it('a clean PNG gets nothing to fix', () => {
    expect(ids(cleanPng())).toEqual([]);
  });

  it('fringe is listed only when it changes pixels', () => {
    const img = image(60, 60, (x, y) =>
      x >= 10 && x < 50 && y >= 10 && y < 50 ? [220, 0, 0, 255] : [255, 255, 255, 255],
    );
    expect(ids(img)).toEqual(['background']);
  });

  it('a glow gets Clean fades', () => {
    const img = image(60, 60, (x, y) => {
      if (x >= 25 && x < 35 && y >= 25 && y < 35) return [255, 200, 0, 255];
      const d = Math.hypot(x - 30, y - 30);
      return d < 25 ? [255, 200, 0, Math.round(200 * (1 - d / 25)) + 20] : [0, 0, 0, 0];
    });
    expect(ids(img)).toEqual(['halftone']);
  });

  it('no glow fix when the design has a halftone already', () => {
    const img = image(60, 60, (x, y) =>
      Math.hypot(x - 30, y - 30) < 25 ? [255, 0, 0, 120] : [0, 0, 0, 0],
    );
    expect(ids(img, { ...FACTS, halftone: true })).toEqual([]);
  });

  it('white-border JPEG of thin text gets no halftone fix', () => {
    // Dark blue strokes 4, 6 and 10 px wide with a 1 px anti-aliased edge, on white.
    const bars = [
      [20, 24],
      [60, 66],
      [100, 110],
    ];
    const cover = (x: number): number => {
      for (const [a, b] of bars as [number, number][]) {
        if (x >= a && x < b) return 1;
        if (x === a - 1 || x === b) return 0.5;
      }
      return 0;
    };
    const img = image(140, 80, (x, y) => {
      const t = y >= 10 && y < 70 ? cover(x) : 0;
      const mix = (art: number): number => Math.round(art * t + 255 * (1 - t));
      return [mix(20), mix(50), mix(180), 255];
    });
    expect(ids(img)).toContain('background');
    expect(ids(img)).not.toContain('halftone');
  });

  it('no halftone fix when the specks fix brings the soft share under the threshold', () => {
    const img = image(200, 200, (x, y) =>
      x >= 80 && x < 120 && y >= 80 && y < 120 ? [220, 0, 0, 255] : [0, 0, 0, 0],
    );
    // 1600 solid pixels; 20 faint 9×9 specks are wide soft areas, 16% of the ink.
    let placed = 0;
    for (let y = 2; y < 190 && placed < 20; y += 12) {
      for (let x = 2; x < 190 && placed < 20; x += 12) {
        if (x > 66 && x < 124 && y > 66 && y < 124) continue;
        for (let d = 0; d < 81; d++) {
          img.data.set([220, 0, 0, 30], ((y + Math.floor(d / 9)) * 200 + x + (d % 9)) * 4);
        }
        placed++;
      }
    }
    const withoutSpecks = planFixes(
      { ...img, data: img.data.slice() },
      { ...FACTS, pxPerMm: 1 },
    ).map((f) => f.id);
    expect(withoutSpecks).toEqual(['halftone']);
    const fixes = planFixes(img, FACTS);
    expect(fixes.map((f) => f.id)).toEqual(['specks']);
    expect(fixes[0]?.label).toBe('Remove 20 faint specks');
    expect(fixes[0]?.steps[0]).toMatchObject({ tool: 'specks', maxAlpha: 40, maxArea: 200 });
  });

  it('pre-screened art (a grid of 3 px dots) gets no specks fix', () => {
    const img = image(60, 60, (x, y) => (x % 5 < 3 && y % 5 < 3 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
    expect(ids(img)).toEqual([]);
  });

  it('the proposed steps replayed give what the plan saw', () => {
    const root = onWhite();
    const planned = { ...root, data: root.data.slice() };
    const steps = planFixes(planned, FACTS).flatMap((f) => f.steps);
    expect(replay(root, steps, { scale: 1 }).image.data).toEqual(planned.data);
  });
});
