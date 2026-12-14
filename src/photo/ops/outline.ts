/**
 * Outline: a solid border of one colour around the art, the sticker look, and the usual way to
 * make thin or dark art read on any shirt. The image grows by the width on every side. The
 * outline is hard-edged (DTF prints a pixel or not) and the art is drawn over it, so the art's
 * soft edge becomes opaque on the outline colour instead of printing as haze.
 */
import { parseHex } from '@/photo/colour';
import { FAINT_ALPHA_MAX } from '@/image/trim';
import type { Rgba } from '@/photo/types';

export interface OutlineSettings {
  /** The outline's width, in root pixels (the tool turns its mm into these). */
  width: number;
  colour: string;
  /** Shape islands smaller than this many root px² get no outline (a stray pixel, a speck). */
  minArea: number;
}

export const MAX_OUTLINE_PX = 4000;
/** The largest island size a step may name, in root px² (0.05 mm² is far below it). */
export const MAX_OUTLINE_MIN_AREA = 1_000_000;

/** Far beyond any real squared distance: "no shape pixel on this line". */
const FAR = 1e20;

/** An outline width chosen in mm, in root pixels (at least 1, at most the limit). */
export const outlineWidth = (mm: number, mmPerRootPx: number): number =>
  Math.min(MAX_OUTLINE_PX, Math.max(1, Math.round(mm / mmPerRootPx)));

/** The padding on each side at `scale` image pixels per root pixel. */
export const outlinePad = (width: number, scale: number): number => Math.round(width * scale);

/** 1 where the art is inked (above the faint haze), in the padded grid. */
function shapeMask(img: Rgba, pad: number): Uint8Array {
  const W = img.width + 2 * pad;
  const mask = new Uint8Array(W * (img.height + 2 * pad));
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if ((img.data[(y * img.width + x) * 4 + 3] as number) > FAINT_ALPHA_MAX) {
        mask[(y + pad) * W + x + pad] = 1;
      }
    }
  }
  return mask;
}

/**
 * Explores the 8-connected group around `start` (marking it 3) until it is known to be big
 * enough: it reaches `limit` pixels or touches a group already kept (2). Returns how many pixels
 * it marked, listed at the start of `queue`, and whether the group stays. The search never holds
 * more than `limit` pixels, so the queue is tiny. Shape pixels sit at least one pixel inside the
 * padded grid, so every neighbour offset stays inside it.
 */
function explore(
  mask: Uint8Array,
  start: number,
  offsets: readonly number[],
  queue: Int32Array,
): [number, boolean] {
  mask[start] = 3;
  queue[0] = start;
  let end = 1;
  for (let head = 0; head < end; head++) {
    const k = queue[head] as number;
    for (const d of offsets) {
      const v = mask[k + d];
      if (v === 2 || end >= queue.length) return [end, true];
      if (v !== 1) continue;
      mask[k + d] = 3;
      queue[end++] = k + d;
    }
  }
  return [end, false];
}

/** Drops 8-connected groups of fewer than `minPx` pixels from the mask (marks the rest 2). */
function dropIslands(mask: Uint8Array, W: number, minPx: number): void {
  if (minPx <= 1) return;
  const offsets = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
  const queue = new Int32Array(Math.ceil(minPx));
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    const [size, keep] = explore(mask, start, offsets, queue);
    for (let i = 0; i < size; i++) mask[queue[i] as number] = keep ? 2 : 0;
  }
}

/**
 * One line of the exact squared distance transform (Felzenszwalb and Huttenlocher): `f` holds
 * 0 at shape pixels and FAR elsewhere, or the previous pass's distances; `out` gets the result.
 */
function lineTransform(
  f: Float64Array,
  n: number,
  out: Float64Array,
  v: Int32Array,
  z: Float64Array,
) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    const fq = (f[q] as number) + q * q;
    const cut = (p: number): number => (fq - ((f[p] as number) + p * p)) / (2 * q - 2 * p);
    let s = cut(v[k] as number);
    while (s <= (z[k] as number)) s = cut(v[--k] as number);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while ((z[k + 1] as number) < q) k++;
    const p = v[k] as number;
    out[q] = (q - p) * (q - p) + (f[p] as number);
  }
}

/** Each pixel's squared distance to the nearest shape pixel: rows, then columns. */
function distanceSquared(mask: Uint8Array, W: number, H: number): Float32Array {
  const dist = new Float32Array(W * H);
  const side = Math.max(W, H);
  const f = new Float64Array(side);
  const out = new Float64Array(side);
  const v = new Int32Array(side);
  const z = new Float64Array(side + 1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = mask[y * W + x] ? 0 : FAR;
    lineTransform(f, W, out, v, z);
    for (let x = 0; x < W; x++) dist[y * W + x] = out[x] as number;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = dist[y * W + x] as number;
    lineTransform(f, H, out, v, z);
    for (let y = 0; y < H; y++) dist[y * W + x] = out[y] as number;
  }
  return dist;
}

/**
 * The outlined image, `outlinePad(width, scale)` larger on every side. `scale` is image pixels
 * per root pixel: a preview pads and measures islands at its own size, so it shows what Done
 * makes.
 */
export function applyOutline(img: Rgba, s: OutlineSettings, scale: number): Rgba {
  const pad = outlinePad(s.width, scale);
  const out = padded(img, pad);
  if (pad === 0) return out;
  const mask = shapeMask(img, pad);
  dropIslands(mask, out.width, s.minArea * scale * scale);
  const dist = distanceSquared(mask, out.width, out.height);
  const colour = parseHex(s.colour);
  const reach = pad * pad;
  const { data } = out;
  for (let k = 0; k < dist.length; k++) {
    if ((dist[k] as number) > reach) continue;
    // The art over the outline colour: alpha becomes solid, colour blends by the art's alpha.
    const keep = (data[k * 4 + 3] as number) / 255;
    for (let c = 0; c < 3; c++) {
      data[k * 4 + c] = (data[k * 4 + c] as number) * keep + (colour[c] as number) * (1 - keep);
    }
    data[k * 4 + 3] = 255;
  }
  return out;
}

/** The image in the middle of a clear grid `pad` larger on every side. */
function padded(img: Rgba, pad: number): Rgba {
  const W = img.width + 2 * pad;
  const data = new Uint8ClampedArray(W * (img.height + 2 * pad) * 4);
  for (let y = 0; y < img.height; y++) {
    const from = y * img.width * 4;
    data.set(img.data.subarray(from, from + img.width * 4), ((y + pad) * W + pad) * 4);
  }
  return { width: W, height: img.height + 2 * pad, data };
}
