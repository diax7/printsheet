/**
 * Auto-arrange and add-copies, by bottom-left fill: each design goes to the highest, then
 * leftmost, free spot where its footprint keeps the cutting gap from everything already there.
 * Footprint boxes are compared, which is conservative for rotated designs (never closer than the
 * gap). Designs not being arranged (locked or unselected) are fixed obstacles.
 */
import { contentLengthMm, footprint, type Box } from '@/model/geometry';
import { normalizeAngle } from '@/model/ops';
import type { Design, Sheet } from '@/model/types';

export interface ArrangeOptions {
  allowRotate: boolean;
}

interface Size {
  w: number;
  h: number;
}

const EPS = 1e-6;

function boxesKeepGap(a: Box, b: Box, gap: number): boolean {
  return (
    a.maxX + gap <= b.minX + EPS ||
    b.maxX + gap <= a.minX + EPS ||
    a.maxY + gap <= b.minY + EPS ||
    b.maxY + gap <= a.minY + EPS
  );
}

/** Highest-then-leftmost top-left corner where a box of `size` fits, or null if none. */
function findSpot(size: Size, obstacles: readonly Box[], widthMm: number, gap: number): Box | null {
  if (size.w > widthMm + EPS) return null;
  const xs = [0, ...obstacles.map((o) => o.maxX + gap)].filter((x) => x + size.w <= widthMm + EPS);
  const ys = [0, ...obstacles.map((o) => o.maxY + gap)];
  const uniqueXs = [...new Set(xs)].toSorted((a, b) => a - b);
  const uniqueYs = [...new Set(ys)].toSorted((a, b) => a - b);
  for (const y of uniqueYs) {
    for (const x of uniqueXs) {
      const candidate = { minX: x, minY: y, maxX: x + size.w, maxY: y + size.h };
      if (obstacles.every((o) => boxesKeepGap(candidate, o, gap))) return candidate;
    }
  }
  return null;
}

/** Move a design so its footprint's top-left lands on the spot. */
function moveTo(d: Design, spot: Box): Design {
  const fp = footprint(d);
  return { ...d, xMm: d.xMm + (spot.minX - fp.minX), yMm: d.yMm + (spot.minY - fp.minY) };
}

function sizeOf(d: Design): Size {
  const fp = footprint(d);
  return { w: fp.maxX - fp.minX, h: fp.maxY - fp.minY };
}

/** Place `items` one by one around `fixed`; returns the placed designs in input order. */
function fill(items: readonly Design[], fixed: readonly Design[], sheet: Sheet, rotate: boolean): Design[] {
  const { sheetWidthMm: width, gapMm: gap } = sheet.settings;
  const obstacles = fixed.map(footprint);
  const order = items
    .map((d, index) => ({ d, index, size: sizeOf(d) }))
    .toSorted((a, b) => Math.max(b.size.w, b.size.h) - Math.max(a.size.w, a.size.h) || b.size.h - a.size.h || a.index - b.index);
  const placed = new Map<number, Design>();
  for (const { d, index } of order) {
    const options = rotate ? [d, { ...d, angleDeg: normalizeAngle(d.angleDeg + 90) }] : [d];
    let best: { design: Design; spot: Box } | null = null;
    for (const option of options) {
      const spot = findSpot(sizeOf(option), obstacles, width, gap);
      if (!spot) continue;
      if (!best || spot.maxY < best.spot.maxY - EPS || (Math.abs(spot.maxY - best.spot.maxY) < EPS && spot.minX < best.spot.minX)) {
        best = { design: option, spot };
      }
    }
    // A design wider than the sheet in every orientation is placed at the left edge below
    // everything, where the "outside" warning will point it out.
    const fallbackY = Math.max(0, ...obstacles.map((o) => o.maxY + gap));
    const result = best
      ? moveTo(best.design, best.spot)
      : moveTo(d, { minX: 0, minY: fallbackY, maxX: 0, maxY: 0 });
    obstacles.push(footprint(result));
    placed.set(index, result);
  }
  return items.map((_, i) => placed.get(i) as Design);
}

/**
 * Pack the chosen designs to save film. With rotation allowed, both the rotated and unrotated
 * packings are tried and the shorter one wins, so allowing rotation never makes it longer.
 */
export function autoArrange(sheet: Sheet, ids: readonly string[] | 'all', options: ArrangeOptions): Sheet {
  const wanted = ids === 'all' ? null : new Set(ids);
  const isMoving = (d: Design): boolean => !d.locked && (wanted === null || wanted.has(d.id));
  const moving = sheet.designs.filter(isMoving);
  const fixed = sheet.designs.filter((d) => !isMoving(d));
  if (moving.length === 0) return sheet;

  const candidates = [fill(moving, fixed, sheet, false)];
  if (options.allowRotate) candidates.push(fill(moving, fixed, sheet, true));
  // Fitting inside the width matters more than length: a short layout that leaves a design
  // hanging off the edge is not a valid print.
  const overflowOf = (placed: Design[]): number =>
    placed.filter((d) => footprint(d).maxX > sheet.settings.sheetWidthMm + EPS).length;
  const lengthOf = (placed: Design[]): number => contentLengthMm([...fixed, ...placed]);
  const better = (a: Design[], b: Design[]): Design[] => {
    const overflow = overflowOf(b) - overflowOf(a);
    if (overflow !== 0) return overflow < 0 ? b : a;
    return lengthOf(b) < lengthOf(a) ? b : a;
  };
  const best = candidates.reduce(better);

  const byId = new Map(best.map((d) => [d.id, d]));
  return { ...sheet, designs: sheet.designs.map((d) => byId.get(d.id) ?? d) };
}

/** Add `count` copies of a design in the first free spots, keeping the cutting gap. */
export function placeCopies(
  sheet: Sheet,
  id: string,
  count: number,
  newId: () => string,
): { sheet: Sheet; newIds: string[] } {
  const original = sheet.designs.find((d) => d.id === id);
  if (!original || count < 1) return { sheet, newIds: [] };
  const copies = Array.from({ length: count }, () => ({ ...original, id: newId(), locked: false }));
  const placed: Design[] = [];
  for (const copy of copies) {
    const [result] = fill([copy], [...sheet.designs, ...placed], sheet, false);
    if (result) placed.push(result);
  }
  return { sheet: { ...sheet, designs: [...sheet.designs, ...placed] }, newIds: placed.map((d) => d.id) };
}
