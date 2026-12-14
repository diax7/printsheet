/**
 * The browser's soft check for the export preflight: the screen preview first, then, for an
 * image the preview flags at a smaller scale, the full image in the Photo Editor's engine (the
 * path batch background removal takes), one image at a time.
 */
import type { SoftCheck } from '@/editor/preflight';
import { loadPreview } from '@/image/previews';
import { clearFaintPixels } from '@/image/trim';
import type { ImageAsset } from '@/model/types';
import { openSession } from '@/photo/client';
import { decodeTiled } from '@/photo/decode';
import { mostlyWideSoft } from '@/photo/fix-for-print';
import { softCount } from '@/photo/ops/transparency';

async function screen(asset: ImageAsset): Promise<'soft' | 'hard' | 'maybe'> {
  const { canvas } = await loadPreview(asset);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('The browser gave no canvas to read the preview.');
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  clearFaintPixels(data);
  if (!mostlyWideSoft(softCount({ data, width, height }))) return 'hard';
  return width === asset.widthPx && height === asset.heightPx ? 'soft' : 'maybe';
}

async function confirm(asset: ImageAsset): Promise<boolean> {
  const pixels = await decodeTiled(asset.blob, asset.widthPx, asset.heightPx);
  const session = await openSession(pixels);
  try {
    return mostlyWideSoft(await session.softCount([]));
  } finally {
    session.close();
  }
}

export const browserSoftCheck: SoftCheck = { screen, confirm };
