import { describe, expect, it } from 'vitest';
import { autoArrange } from '@/model/arrange';
import { corners, polygonDistance } from '@/model/geometry';
import { groupDesigns, groupKey, MAX_QUANTITY, setQuantity, wholeGroup } from '@/model/groups';
import { lookSettings } from '@/photo/halftone';
import { smartArrange } from '@/model/smart-arrange';
import { DEFAULT_SETTINGS, MAX_DESIGNS, type Design, type Sheet } from '@/model/types';

function design(id: string, over: Partial<Design> = {}): Design {
  return {
    id,
    assetId: 'logo',
    name: 'Logo',
    xMm: 100,
    yMm: 60,
    widthMm: 120,
    heightMm: 50,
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

function counter(): () => string {
  let n = 0;
  return () => `new-${++n}`;
}

function counts(s: Sheet): Map<string, number> {
  return new Map(groupDesigns(s.designs).map((g) => [g.key, g.ids.length]));
}

function assertGap(s: Sheet): void {
  const polys = s.designs.map(corners);
  for (let i = 0; i < polys.length; i++) {
    for (let j = i + 1; j < polys.length; j++) {
      expect(polygonDistance(polys[i] ?? [], polys[j] ?? [])).toBeGreaterThanOrEqual(
        s.settings.gapMm - 1e-6,
      );
    }
  }
}

describe('groupDesigns', () => {
  it('groups copies of one image at one size and flips; angle does not split a group', () => {
    const groups = groupDesigns([
      design('a'),
      design('b', { angleDeg: 90, xMm: 400 }),
      design('c', { name: 'Renamed', locked: true, yMm: 300 }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.ids).toEqual(['a', 'b', 'c']);
  });

  it('a different size, image or flip makes its own group; 0.004 mm apart is the same size, 0.02 mm is not', () => {
    const base = design('a');
    expect(groupKey(design('b', { widthMm: 120.004 }))).toBe(groupKey(base));
    expect(groupKey(design('c', { widthMm: 120.02 }))).not.toBe(groupKey(base));
    expect(groupKey(design('d', { heightMm: 51 }))).not.toBe(groupKey(base));
    expect(groupKey(design('e', { flipX: true }))).not.toBe(groupKey(base));
    expect(groupKey(design('f', { flipY: true }))).not.toBe(groupKey(base));
    expect(groupKey(design('g', { assetId: 'other' }))).not.toBe(groupKey(base));
  });

  it('a halftoned copy is its own group, and so is each look', () => {
    const base = design('a');
    const clean = design('b', { halftone: lookSettings('clean-fades', '#000000', 0.45) });
    const vintage = design('c', { halftone: lookSettings('vintage', '#000000', 0.45) });
    expect(groupKey(clean)).not.toBe(groupKey(base));
    expect(groupKey(vintage)).not.toBe(groupKey(clean));
    expect(groupKey({ ...clean, id: 'd' })).toBe(groupKey(clean));
  });

  it('groups come topmost first, by each group topmost copy', () => {
    const groups = groupDesigns([
      design('a1'),
      design('b1', { assetId: 'b' }),
      design('a2'),
      design('c1', { assetId: 'c' }),
    ]);
    expect(groups.map((g) => g.top.id)).toEqual(['c1', 'a2', 'b1']);
    expect(groups[1]?.ids).toEqual(['a1', 'a2']);
  });
});

describe('wholeGroup', () => {
  it('is the row only when the selection is all of its copies and nothing else', () => {
    const all = [design('a'), design('b', { xMm: 300 }), design('c', { assetId: 'other' })];
    expect(wholeGroup(all, ['a', 'b'])?.ids).toEqual(['a', 'b']);
    expect(wholeGroup(all, ['a'])).toBeNull();
    expect(wholeGroup(all, ['a', 'c'])).toBeNull();
    expect(wholeGroup(all, ['a', 'b', 'c'])).toBeNull();
  });
});

describe('setQuantity', () => {
  it('raising the quantity adds unlocked copies that keep the cutting gap', () => {
    const start = sheet([design('a', { locked: true })]);
    const key = groupKey(design('a'));
    const out = setQuantity(start, key, 6, counter());
    expect(out.count).toBe(6);
    expect(out.newIds).toHaveLength(5);
    expect(out.sheet.designs).toHaveLength(6);
    expect(out.sheet.designs.slice(1).every((d) => !d.locked)).toBe(true);
    expect(counts(out.sheet).get(key)).toBe(6);
    assertGap(out.sheet);
  });

  it('lowering removes the newest unlocked copies and never a locked one', () => {
    const start = sheet([
      design('a', { locked: true }),
      design('b', { xMm: 300 }),
      design('c', { yMm: 200, locked: true }),
      design('d', { xMm: 300, yMm: 200 }),
      design('e', { yMm: 400, locked: true }),
    ]);
    const key = groupKey(design('a'));
    const one = setQuantity(start, key, 4, counter());
    expect(one.count).toBe(4);
    expect(one.sheet.designs.map((d) => d.id)).toEqual(['a', 'b', 'c', 'e']);
    const floor = setQuantity(start, key, 1, counter());
    expect(floor.count).toBe(3);
    expect(floor.sheet.designs).toEqual(start.designs.filter((d) => d.locked));
  });

  it('never goes below 1, adds at most MAX_QUANTITY at once, and stops at the design limit', () => {
    const start = sheet([design('a'), design('b', { xMm: 300 })]);
    const key = groupKey(design('a'));
    expect(setQuantity(start, key, 0, counter()).count).toBe(1);
    expect(setQuantity(start, key, MAX_QUANTITY + 10, counter()).count).toBe(MAX_QUANTITY + 2);
    const others = Array.from({ length: MAX_DESIGNS - 3 }, (_, i) =>
      design(`o${i}`, { assetId: 'other', widthMm: 1, heightMm: 1 }),
    );
    const full = sheet([design('a'), ...others]);
    const capped = setQuantity(full, key, 10, counter());
    expect(capped.count).toBe(3);
    expect(capped.sheet.designs).toHaveLength(MAX_DESIGNS);
  });

  it('lowering keeps the selected copy while others can go', () => {
    const start = sheet([design('a'), design('b', { xMm: 300 }), design('c', { yMm: 200 })]);
    const key = groupKey(design('a'));
    const out = setQuantity(start, key, 2, counter(), new Set(['c']));
    expect(out.sheet.designs.map((d) => d.id)).toEqual(['a', 'c']);
    const all = setQuantity(start, key, 1, counter(), new Set(['b', 'c']));
    expect(all.sheet.designs.map((d) => d.id)).toEqual(['b']);
  });

  it('an unknown group changes nothing', () => {
    const start = sheet([design('a')]);
    const out = setQuantity(start, 'missing', 5, counter());
    expect(out.sheet).toBe(start);
    expect(out.count).toBe(0);
  });
});

function twelve(): Sheet {
  const start = sheet([design('a', { widthMm: 300, heightMm: 120 })]);
  return setQuantity(start, groupKey(start.designs[0] as Design), 12, counter()).sheet;
}

describe('rows survive Arrange', () => {
  it('plain Arrange with quarter turns keeps one group of 12', () => {
    const before = twelve();
    const after = autoArrange(before, 'all', { allowRotate: true });
    expect(counts(after)).toEqual(counts(before));
  });

  it('Smart Arrange with turns keeps one group of 12', () => {
    const before = twelve();
    const after = smartArrange(before, 'all', {
      allowRotate: true,
      masks: new Map(),
      maxPasses: 50,
      now: () => 0,
    });
    expect(counts(after)).toEqual(counts(before));
  });
});
