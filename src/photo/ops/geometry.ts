/**
 * Exact pixel maps (crop, quarter turns, mirrors) and the area-average downscale for previews.
 * Ops that keep the size work in place; the rest return a new buffer.
 */
import { swapsAxes, type Orientation } from '@/photo/frame';
import type { Rgba } from '@/photo/types';

/** One 32-bit word per pixel, over the same bytes, so a pixel moves in one copy. */
function words(img: Rgba): Uint32Array {
  return new Uint32Array(img.data.buffer, img.data.byteOffset, img.width * img.height);
}

/** The pixels inside x, y, w, h (whole pixels, inside the image). */
export function cropPixels(img: Rgba, x: number, y: number, w: number, h: number): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * img.width + x) * 4;
    data.set(img.data.subarray(from, from + w * 4), row * w * 4);
  }
  return { width: w, height: h, data };
}

/** Mirrors and half turns, in place. */
function orientInPlace(img: Rgba, o: Orientation): Rgba {
  const px = words(img);
  const { width, height } = img;
  if (o[0] === -1 && o[3] === -1) {
    px.reverse();
  } else if (o[0] === -1) {
    for (let y = 0; y < height; y++) px.subarray(y * width, (y + 1) * width).reverse();
  } else if (o[3] === -1) {
    const row = new Uint32Array(width);
    for (let top = 0, bottom = height - 1; top < bottom; top++, bottom--) {
      row.set(px.subarray(top * width, (top + 1) * width));
      px.copyWithin(top * width, bottom * width, (bottom + 1) * width);
      px.set(row, bottom * width);
    }
  }
  return img;
}

/**
 * For an image `w` × `h` turned and mirrored by `o`, where each output pixel (x, y) came from in
 * the source, as whole pixels: the same map `orient` moves pixels by.
 */
export function orientSource(
  o: Orientation,
  w: number,
  h: number,
): (x: number, y: number) => [number, number] {
  if (swapsAxes(o)) {
    // The output is h × w; see `orient` for the centres.
    const b = o[1];
    const c = o[2];
    return (x, y) => [c * (y + 0.5 - w / 2) + w / 2 - 0.5, b * (x + 0.5 - h / 2) + h / 2 - 0.5];
  }
  const mx = o[0] === -1;
  const my = o[3] === -1;
  return (x, y) => [mx ? w - 1 - x : x, my ? h - 1 - y : y];
}

/**
 * The image turned and mirrored by `o`. With o = [0, b, c, 0] an output point (u', v') comes from
 * (c·v', b·u') in the source, all measured from the centres.
 */
export function orient(img: Rgba, o: Orientation): Rgba {
  if (!swapsAxes(o)) return orientInPlace(img, o);
  const from = words(img);
  const width = img.height;
  const height = img.width;
  const out = new Uint32Array(width * height);
  const b = o[1];
  const c = o[2];
  for (let y = 0; y < height; y++) {
    // Pixel centres: u' = x + 0.5 - width / 2, so the source x = c·v' + img.width / 2 - 0.5.
    const sx = c * (y + 0.5 - height / 2) + img.width / 2 - 0.5;
    for (let x = 0; x < width; x++) {
      const sy = b * (x + 0.5 - width / 2) + img.height / 2 - 0.5;
      out[y * width + x] = from[sy * img.width + sx] ?? 0;
    }
  }
  return { width, height, data: new Uint8ClampedArray(out.buffer) };
}

/**
 * The image at `scale` (at most 1) of its size, each output pixel the alpha-weighted average of
 * the source pixels under it, so transparent pixels lend no colour to the edges.
 */
export function downscale(src: Rgba, scale: number): Rgba {
  const width = Math.max(1, Math.round(src.width * scale));
  const height = Math.max(1, Math.round(src.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  const fx = src.width / width;
  const fy = src.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * fy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * fx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let i = (sy * src.width + x0) * 4, end = (sy * src.width + x1) * 4; i < end; i += 4) {
          const alpha = src.data[i + 3] ?? 0;
          r += (src.data[i] ?? 0) * alpha;
          g += (src.data[i + 1] ?? 0) * alpha;
          b += (src.data[i + 2] ?? 0) * alpha;
          a += alpha;
        }
      }
      const o = (y * width + x) * 4;
      data[o] = a ? r / a : 0;
      data[o + 1] = a ? g / a : 0;
      data[o + 2] = a ? b / a : 0;
      data[o + 3] = a / ((y1 - y0) * (x1 - x0));
    }
  }
  return { width, height, data };
}
