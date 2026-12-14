/**
 * Decodes an image's PNG into straight RGBA on the main thread, in tiles of at most 4096 px a
 * side, so no single canvas holds a large photo (phones refuse big canvases, sometimes by
 * returning blank pixels). The file is decoded once and each tile is cut from that bitmap; only
 * when that bitmap cannot be made is each tile decoded from the file on its own.
 */
import type { Rgba } from '@/photo/types';

export const TILE_SIDE = 4096;

/**
 * The image's pixels. `width` and `height` are its known size. Throws when the browser hands
 * back a blank image for one that has ink (an image always has some after import).
 */
export async function decodeTiled(blob: Blob, width: number, height: number): Promise<Rgba> {
  const data = new Uint8ClampedArray(width * height * 4);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot read image pixels here.');
  let whole: ImageBitmap | null = null;
  try {
    whole = await createImageBitmap(blob, { premultiplyAlpha: 'none' });
  } catch {
    whole = null;
  }
  try {
    for (let ty = 0; ty < height; ty += TILE_SIDE) {
      for (let tx = 0; tx < width; tx += TILE_SIDE) {
        const tw = Math.min(TILE_SIDE, width - tx);
        const th = Math.min(TILE_SIDE, height - ty);
        canvas.width = tw;
        canvas.height = th;
        ctx.clearRect(0, 0, tw, th);
        if (whole) {
          ctx.drawImage(whole, tx, ty, tw, th, 0, 0, tw, th);
        } else {
          const tile = await createImageBitmap(blob, tx, ty, tw, th, { premultiplyAlpha: 'none' });
          ctx.drawImage(tile, 0, 0);
          tile.close();
        }
        const part = ctx.getImageData(0, 0, tw, th).data;
        for (let row = 0; row < th; row++) {
          data.set(part.subarray(row * tw * 4, (row + 1) * tw * 4), ((ty + row) * width + tx) * 4);
        }
      }
    }
  } finally {
    whole?.close();
    canvas.width = 0;
    canvas.height = 0;
  }
  let ink = false;
  for (let i = 3; i < data.length && !ink; i += 4) ink = (data[i] ?? 0) > 0;
  if (!ink) {
    throw new Error(`This image could not be read (${width} × ${height} px). Try a smaller image.`);
  }
  return { width, height, data };
}
