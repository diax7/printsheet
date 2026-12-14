/**
 * Background removal by colour. The colour is usually found on the image's border; every pixel
 * within the tolerance of it (Lab distance) is removed, either only where it touches the border
 * ("from edges", so a white eye inside a logo stays) or everywhere. A soft edge then takes the
 * background colour out of the rim pixels, so no light or dark fringe is left around the art.
 */
import { distanceFrom, parseHex, toHex } from '@/photo/colour';
import type { Rgba } from '@/photo/types';

export interface BackgroundSettings {
  /** "#rrggbb". */
  colour: string;
  /** Lab distance from the colour that still counts as background, 0 to 100. */
  tolerance: number;
  mode: 'edges' | 'everywhere';
  soft: boolean;
}

/** Border pixels this close to the most common border colour count as that colour. */
const BORDER_MATCH = 10;
/** The share of the border that must be one colour for it to be a background. */
export const BORDER_SHARE = 0.9;
/** The soft edge's width in pixels at full size. */
const SOFT_RING_PX = 2;

/** The pixels of the outer ring, by index. */
function borderIndices(w: number, h: number): number[] {
  const out: number[] = [];
  for (let x = 0; x < w; x++) out.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) out.push(y * w, y * w + w - 1);
  return out;
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** What the Background tool opens with, and what removal after upload uses. */
export const BACKGROUND_DEFAULTS = { tolerance: 20, mode: 'edges', soft: true } as const;

/**
 * The colour of the image's border when at least `BORDER_SHARE` of it is one opaque colour
 * (a plain background), with that share; null for a photo, a gradient or a transparent border.
 */
export function detectBorderColour(img: Rgba): { colour: string; share: number } | null {
  const { width: w, height: h, data } = img;
  const ring = borderIndices(w, h);
  const opaque = ring.filter((k) => (data[k * 4 + 3] as number) >= 128);
  if (opaque.length < ring.length * BORDER_SHARE) return null;
  const channel = (c: number): number => median(opaque.map((k) => data[k * 4 + c] as number));
  const distance = distanceFrom(toHex(channel(0), channel(1), channel(2)));
  const sum = [0, 0, 0];
  let matched = 0;
  for (const k of opaque) {
    const [r, g, b] = [data[k * 4] as number, data[k * 4 + 1] as number, data[k * 4 + 2] as number];
    if (distance(r, g, b) > BORDER_MATCH) continue;
    matched++;
    sum[0] = (sum[0] as number) + r;
    sum[1] = (sum[1] as number) + g;
    sum[2] = (sum[2] as number) + b;
  }
  const share = matched / ring.length;
  if (share < BORDER_SHARE) return null;
  const [r, g, b] = sum.map((v) => v / matched) as [number, number, number];
  return { colour: toHex(r, g, b), share };
}

/** 1 where a pixel is clear already or within the tolerance of the colour. */
function nearMask(img: Rgba, s: BackgroundSettings): Uint8Array {
  const { data } = img;
  const n = img.width * img.height;
  const distance = distanceFrom(s.colour);
  const near = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const i = k * 4;
    near[k] =
      data[i + 3] === 0 ||
      distance(data[i] as number, data[i + 1] as number, data[i + 2] as number) <= s.tolerance
        ? 1
        : 0;
  }
  return near;
}

/** Pushes one seed for each run of fillable pixels in row `y` between `l` and `r`. */
function seedRow(
  stack: number[],
  near: Uint8Array,
  out: Uint8Array,
  row: number,
  l: number,
  r: number,
) {
  let inRun = false;
  for (let x = l; x <= r; x++) {
    const k = row + x;
    const open = near[k] === 1 && out[k] === 0;
    if (open && !inRun) stack.push(k);
    inRun = open;
  }
}

/** The run of fillable pixels in a row around column `x`, as its first and last column. */
function runAround(
  near: Uint8Array,
  out: Uint8Array,
  row: number,
  x: number,
  w: number,
): [number, number] {
  const fillable = (c: number): boolean => near[row + c] === 1 && out[row + c] === 0;
  let l = x;
  let r = x;
  while (l > 0 && fillable(l - 1)) l--;
  while (r < w - 1 && fillable(r + 1)) r++;
  return [l, r];
}

/** The near pixels connected to the border (4-connected), by scanline fill. */
export function fillFromBorder(near: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const stack = borderIndices(w, h).filter((k) => near[k] === 1);
  while (stack.length) {
    const k = stack.pop() as number;
    if (out[k]) continue;
    const y = Math.floor(k / w);
    const row = y * w;
    const [l, r] = runAround(near, out, row, k - row, w);
    out.fill(1, row + l, row + r + 1);
    if (y > 0) seedRow(stack, near, out, row - w, l, r);
    if (y < h - 1) seedRow(stack, near, out, row + w, l, r);
  }
  return out;
}

