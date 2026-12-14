/**
 * Upscale 2x: bicubic (Keys, a = -0.5) on premultiplied colour. Each output pixel samples the
 * source at its own centre, `(i + 0.5) / 2 - 0.5`, so the result neither shifts nor mirrors
 * unevenly. Colour is weighted by alpha before it is blended and divided back after, so the
 * black of clear pixels never greys a new edge. The source is read a row at a time: the work
 * holds four widened rows, never a second full-size buffer of floats.
 */
import type { Rgba } from '@/photo/types';

/** The Keys cubic kernel at distance t. */
function kernel(t: number): number {
  const a = Math.abs(t);
  if (a <= 1) return 1.5 * a ** 3 - 2.5 * a ** 2 + 1;
  if (a < 2) return -0.5 * a ** 3 + 2.5 * a ** 2 - 4 * a + 2;
  return 0;
}

/** The 4 tap weights for a sample `f` past the second tap. */
const weightsAt = (f: number): readonly number[] => [
  kernel(1 + f),
  kernel(f),
  kernel(1 - f),
  kernel(2 - f),
];

/** Even output pixels sample 0.75 past a source pixel, odd ones 0.25 past it. */
const EVEN = weightsAt(0.75);
const ODD = weightsAt(0.25);

/** The first of the 4 source taps of output pixel i, and their weights. */
function taps(i: number): [number, readonly number[]] {
  const m = i >> 1;
  return i % 2 === 0 ? [m - 2, EVEN] : [m - 1, ODD];
}

const clampTo = (v: number, n: number): number => (v < 0 ? 0 : v >= n ? n - 1 : v);

/** One source row widened to twice its width, as premultiplied r, g, b and alpha floats. */
function widenRow(src: Rgba, y: number): Float32Array {
  const { width, data } = src;
  const out = new Float32Array(width * 8);
  for (let x = 0; x < width * 2; x++) {
    const [first, w] = taps(x);
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let k = 0; k < 4; k++) {
      const i = (y * width + clampTo(first + k, width)) * 4;
      const wa = (w[k] as number) * (data[i + 3] as number);
      r += wa * (data[i] as number);
      g += wa * (data[i + 1] as number);
      b += wa * (data[i + 2] as number);
      a += wa;
    }
    out[x * 4] = r;
    out[x * 4 + 1] = g;
    out[x * 4 + 2] = b;
    out[x * 4 + 3] = a;
  }
  return out;
}

/** The widened rows, kept while the output rows still need them. */
function rowCache(src: Rgba) {
  const rows = new Map<number, Float32Array>();
  return (y: number, oldestNeeded: number): Float32Array => {
    for (const key of rows.keys()) if (key < oldestNeeded) rows.delete(key);
    let row = rows.get(y);
    if (!row) {
      row = widenRow(src, y);
      rows.set(y, row);
    }
    return row;
  };
}

/** Writes one output pixel from its premultiplied sums: colour divided back by alpha. */
function put(out: Uint8ClampedArray, at: number, sums: Float32Array): void {
  const alpha = sums[3] as number;
  if (alpha < 0.5) return;
  out[at] = (sums[0] as number) / alpha;
  out[at + 1] = (sums[1] as number) / alpha;
  out[at + 2] = (sums[2] as number) / alpha;
  out[at + 3] = alpha;
}

/** The image at twice the width and height. */
export function upscale2x(src: Rgba): Rgba {
  const W = src.width * 2;
  const H = src.height * 2;
  const out = new Uint8ClampedArray(W * H * 4);
  const rowAt = rowCache(src);
  const sums = new Float32Array(4);
  for (let y = 0; y < H; y++) {
    const [first, w] = taps(y);
    const rows = [0, 1, 2, 3].map((k) => rowAt(clampTo(first + k, src.height), first));
    for (let x = 0; x < W; x++) {
      sums.fill(0);
      for (let k = 0; k < 4; k++) {
        const row = rows[k] as Float32Array;
        const wk = w[k] as number;
        for (let c = 0; c < 4; c++) sums[c] = (sums[c] as number) + wk * (row[x * 4 + c] as number);
      }
      put(out, (y * W + x) * 4, sums);
    }
  }
  return { width: W, height: H, data: out };
}
