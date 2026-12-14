import { describe, expect, it } from 'vitest';
import {
  COMPUTER_SCREEN_AREA,
  exportLattice,
  halftoneBlocker,
  halftoneDpi,
  screenBox,
  screenKey,
} from '@/export/halftone-pass';
import { footprint } from '@/model/geometry';
import type { Design } from '@/model/types';
import { lookSettings } from '@/photo/halftone';

const dots = lookSettings('clean-fades', '#000000', 0.45);

function design(over: Partial<Design> = {}): Design {
  return {
    id: 'd1',
    assetId: 'a1',
    name: 'Tiger',
    xMm: 100,
    yMm: 80,
    widthMm: 60,
    heightMm: 40,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: false,
    halftone: dots,
    ...over,
  };
}

/** The lattice angle in degrees for a design at 10 degrees with these flips. */
function latticeDeg(over: Partial<Design>): number {
  const d = design({ angleDeg: 10, ...over });
  return (exportLattice(d, screenBox(d, 300)).angleRad * 180) / Math.PI;
}

describe('halftone export pass', () => {
  it('the screened box covers the turned design in whole sheet pixels', () => {
    for (const angleDeg of [0, 17, 90, -33]) {
      const d = design({ angleDeg });
      const box = screenBox(d, 300);
      const f = footprint(d);
      const px = 300 / 25.4;
      expect(Number.isInteger(box.left) && Number.isInteger(box.top)).toBe(true);
      expect(box.left).toBeLessThanOrEqual(f.minX * px);
      expect(box.top).toBeLessThanOrEqual(f.minY * px);
      expect(box.left + box.width).toBeGreaterThanOrEqual(f.maxX * px);
      expect(box.top + box.height).toBeGreaterThanOrEqual(f.maxY * px);
      expect(box.width).toBeLessThan((f.maxX - f.minX) * px + 5);
    }
  });

  it('anchors the lattice at the design centre, snapped to a whole pixel, turned with it', () => {
    const d = design({ angleDeg: 17, xMm: 100.03, yMm: 80.07 });
    const box = screenBox(d, 300);
    const l = exportLattice(d, box);
    expect(Math.abs(box.left + l.cx - (100.03 * 300) / 25.4)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.top + l.cy - (80.07 * 300) / 25.4)).toBeLessThanOrEqual(0.5);
    expect(Number.isInteger(l.cx) && Number.isInteger(l.cy)).toBe(true);
    expect(l.angleRad).toBeCloseTo(((17 + 22.5) * Math.PI) / 180, 9);
  });

  it('copies anywhere on the sheet share one render; a change of size, turn or look does not', () => {
    const a = design({ angleDeg: 17 });
    const b = design({ angleDeg: 17, id: 'd2', xMm: 333.3, yMm: 1234.5 });
    expect(screenKey(b)).toBe(screenKey(a));
    const boxA = screenBox(a, 300);
    const boxB = screenBox(b, 300);
    expect([boxB.width, boxB.height]).toEqual([boxA.width, boxA.height]);
    for (const other of [
      design({ angleDeg: 18 }),
      design({ angleDeg: 17, widthMm: 61 }),
      design({ angleDeg: 17, flipY: true }),
      design({ angleDeg: 17, halftone: { ...dots, lpi: 30 } }),
    ]) {
      expect(screenKey(other)).not.toBe(screenKey(a));
    }
  });

  it('a whole-pixel half-extent gives every copy the same box, wherever it sits', () => {
    // 50.8 mm is 600 px at 300 DPI: worked out from the placed outline, float noise moved the
    // edge a pixel at some places.
    for (const angleDeg of [0, 30, 90]) {
      const sizes = new Set<string>();
      for (let i = 0; i < 2000; i++) {
        const d = design({
          widthMm: 50.8,
          heightMm: 50.8,
          angleDeg,
          xMm: i * 0.137,
          yMm: i * 0.291,
        });
        const box = screenBox(d, 300);
        sizes.add(`${box.width}x${box.height}`);
      }
      expect([...sizes]).toHaveLength(1);
    }
  });

  it('a single flip turns the screen the other way; two flips do not', () => {
    expect(latticeDeg({ flipX: true })).toBeCloseTo(10 - 22.5, 9);
    expect(latticeDeg({ flipY: true })).toBeCloseTo(10 - 22.5, 9);
    expect(latticeDeg({ flipX: true, flipY: true })).toBeCloseTo(10 + 22.5, 9);
  });

  it('screens a PNG at its DPI and a PDF at its limit, or 600 for original', () => {
    expect(halftoneDpi({ format: 'png', pngDpi: 150, pdfMaxDpi: 300 })).toBe(150);
    expect(halftoneDpi({ format: 'pdf', pngDpi: 150, pdfMaxDpi: 300 })).toBe(300);
    expect(halftoneDpi({ format: 'pdf', pngDpi: 150, pdfMaxDpi: 'original' })).toBe(600);
  });

  it('a design too large to screen is refused with the largest size that fits', () => {
    const big = design({ widthMm: 400, heightMm: 500, xMm: 250, yMm: 300 });
    const message = halftoneBlocker([big], 600, COMPUTER_SCREEN_AREA);
    expect(message).toBe(
      '"Tiger" is too large to print as dots at 600 DPI. Largest at 600 DPI: 30.1 × 37.6 cm.',
    );
    // The size it names really fits.
    const fits = design({ widthMm: 301, heightMm: 376, xMm: 250, yMm: 300 });
    expect(halftoneBlocker([fits], 600, COMPUTER_SCREEN_AREA)).toBeNull();
  });

  it('only halftoned designs count toward the limit', () => {
    const big = design({ widthMm: 400, heightMm: 500, xMm: 250, yMm: 300 });
    const { halftone: _, ...plain } = big;
    expect(halftoneBlocker([plain], 600, COMPUTER_SCREEN_AREA)).toBeNull();
    expect(halftoneBlocker([big], 300, COMPUTER_SCREEN_AREA)).toBeNull();
  });
});