/** Whether removed pixel (x, y) has a kept pixel beside it. */
function onBoundary(removed: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  const k = y * w + x;
  return (
    (x > 0 && !removed[k - 1]) ||
    (x < w - 1 && !removed[k + 1]) ||
    (y > 0 && !removed[k - w]) ||
    (y < h - 1 && !removed[k + w])
  );
}

/** At or above this share of art (see `artShare`), a pixel is solid art, never a blend. */
const SOLID_SHARE = 0.98;

/** How much of a pixel is art rather than the background colour, 0 to 1 (colour to alpha). */
function artShare(data: Uint8ClampedArray, i: number, bg: readonly number[]): number {
  let share = 0;
  for (let c = 0; c < 3; c++) {
    const v = data[i + c] as number;
    const b = bg[c] as number;
    share = Math.max(share, v > b ? (v - b) / (255 - b) : v < b ? (b - v) / b : 0);
  }
  return share;
}

/**
 * The 4 edge neighbours of pixel `k` that are inside the image. Not the diagonals: the fill is
 * 4-connected, and a diagonal step would slip between the corner-touching pixels of a 1 px
 * diagonal outline into the white it encloses.
 */
function neighbours(k: number, w: number, h: number): number[] {
  const x = k % w;
  const out: number[] = [];
  if (x > 0) out.push(k - 1);
  if (x < w - 1) out.push(k + 1);
  if (k >= w) out.push(k - w);
  if (k < w * (h - 1)) out.push(k + w);
  return out;
}

/**
 * 1 for the kept pixels the soft edge cleans: blends of art and background reached from the
 * removed area in at most `radius` steps, never through solid art. So a thin outline stops it,
 * and the white inside an outlined shape stays. An anti-aliased hairline thinner than about a
 * pixel has no solid pixel, so the walk can cross it: that is the cost of colour to alpha at a
 * two-pixel reach.
 */
function rimOf(img: Rgba, removed: Uint8Array, bg: readonly number[], radius: number): Uint8Array {
  const { width: w, height: h, data } = img;
  const rim = new Uint8Array(w * h);
  let frontier: number[] = [];
  for (let k = 0; k < w * h; k++) {
    if (removed[k] && onBoundary(removed, w, h, k % w, Math.floor(k / w))) frontier.push(k);
  }
  // One step further each time, through blends only: solid art is never entered.
  const open = (n: number): boolean =>
    !removed[n] && !rim[n] && artShare(data, n * 4, bg) < SOLID_SHARE;
  for (let step = 0; step < radius && frontier.length; step++) {
    const next: number[] = [];
    for (const n of frontier.flatMap((k) => neighbours(k, w, h))) {
      if (!open(n)) continue;
      rim[n] = 1;
      next.push(n);
    }
    frontier = next;
  }
  return rim;
}

/**
 * Takes colour `bg` out of one pixel (colour to alpha): the pixel is read as the art over the
 * background, and keeps only the art, at the alpha that mixes back to what it was. A solid
 * mid-tone in the rim cannot be told from a blend, so it softens too: the rim is kept narrow.
 */
export function unmix(data: Uint8ClampedArray, i: number, bg: readonly number[]): void {
  const alpha = artShare(data, i, bg);
  if (alpha <= 0) {
    data.fill(0, i, i + 4);
    return;
  }
  for (let c = 0; c < 3; c++) {
    const b = bg[c] as number;
    data[i + c] = b + ((data[i + c] as number) - b) / alpha;
  }
  data[i + 3] = (data[i + 3] as number) * alpha;
}

/**
 * Removes the background in place. `scale` is the image's pixels per full-size pixel, so the
 * soft edge is as wide on the preview as on the finished image.
 */
export function applyBackground(img: Rgba, s: BackgroundSettings, scale = 1): void {
  const { width: w, height: h, data } = img;
  const near = nearMask(img, s);
  const removed = s.mode === 'everywhere' ? near : fillFromBorder(near, w, h);
  const bg = parseHex(s.colour);
  const rim = s.soft
    ? rimOf(img, removed, bg, Math.max(1, Math.round(SOFT_RING_PX * scale)))
    : null;
  for (let k = 0; k < w * h; k++) {
    if (removed[k]) data.fill(0, k * 4, k * 4 + 4);
    else if (rim?.[k]) unmix(data, k * 4, bg);
  }
}
