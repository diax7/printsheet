import { describe, expect, it } from 'vitest';
import { footprint, unionFootprint } from '@/model/geometry';
import { pageOf } from '@/model/pages';
import { placePastedDesigns } from '@/model/place';
import { validateSheetLenient } from '@/model/validate';
import { DEFAULT_SETTINGS, type Design, type Sheet } from '@/model/types';

const design = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<Design> = {},
): Design => ({
  id,
  assetId: 'a',
  name: id,
  xMm: x,
  yMm: y,
  widthMm: w,
  heightMm: h,
  angleDeg: 0,
  flipX: false,
  flipY: false,
  locked: false,
  ...extra,
});

const sheetOf = (designs: Design[], settings: Partial<Sheet['settings']> = {}): Sheet => ({
  designs,
  settings: { ...DEFAULT_SETTINGS, sheetWidthMm: 580, gapMm: 5, ...settings },
});

let counter = 0;
const newId = (): string => `p-${++counter}`;

/** No two designs' footprints come closer than the gap. */
function keepsGap(sheet: Sheet): boolean {
  const boxes = sheet.designs.map(footprint);
  const gap = sheet.settings.gapMm - 1e-6;
  return boxes.every((a, i) =>
    boxes.every(
      (b, j) =>
        i >= j ||
        a.maxX + gap <= b.minX ||
        b.maxX + gap <= a.minX ||
        a.maxY + gap <= b.minY ||
        b.maxY + gap <= a.minY,
    ),
  );
}

describe('placing pasted designs', () => {
  it('keeps the group layout, moves it into free space, and gives new unlocked ids', () => {
    const pasted = [
      design('x', 300, 300, 40, 40, { locked: true, angleDeg: 90 }),
      design('y', 350, 300, 40, 40),
    ];
    const sheet = sheetOf([design('old', 50, 50, 100, 100)]);
    const { sheet: next, ids } = placePastedDesigns(sheet, pasted, newId, true);
    expect(next.designs.slice(0, 1)).toEqual(sheet.designs);
    const added = next.designs.slice(1);
    expect(added.map((d) => d.id)).toEqual(ids);
    expect(ids.every((id) => id.startsWith('p-'))).toBe(true);
    expect(added.every((d) => !d.locked)).toBe(true);
    expect(added[0]?.angleDeg).toBe(90);
    // Same spacing between the two as when copied.
    expect((added[1]?.xMm ?? 0) - (added[0]?.xMm ?? 0)).toBeCloseTo(50);
    expect(added[1]?.yMm).toBeCloseTo(added[0]?.yMm ?? 0);
    // Beside the old design, on the top row, with the gap.
    expect(footprint(added[0] as Design).minX).toBeCloseTo(105);
    expect(footprint(added[0] as Design).minY).toBeCloseTo(0);
    expect(keepsGap(next)).toBe(true);
  });

  it('pasting the same designs twice never overlaps', () => {
    const pasted = [design('x', 20, 20, 40, 40), design('y', 70, 20, 40, 40)];
    const once = placePastedDesigns(sheetOf([]), pasted, newId, true).sheet;
    const twice = placePastedDesigns(once, pasted, newId, true).sheet;
    expect(twice.designs).toHaveLength(4);
    expect(keepsGap(twice)).toBe(true);
  });

  it('a full first row sends the group below', () => {
    const sheet = sheetOf([design('row', 290, 50, 580, 100)]);
    const { sheet: next } = placePastedDesigns(sheet, [design('x', 10, 10, 50, 50)], newId, true);
    expect(footprint(next.designs[1] as Design).minY).toBeCloseTo(105);
  });

  it('a design wider than the sheet is turned to keep its print size', () => {
    const wide = design('wide', 400, 100, 700, 300, { angleDeg: 0 });
    const { sheet: next, shrunk } = placePastedDesigns(sheetOf([]), [wide], newId, true);
    const d = next.designs[0] as Design;
    expect([d.widthMm, d.heightMm, d.angleDeg]).toEqual([700, 300, 90]);
    expect(footprint(d).minX).toBeCloseTo(0);
    expect(footprint(d).maxX).toBeCloseTo(300);
    expect(shrunk).toEqual([]);
  });

  it('shrinks, keeping proportions, when turning is off or does not fit, and names it', () => {
    const wide = design('Club', 400, 100, 700, 300);
    const off = placePastedDesigns(sheetOf([]), [wide], newId, false);
    expect(off.sheet.designs[0]?.widthMm).toBeCloseTo(580);
    expect(off.sheet.designs[0]?.heightMm).toBeCloseTo((300 * 580) / 700);
    expect(off.shrunk).toEqual(['Club']);
    const square = placePastedDesigns(
      sheetOf([]),
      [design('Big', 400, 400, 700, 700)],
      newId,
      true,
    );
    expect(square.sheet.designs[0]?.widthMm).toBeCloseTo(580);
    expect(square.sheet.designs[0]?.angleDeg).toBe(0);
    expect(square.shrunk).toEqual(['Big']);
  });

  it('a group wider than the sheet is placed design by design at its size', () => {
    const pasted = [design('a', 200, 50, 400, 100), design('b', 650, 50, 400, 100)];
    const { sheet: next } = placePastedDesigns(sheetOf([]), pasted, newId, true);
    expect(next.designs.map((d) => d.widthMm)).toEqual([400, 400]);
    expect(next.designs.every((d) => footprint(d).maxX <= 580 + 1e-6)).toBe(true);
    expect(keepsGap(next)).toBe(true);
  });

  it('never places a pasted design across the cut of a split job', () => {
    const settings = { layout: 'split' as const, pageLengthMm: 300 };
    const sheet = sheetOf([design('top', 290, 120, 580, 240)], settings);
    const pasted = [design('a', 50, 50, 100, 100), design('b', 50, 160, 100, 100)];
    const { sheet: next } = placePastedDesigns(sheet, pasted, newId, true);
    for (const d of next.designs) expect(pageOf(d, next.settings)).not.toBeNull();
    // Taller than what is left of sheet 1: the block starts on sheet 2, still as one group.
    const box = unionFootprint(next.designs.slice(1));
    expect(box?.maxY ?? 0).toBeGreaterThan(300);
  });

  it('a group taller than one sheet of a split job is placed design by design', () => {
    const settings = { layout: 'split' as const, pageLengthMm: 200 };
    const pasted = [design('a', 50, 75, 100, 150), design('b', 50, 240, 100, 150)];
    const { sheet: next } = placePastedDesigns(sheetOf([], settings), pasted, newId, true);
    expect(next.designs).toHaveLength(2);
    for (const d of next.designs) expect(pageOf(d, next.settings)).not.toBeNull();
  });

  it('the result validates with nothing dropped', () => {
    const pasted = [design('x', 20, 20, 40, 40), design('y', 70, 20, 40, 40)];
    const { sheet: next } = placePastedDesigns(
      sheetOf([design('old', 50, 50, 100, 100)]),
      pasted,
      newId,
      true,
    );
    expect(validateSheetLenient(next, new Set(['a'])).dropped).toBe(0);
  });

  it('nothing pasted changes nothing', () => {
    const sheet = sheetOf([]);
    expect(placePastedDesigns(sheet, [], newId, true)).toEqual({ sheet, ids: [], shrunk: [] });
  });
});
