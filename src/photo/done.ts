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
  /** The engine's result; null for an empty recipe with no upscale (Back to original). */
  finished: Finished | null;
  /** Upscale 2x, applied by the engine after the steps; `finished.trim` is then upscaled. */
  upscale?: 2;
}

export interface DoneOutput {
  /** The new image, or null when the designs go back to the root original. */
  asset: ImageAsset | null;
  mask: ShapeMask | null;
  sheet: Sheet;
}

/** The image made by an edit. Its id hashes its pixels and its recipe. */
async function editedAsset(
  input: Pick<DoneInput, 'root' | 'steps' | 'upscale'>,
  finished: Finished,
): Promise<ImageAsset> {
  const { root, steps } = input;
  const edit: ImageEdit = { originalId: root.id, steps: [...steps], trim: finished.trim };
  if (input.upscale) edit.upscale = input.upscale;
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
 * The sheet with each of `designIds` moved onto `target` (an edit of `root`, or `root` itself),
 * keeping its art where it printed. Synchronous, so a caller can apply it to the sheet as it is
 * at the moment it commits.
 */
export function moveOnto(
  input: Pick<DoneInput, 'sheet' | 'assets' | 'designIds' | 'root'>,
  target: ImageAsset,
): Sheet {
  const { root } = input;
  const to = placed(target, root);
  const chosen = new Set(input.designIds);
  const designs = input.sheet.designs.map((design) => {
    if (!chosen.has(design.id)) return design;
    const current = input.assets.get(design.assetId);
    if (!current) throw new Error(`The image of "${design.name}" is missing.`);
    return { ...placeDesign(design, placed(current, root), to), assetId: target.id };
  });
  return { ...input.sheet, designs };
}

/** The new image of an edit and its shape mask; null for an empty recipe. */
export async function editedImage(
  input: Pick<DoneInput, 'root' | 'steps' | 'finished' | 'upscale'>,
): Promise<{ asset: ImageAsset; mask: ShapeMask } | null> {
  const { finished } = input;
  if (!finished) return null;
  return { asset: await editedAsset(input, finished), mask: withSum(finished.mask) };
}

/**
 * The sheet after Done: each chosen design moves onto the new image (or back onto the root
 * original), keeping its art where it printed.
 */
export async function finishEdit(input: DoneInput): Promise<DoneOutput> {
  const made = await editedImage(input);
  return {
    asset: made?.asset ?? null,
    mask: made?.mask ?? null,
    sheet: moveOnto(input, made?.asset ?? input.root),
  };
}
