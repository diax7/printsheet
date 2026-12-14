import { describe, expect, it } from 'vitest';
import {
  placeStrip,
  sheetWithStrip,
  STRIP_DOTS_MM,
  STRIP_H_MM,
  STRIP_PATCH,
  STRIP_W_MM,
  stripDots,
  stripPixels,
} from '@/export/test-strip';
import { footprint } from '@/model/geometry';
import { DEFAULT_SETTINGS, type Design, type Settings, type Sheet } from '@/model/types';

let next = 0;
function design(over: Partial<Design> = {}): Design {
  next++;
  return {
    id: `d${next}`,
    assetId: 'a1',
    name: `Design ${next}`,
    xMm: 100,
    yMm: 80,
    widthMm: 60,
    heightMm: 40,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: false,
    ...over,
  };
}

function sheet(designs: Design[], over: Partial<Settings> = {}): Sheet {
  return { designs, settings: { ...DEFAULT_SETTINGS, sheetWidthMm: 580, gapMm: 5, ...over } };
}

/** Designs scattered over the top 30 cm, some turned, leaving gaps of every size. */
const scattered = (): Design[] => [
  design({ xMm: 40, yMm: 30, widthMm: 70, heightMm: 50 }),
  design({ xMm: 160, yMm: 40, widthMm: 120, heightMm: 70, angleDeg: 17 }),
  design({ xMm: 330, yMm: 25, widthMm: 150, heightMm: 40 }),
  design({ xMm: 500, yMm: 60, widthMm: 120, heightMm: 110, angleDeg: 45 }),
  design({ xMm: 90, yMm: 150, widthMm: 170, heightMm: 120 }),
  design({ xMm: 360, yMm: 200, widthMm: 300, heightMm: 180, angleDeg: 5 }),
];

/** The strip's size at 300 DPI: whole even pixels, so a hair off 60 × 12 mm. */
const STRIP_MM = {
  w: (stripPixels(300).width * 25.4) / 300,
  h: (stripPixels(300).height * 25.4) / 300,
};

