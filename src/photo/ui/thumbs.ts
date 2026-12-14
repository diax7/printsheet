/** Thumbnails of the photo for the tools that pick a look from pictures (Halftone, Filters). */
import type { Rgba, StepResult } from '@/photo/types';

/** Longest side of a thumbnail, in canvas pixels. */
export const THUMB_SIDE = 96;

/** The photo shrunk to thumbnail size, read back as straight RGBA. */
export function shrink(result: StepResult): Rgba | null {
  const { width, height, data } = result.image;
  const scale = Math.min(1, THUMB_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const source = document.createElement('canvas');
  source.width = width;
  source.height = height;
  const pixels = new ImageData(width, height);
  pixels.data.set(data);
  source.getContext('2d')?.putImageData(pixels, 0, 0);
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
}

/** Draws pixels on a thumbnail canvas, sized to them. */
export function paint(canvas: HTMLCanvasElement, pixels: Rgba): void {
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const image = new ImageData(pixels.width, pixels.height);
  image.data.set(pixels.data);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
}
