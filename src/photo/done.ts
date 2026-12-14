/**
 * Done: the finished edit goes on the sheet as a normal image, in one undo step. The new image
 * keeps the root original and the recipe, so the editor can open it again where it left off;
 * the designs that use it keep the art at its printed size and place.
 */
import { sha256 } from '@/image/hash';
import { withSum, type ShapeMask } from '@/model/mask';
import type { ImageAsset, ImageEdit, Sheet } from '@/model/types';
import type { Finished } from '@/photo/engine';
import { placeDesign, placementOf, type Placed } from '@/photo/place';
import type { EditStep } from '@/photo/types';

export interface DoneInput {
  sheet: Sheet;
  assets: ReadonlyMap<string, ImageAsset>;
  /** The designs that change: one, or every copy of the image. */
  designIds: readonly string[];
  root: ImageAsset;
  steps: readonly EditStep[];
  /** The engine's result; null for an empty recipe (Back to original). */
  finished: Finished | null;
}

export interface DoneOutput {
  /** The new image, or null when the designs go back to the root original. */
  asset: ImageAsset | null;
  mask: ShapeMask | null;
  sheet: Sheet;
}

/** The image made by an edit. Its id hashes its pixels and its recipe. */
async function editedAsset(input: DoneInput, finished: Finished): Promise<ImageAsset> {
  const { root, steps } = input;
  const edit: ImageEdit = { originalId: root.id, steps: [...steps], trim: finished.trim };
  const key = new Blob([finished.hash, '\n', JSON.stringify(edit)]);
  return {
    id: `img-${await sha256(key)}`,
    name: root.name,
    blob: finished.png,
    widthPx: finished.widthPx,
    heightPx: finished.heightPx,
    hasTransparency: finished.hasTransparency,
    ...(root.format ? { format: root.format } : {}),
    edit,
  };
}

function placed(asset: ImageAsset, root: ImageAsset): Placed {
  const size = { w: root.widthPx, h: root.heightPx };
  return { placement: placementOf(asset, size), widthPx: asset.widthPx, heightPx: asset.heightPx };
}

/**
 * The sheet after Done: each chosen design moves onto the new image (or back onto the root
 * original), keeping its art where it printed.
 */
export async function finishEdit(input: DoneInput): Promise<DoneOutput> {
  const { finished, root } = input;
  const asset = finished ? await editedAsset(input, finished) : null;
  const target = asset ?? root;
  const to = placed(target, root);
  const chosen = new Set(input.designIds);
  const designs = input.sheet.designs.map((design) => {
    if (!chosen.has(design.id)) return design;
    const current = input.assets.get(design.assetId);
    if (!current) throw new Error(`The image of "${design.name}" is missing.`);
    return { ...placeDesign(design, placed(current, root), to), assetId: target.id };
  });
  return {
    asset,
    mask: finished ? withSum(finished.mask) : null,
    sheet: { ...input.sheet, designs },
  };
}