describe('test strip placement', () => {
  it('is sized in even whole pixels at the export DPI, within a pixel of 60 × 12 mm', () => {
    for (const dpi of [150, 300, 600]) {
      const px = stripPixels(dpi);
      expect([px.width % 2, px.height % 2]).toEqual([0, 0]);
      expect(Math.abs(px.width - (STRIP_W_MM * dpi) / 25.4)).toBeLessThanOrEqual(1);
      expect(Math.abs(px.height - (STRIP_H_MM * dpi) / 25.4)).toBeLessThanOrEqual(1);
    }
  });

  it('never overlaps a design or its cutting gap, and stays on the sheet', () => {
    const s = sheet(scattered());
    const strip = placeStrip(s, 300);
    if (!strip) throw new Error('no place');
    const box = footprint(strip.design);
    expect(box.minX).toBeGreaterThanOrEqual(0);
    expect(box.maxX).toBeLessThanOrEqual(580);
    expect(box.minY).toBeGreaterThanOrEqual(0);
    for (const d of s.designs) {
      const other = footprint(d);
      const apart =
        box.minX >= other.maxX + 5 - 1e-6 ||
        box.maxX <= other.minX - 5 + 1e-6 ||
        box.minY >= other.maxY + 5 - 1e-6 ||
        box.maxY <= other.minY - 5 + 1e-6;
      expect(apart).toBe(true);
    }
  });

  it('adding the strip leaves every design where it was', () => {
    const s = sheet(scattered());
    const before = structuredClone(s.designs);
    const strip = placeStrip(s, 300);
    if (!strip) throw new Error('no place');
    const out = sheetWithStrip(s, strip);
    expect(out.designs.slice(0, -1)).toEqual(before);
    expect(s.designs).toEqual(before);
    expect(out.designs.at(-1)).toMatchObject({
      widthMm: STRIP_MM.w,
      heightMm: STRIP_MM.h,
      angleDeg: 0,
      locked: true,
      halftone: { mode: 'soft' },
    });
  });

  it('fits in free space without making the sheet longer', () => {
    const strip = placeStrip(
      sheet([design({ xMm: 100, yMm: 100, widthMm: 200, heightMm: 200 })]),
      300,
    );
    expect(strip?.longerMm).toBe(0);
    expect(strip?.design.yMm).toBe(STRIP_MM.h / 2);
  });

  it('goes past the last design when the sheet is full across, and says how much longer', () => {
    const full = design({ xMm: 290, yMm: 50, widthMm: 580, heightMm: 100 });
    const strip = placeStrip(sheet([full]), 300);
    // Below the design and its gap: 105 to 117 mm, so the film grows from 10 cm to 12 cm.
    expect(strip?.design.yMm).toBe(105 + STRIP_MM.h / 2);
    expect(strip?.longerMm).toBe(20);
  });

  it('a split job says when the strip needs a sheet of its own', () => {
    const full = design({ xMm: 290, yMm: 497, widthMm: 580, heightMm: 994 });
    const strip = placeStrip(sheet([full], { layout: 'split', pageLengthMm: 1000 }), 300);
    expect(strip?.addsSheet).toBe(true);
    expect(strip?.longerMm).toBe(0);
    const roomy = placeStrip(sheet([design()], { layout: 'split', pageLengthMm: 1000 }), 300);
    expect(roomy?.addsSheet).toBe(false);
  });

  it('a split job with a trimmed last sheet says how much longer that sheet gets', () => {
    const row = design({ xMm: 290, yMm: 50, widthMm: 580, heightMm: 100 });
    const strip = placeStrip(sheet([row], { layout: 'split', pageLengthMm: 1000 }), 300);
    expect(strip?.addsSheet).toBe(false);
    expect(strip?.longerMm).toBe(20);
  });

  it('a strip on an empty sheet between two used ones adds a file', () => {
    // Sheet 1 is full; sheet 2 (from 1040 mm) is empty; sheet 3 (from 2080 mm) holds a design.
    const full = design({ xMm: 290, yMm: 497, widthMm: 580, heightMm: 994 });
    const third = design({ xMm: 100, yMm: 2080 + 30, widthMm: 100, heightMm: 60 });
    const strip = placeStrip(sheet([full, third], { layout: 'split', pageLengthMm: 1000 }), 300);
    expect(strip?.design.yMm).toBe(1040 + STRIP_MM.h / 2);
    expect(strip?.addsSheet).toBe(true);
  });

  it('a sheet narrower than the strip has no place for it', () => {
    expect(placeStrip(sheet([], { sheetWidthMm: 50 }), 300)).toBeNull();
  });
});

describe('test strip dots', () => {
  it('every patch has its own dot size, inside the patch, never touching', () => {
    const dots = stripDots();
    for (const [column, d] of STRIP_DOTS_MM.entries()) {
      const own = dots.filter((dot) => dot.d === d);
      expect(own.length).toBeGreaterThan(20);
      const left = STRIP_PATCH.left + column * STRIP_PATCH.step;
      for (const dot of own) {
        expect(dot.x - d / 2).toBeGreaterThanOrEqual(left);
        expect(dot.x + d / 2).toBeLessThanOrEqual(left + STRIP_PATCH.w);
        expect(dot.y - d / 2).toBeGreaterThanOrEqual(STRIP_PATCH.top);
        expect(dot.y + d / 2).toBeLessThanOrEqual(STRIP_PATCH.top + STRIP_PATCH.h);
      }
      const [a, b] = own;
      if (!a || !b) throw new Error('missing dots');
      // Clear space of at least one dot between neighbours, so each dot stands alone.
      expect(Math.hypot(b.x - a.x, b.y - a.y) - d).toBeGreaterThanOrEqual(d);
    }
  });
});
