/**
 * Which images a sheet needs kept, and how saved edits come back. An edited image is made from
 * its root original (and maybe a vector), which no design uses directly: every place that saves
 * or cleans up images goes through `usedAssetIds`, so an original is never lost while an edit
 * made from it is kept.
 */
import type { ImageAsset, Sheet } from '@/model/types';
import { readImageEdit, type EditRoots } from '@/model/validate';

/** The images the sheet's designs use, plus each one's edit original and source vector. */
export function usedAssetIds(sheet: Sheet, assets: ReadonlyMap<string, ImageAsset>): Set<string> {
  const ids = new Set<string>();
  for (const d of sheet.designs) {
    ids.add(d.assetId);
    const edit = assets.get(d.assetId)?.edit;
    if (edit) ids.add(edit.originalId);
    if (edit?.fromVector) ids.add(edit.fromVector);
  }
  return ids;
}

/**
 * Attaches each saved edit (`raw`, by image id, as read from storage or a file) to its image,
 * once every image is loaded, since an edit is checked against its root. A broken edit, or one
 * whose original is gone, is left off and its image stays as a plain image. Returns how many
 * edits were left off, so the caller can say so once.
 */
export function restoreEdits(
  assets: Map<string, ImageAsset>,
  raw: ReadonlyMap<string, unknown>,
): number {
  const roots: EditRoots = new Map(
    [...assets].map(([id, a]) => [
      id,
      { widthPx: a.widthPx, heightPx: a.heightPx, edited: raw.has(id), vector: Boolean(a.vector) },
    ]),
  );
  let dropped = 0;
  for (const [id, value] of raw) {
    const asset = assets.get(id);
    if (!asset) continue;
    const { edit, dropped: lost } = readImageEdit(value, id, roots);
    if (lost) dropped++;
    if (edit) assets.set(id, { ...asset, edit });
  }
  return dropped;
}
