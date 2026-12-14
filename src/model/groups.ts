/**
 * Quantity per design. A sheet holds one `Design` per placed copy; copies that print the same
 * (same image, same size, same flips) form a group, shown as one row with a quantity. Groups are
 * worked out each time from the designs, so nothing new is saved and old sheets group as they
 * open. Angle is left out on purpose: Arrange turns copies to save film, and a turned copy still
 * prints the same.
 */
import { placeCopies } from '@/model/arrange';
import { removeDesigns, roomForDesigns } from '@/model/ops';
import type { Design, Sheet } from '@/model/types';
import { halftoneKey } from '@/photo/halftone';

/** The most copies one change can add; more is almost certainly a typing slip. */
export const MAX_QUANTITY = 500;

/** Copies of one print, in stacking order. */
export interface DesignGroup {
  key: string;
  /** Every copy's id, bottom of the stack first. */
  ids: string[];
  /** The topmost copy: its name and thumbnail stand for the row. */
  top: Design;
}

/**
 * What a copy shares with the others of its row. Sizes are compared to 0.01 mm, so copies
 * resized together (each through its own float maths) stay one row.
 */
export function groupKey(d: Design): string {
  const w = Math.round(d.widthMm * 100);
  const h = Math.round(d.heightMm * 100);
  // A halftoned copy prints differently from a plain one, so it is its own row.
  const dots = d.halftone ? `|${halftoneKey(d.halftone)}` : '';
  return `${d.assetId}|${w}|${h}|${d.flipX ? 1 : 0}${d.flipY ? 1 : 0}${dots}`;
}

/** The sheet's groups, the one with the topmost copy first (like layers in a design tool). */
export function groupDesigns(designs: readonly Design[]): DesignGroup[] {
  const byKey = new Map<string, DesignGroup>();
  for (const d of designs) {
    const key = groupKey(d);
    const group = byKey.get(key);
    if (group) {
      group.ids.push(d.id);
      group.top = d;
    } else {
      byKey.set(key, { key, ids: [d.id], top: d });
    }
  }
  const topIndex = new Map(designs.map((d, i) => [d.id, i]));
  return [...byKey.values()].toSorted(
    (a, b) => (topIndex.get(b.top.id) ?? 0) - (topIndex.get(a.top.id) ?? 0),
  );
}

/**
 * The row whose copies are exactly the selection (more than one copy), or null. That selection
 * comes from tapping a row, and the panels then offer the print's size and quantity.
 */
export function wholeGroup(
  designs: readonly Design[],
  selection: readonly string[],
): DesignGroup | null {
  if (selection.length < 2) return null;
  const chosen = new Set(selection);
  const first = designs.find((d) => chosen.has(d.id));
  if (!first) return null;
  const group = groupDesigns(designs).find((g) => g.key === groupKey(first));
  if (!group || group.ids.length !== chosen.size) return null;
  return group.ids.every((id) => chosen.has(id)) ? group : null;
}

/**
 * Set how many copies of a group are on the sheet.
 *
 * Raising adds unlocked copies of the topmost one in the first free spots, keeping the cutting
 * gap: at most `MAX_QUANTITY` in one change, and no more than the design limit allows. Lowering
 * removes the newest unlocked copies (highest in the stack) that are not selected, then the
 * selected ones, and never a locked one, so the copy being edited stays. Never below 1.
 *
 * Args:
 *   sheet: The sheet.
 *   key: The group, from `groupKey`.
 *   target: The quantity wanted.
 *   newId: Makes the id of each new copy.
 *   selected: Copies to remove last.
 *
 * Returns:
 *   The new sheet (the same object when nothing changed), the ids of the copies added, and the
 *   quantity reached, which is lower or higher than `target` when a limit or a locked copy
 *   stopped it (0 for an unknown group).
 */
export function setQuantity(
  sheet: Sheet,
  key: string,
  target: number,
  newId: () => string,
  selected: ReadonlySet<string> = new Set(),
): { sheet: Sheet; newIds: string[]; count: number } {
  const group = groupDesigns(sheet.designs).find((g) => g.key === key);
  if (!group) return { sheet, newIds: [], count: 0 };
  const have = group.ids.length;
  const wanted = Math.max(1, Math.trunc(target));
  if (wanted > have) {
    const add = Math.min(wanted - have, MAX_QUANTITY, roomForDesigns(sheet));
    if (add === 0) return { sheet, newIds: [], count: have };
    const result = placeCopies(sheet, group.top.id, add, newId);
    return { ...result, count: have + result.newIds.length };
  }
  if (wanted < have) {
    const locked = new Set(sheet.designs.filter((d) => d.locked).map((d) => d.id));
    const newestFirst = group.ids.filter((id) => !locked.has(id)).toReversed();
    const removable = [
      ...newestFirst.filter((id) => !selected.has(id)),
      ...newestFirst.filter((id) => selected.has(id)),
    ];
    const gone = removable.slice(0, have - wanted);
    if (gone.length === 0) return { sheet, newIds: [], count: have };
    return { sheet: removeDesigns(sheet, gone), newIds: [], count: have - gone.length };
  }
  return { sheet, newIds: [], count: have };
}
