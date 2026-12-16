/**
 * Where designs that arrive on a sheet go: new images, and designs pasted from the clipboard.
 * Both use the packer, so arrivals land in free space beside or below what is already there,
 * keep the cutting gap, and never cross the cut between the sheets of a split job.
 */
import { footprint, initialSize, unionFootprint } from '@/model/geometry';
import { addDesigns } from '@/model/ops';
import { Packer } from '@/model/packer';
import { bandsFor, fallbackTop } from '@/model/pages';
import type { Design, ImageAsset, Sheet } from '@/model/types';

const EPS = 1e-6;

function packerFor(sheet: Sheet): Packer {
  const { sheetWidthMm, gapMm } = sheet.settings;
  return new Packer(sheetWidthMm, gapMm, sheet.designs.map(footprint), bandsFor(sheet.settings));
}

/** Top-left of the free spot for a w × h box, or below everything when none can hold it. */
function spotFor(packer: Packer, sheet: Sheet, added: readonly Design[], w: number, h: number) {
  return (
    packer.find(w, h) ?? {
      minX: 0,
      minY: fallbackTop({ ...sheet, designs: [...sheet.designs, ...added] }),
    }
  );
}

/** Place new designs for these images in free space below or beside what is already there. */
export function placeNewDesigns(
  sheet: Sheet,
  assets: readonly ImageAsset[],
  newId: () => string,
): { sheet: Sheet; ids: string[] } {
  const packer = packerFor(sheet);
  const added: Design[] = [];
  for (const asset of assets) {
    const size = initialSize(asset, sheet.settings.sheetWidthMm);
    const spot = spotFor(packer, sheet, added, size.widthMm, size.heightMm);
    const design: Design = {
      id: newId(),
      assetId: asset.id,
      name: asset.name,
      xMm: spot.minX + size.widthMm / 2,
      yMm: spot.minY + size.heightMm / 2,
      widthMm: size.widthMm,
      heightMm: size.heightMm,
      angleDeg: 0,
      flipX: false,
      flipY: false,
      locked: false,
    };
    added.push(design);
    packer.add(footprint(design));
  }
  return { sheet: addDesigns(sheet, added), ids: added.map((d) => d.id) };
}

/** Moves a design so its footprint's top-left corner is at (x, y). */
function moveTo(d: Design, x: number, y: number): Design {
  const box = footprint(d);
  return { ...d, xMm: d.xMm + x - box.minX, yMm: d.yMm + y - box.minY };
}

const spanOf = (d: Design): number => {
  const box = footprint(d);
  return box.maxX - box.minX;
};

/**
 * A design no wider than `width`: as it is when it fits, else turned 90 deg when that fits and
 * turning is allowed (its print size kept), else shrunk keeping its proportions (`shrunk`).
 */
function fitWidth(d: Design, width: number, allowRotate: boolean): { d: Design; shrunk: boolean } {
  if (spanOf(d) <= width + EPS) return { d, shrunk: false };
  const turned = { ...d, angleDeg: (d.angleDeg + 90) % 360 };
  if (allowRotate && spanOf(turned) <= width + EPS) return { d: turned, shrunk: false };
  const scale = width / spanOf(d);
  return { d: { ...d, widthMm: d.widthMm * scale, heightMm: d.heightMm * scale }, shrunk: true };
}

/**
 * Place pasted designs (as copied, from any sheet) on this sheet, on top of what is there, with
 * new ids and unlocked. The group keeps its own layout and moves as one block to the first free
 * spot that holds it. When no spot can (wider than the sheet, or taller than one sheet of a
 * split job), each design is placed on its own; one wider than the sheet is turned to fit when
 * allowed, else shrunk, and named in `shrunk` so the user is told its print size changed.
 */
export function placePastedDesigns(
  sheet: Sheet,
  pasted: readonly Design[],
  newId: () => string,
  allowRotate: boolean,
): { sheet: Sheet; ids: string[]; shrunk: string[] } {
  const box = unionFootprint(pasted);
  if (!box) return { sheet, ids: [], shrunk: [] };
  const fresh = pasted.map((d) => ({ ...d, id: newId(), locked: false }));
  const packer = packerFor(sheet);
  const block = packer.find(box.maxX - box.minX, box.maxY - box.minY);
  if (block) {
    const dx = block.minX - box.minX;
    const dy = block.minY - box.minY;
    const added = fresh.map((d) => ({ ...d, xMm: d.xMm + dx, yMm: d.yMm + dy }));
    return { sheet: addDesigns(sheet, added), ids: added.map((d) => d.id), shrunk: [] };
  }
  const added: Design[] = [];
  const shrunk: string[] = [];
  for (const original of fresh) {
    const fit = fitWidth(original, sheet.settings.sheetWidthMm, allowRotate);
    if (fit.shrunk) shrunk.push(fit.d.name);
    const own = footprint(fit.d);
    const spot = spotFor(packer, sheet, added, own.maxX - own.minX, own.maxY - own.minY);
    const placed = moveTo(fit.d, spot.minX, spot.minY);
    added.push(placed);
    packer.add(footprint(placed));
  }
  return { sheet: addDesigns(sheet, added), ids: added.map((d) => d.id), shrunk };
}
