import { describe, expect, it } from 'vitest';
import {
  applyPrintSize,
  BUILT_IN_PRINT_SIZES,
  matchesPrintSize,
  parsePrintSizes,
  printSizeOf,
  type PrintSize,
} from '@/model/print-sizes';
import { DEFAULT_SETTINGS, type Design, type Sheet } from '@/model/types';

function design(id: string, over: Partial<Design> = {}): Design {
  return {
    id,
    assetId: 'logo',
    name: 'Logo',
    xMm: 100,
    yMm: 60,
    widthMm: 120,
    heightMm: 60,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: false,
    ...over,
  };
}

function sheet(designs: Design[]): Sheet {
  return { designs, settings: { ...DEFAULT_SETTINGS } };
}

function size(id: string): PrintSize {
  const found = BUILT_IN_PRINT_SIZES.find((s) => s.id === id);
  if (!found) throw new Error(`no built-in print size ${id}`);
  return found;
}

describe('print sizes', () => {
  it('has the eight built-in sizes from the research', () => {
    expect(BUILT_IN_PRINT_SIZES.map((s) => [s.name, s.widthMm, s.maxHeightMm])).toEqual([
      ['Adult front', 280, undefined],
      ['Adult back', 300, undefined],
      ['Youth', 220, undefined],
      ['Toddler', 140, undefined],
      ['Left chest', 90, undefined],
      ['Sleeve', 75, undefined],
      ['Hat', 110, 60],
      ['Neck label', 60, undefined],
    ]);
    expect(BUILT_IN_PRINT_SIZES.every((s) => s.builtIn)).toBe(true);
  });

  it('printSizeOf keeps proportions at the width', () => {
    expect(printSizeOf(design('a'), size('adult-front'))).toEqual({ widthMm: 280, heightMm: 140 });
  });

  it('the hat cap scales a tall design by its height', () => {
    const tall = design('a', { widthMm: 50, heightMm: 100 });
    expect(printSizeOf(tall, size('hat'))).toEqual({ widthMm: 30, heightMm: 60 });
    const wide = design('b', { widthMm: 200, heightMm: 50 });
    expect(printSizeOf(wide, size('hat'))).toEqual({ widthMm: 110, heightMm: 27.5 });
  });

  it('applyPrintSize changes unlocked designs and counts the locked ones', () => {
    const before = sheet([
      design('a'),
      design('b', { assetId: 'square', widthMm: 40, heightMm: 40, xMm: 500 }),
      design('c', { locked: true }),
    ]);
    const result = applyPrintSize(before, ['a', 'b', 'c'], size('left-chest'));
    expect(result.refused).toBe(false);
    expect(result.changed).toBe(2);
    expect(result.kept).toBe(1);
    const [a, b, c] = result.sheet.designs;
    expect([a?.widthMm, a?.heightMm]).toEqual([90, 45]);
    expect([b?.widthMm, b?.heightMm]).toEqual([90, 90]);
    // The top-left corner stays at (480, 40); positions are centres.
    expect([b?.xMm, b?.yMm]).toEqual([525, 85]);
    expect(c).toBe(before.designs[2]);
  });

  it('leaves designs that are not chosen alone', () => {
    const before = sheet([design('a'), design('b')]);
    const result = applyPrintSize(before, ['a'], size('sleeve'));
    expect(result.sheet.designs[1]).toBe(before.designs[1]);
  });

  it('an out-of-bounds result refuses and changes nothing', () => {
    const hairline = design('thin', { widthMm: 100_000, heightMm: 0.002 });
    const before = sheet([design('a'), hairline]);
    const result = applyPrintSize(before, ['a', 'thin'], size('neck-label'));
    expect(result.refused).toBe(true);
    expect(result.changed).toBe(0);
    expect(result.sheet).toBe(before);
  });

  it('matchesPrintSize to 0.5 mm, and only when every design matches', () => {
    const front = size('adult-front');
    expect(matchesPrintSize([design('a', { widthMm: 280.4, heightMm: 140.2 })], front)).toBe(true);
    expect(matchesPrintSize([design('a', { widthMm: 281, heightMm: 140.5 })], front)).toBe(false);
    const both = [design('a', { widthMm: 280, heightMm: 140 }), design('b')];
    expect(matchesPrintSize(both, front)).toBe(false);
    expect(matchesPrintSize([], front)).toBe(false);
  });

  it('a banner 6 cm tall does not match Hat', () => {
    expect(matchesPrintSize([design('a', { widthMm: 200, heightMm: 60 })], size('hat'))).toBe(
      false,
    );
  });
});

describe('parsePrintSizes', () => {
  it('drops malformed print sizes and keeps valid ones', () => {
    const parsed = parsePrintSizes([
      { id: 'own-1', name: 'Pocket', widthMm: 100 },
      { id: 'own-2', name: 'Cap', widthMm: 100, maxHeightMm: 50 },
      { id: 'own-3', name: '', widthMm: 100 },
      { id: 'own-4', name: 'Huge', widthMm: 5000 },
      { id: 'own-5', name: 'Zero', widthMm: 0 },
      { id: 'own-6', name: 'Bad cap', widthMm: 100, maxHeightMm: 'tall' },
      { name: 'No id', widthMm: 100 },
      'text',
      null,
    ]);
    expect(parsed).toEqual([
      { id: 'own-1', name: 'Pocket', widthMm: 100, builtIn: false },
      { id: 'own-2', name: 'Cap', widthMm: 100, maxHeightMm: 50, builtIn: false },
    ]);
  });

  it('gives an empty list for anything that is not a list', () => {
    expect(parsePrintSizes(undefined)).toEqual([]);
    expect(parsePrintSizes({ id: 'x' })).toEqual([]);
  });
});
