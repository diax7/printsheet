/**
 * Background removal for several images at once, offered after they are added. Each image whose
 * border is one plain colour gets one Background step (from the edges, soft edge, the Background
 * tool's opening settings), so it can be opened and changed later like any edit; the original
 * stays. Images with no plain border (photos, gradients) are left as they are and named; an
 * image that fails is left too, and the others still go through. All the changes go on the
 * sheet as one undo step.
 */
import { loadPreview } from '@/image/previews';
import type { ShapeMask } from '@/model/mask';
import type { ImageAsset } from '@/model/types';
import { openSession } from '@/photo/client';
import { decodeTiled } from '@/photo/decode';
import { editedImage, moveOnto } from '@/photo/done';
import { BACKGROUND_DEFAULTS, detectBorderColour } from '@/photo/ops/background';
import type { EditStep, Rgba } from '@/photo/types';
import type { Store } from '@/store/store';

/** Longest side the border is first read at: enough for its colour, cheap for a large photo. */
const BORDER_SIDE = 512;

export interface BatchResult {
  /** The images whose designs now print without their background. */
  removed: ImageAsset[];
  /** The images left as they were: no plain colour at their edges. */
  kept: ImageAsset[];
  /** The images that could not be done, with the reason. */
  failed: Array<{ asset: ImageAsset; reason: string }>;
}

/** One image's new edited image, waiting to go on the sheet. */
export interface Made {
  root: ImageAsset;
  asset: ImageAsset;
  mask: ShapeMask;
}

/** The image at most `BORDER_SIDE` a side, for reading its border colour. */
async function smallCopy(asset: ImageAsset): Promise<Rgba> {
  const scale = Math.min(1, BORDER_SIDE / Math.max(asset.widthPx, asset.heightPx));
  const width = Math.max(1, Math.round(asset.widthPx * scale));
  const height = Math.max(1, Math.round(asset.heightPx * scale));
  const bitmap = await createImageBitmap(asset.blob, {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: 'high',
    premultiplyAlpha: 'none',
  });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot read image pixels here.');
  // The size again here, so a browser that ignores the resize options still gives the whole
  // image, not its top-left corner.
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/**
 * The image without its background, or null when its border is not one plain colour. The full
 * image is decoded only once a plain border was found on the small copy.
 */
async function removeOne(root: ImageAsset): Promise<Made | null> {
  if (!detectBorderColour(await smallCopy(root))) return null;
  const pixels = await decodeTiled(root.blob, root.widthPx, root.heightPx);
  const border = detectBorderColour(pixels);
  if (!border) return null;
  const steps: EditStep[] = [
    { id: crypto.randomUUID(), tool: 'background', colour: border.colour, ...BACKGROUND_DEFAULTS },
  ];
  const session = await openSession(pixels);
  try {
    const made = await editedImage({ root, steps, finished: await session.finish(steps) });
    if (!made) throw new Error('Nothing was made.');
    // The sheet only draws previews that are ready: load it before the commit, or the designs
    // keep showing the picture with its background until a reload. One that fails never undoes
    // the removal: the sheet then shows its placeholder and says so.
    await loadPreview(made.asset).catch((error: unknown) => {
      console.warn(`The preview of "${root.name}" could not be made.`, error);
    });
    return { root, ...made };
  } finally {
    session.close();
  }
}

/** The reason an image failed, in words for the person (the editor's own advice does not fit). */
function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith('Nothing left to print')
    ? 'the whole image is close to the background colour'
    : message;
}

/**
 * Removes the plain backgrounds of `assets`, one after another, then moves the unlocked designs
 * that use each onto its edited image, in one undo step.
 *
 * Args:
 *   store: The app's store.
 *   assets: The images to clean: raster images with no transparency.
 *   onProgress: Called before each image, with its number and the total.
 *   remove: Makes one image's edited image, or null to keep it; the decoder and the editor
 *     engine by default (tests give their own, as Node has neither).
 */
export async function removeBackgrounds(
  store: Store,
  assets: readonly ImageAsset[],
  onProgress: (done: number, total: number) => void,
  remove: (asset: ImageAsset) => Promise<Made | null> = removeOne,
): Promise<BatchResult> {
  const made: Made[] = [];
  const result: BatchResult = { removed: [], kept: [], failed: [] };
  for (const [index, asset] of assets.entries()) {
    onProgress(index + 1, assets.length);
    try {
      const one = await remove(asset);
      if (one) made.push(one);
      else result.kept.push(asset);
    } catch (error) {
      result.failed.push({ asset, reason: reasonOf(error) });
    }
  }
  result.removed = commitAll(store, made);
  return result;
}

/**
 * Every edited image on the sheet as it is now, in one commit. Synchronous from reading the
 * sheet to committing it, so a change made while the images were worked on is never lost.
 * Locked designs keep their image, size and place, as they do after the Photo Editor's Done.
 */
function commitAll(store: Store, made: readonly Made[]): ImageAsset[] {
  if (made.length === 0) return [];
  const { assets } = store.get();
  let { sheet } = store.get();
  const used: Made[] = [];
  for (const m of made) {
    const designIds = sheet.designs
      .filter((d) => d.assetId === m.root.id && !d.locked)
      .map((d) => d.id);
    if (designIds.length === 0) continue;
    sheet = moveOnto({ sheet, assets, designIds, root: m.root }, m.asset);
    used.push(m);
  }
  if (used.length === 0) return [];
  store.addAssets(used.map((m) => m.asset));
  store.addMasks(new Map(used.map((m) => [m.asset.id, m.mask])));
  store.commit(sheet);
  return used.map((m) => m.root);
}
