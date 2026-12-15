/**
 * Edges: shrinks the art by whole pixels (a choke, so no halo of the old background prints),
 * removes the fringe, the light or dark rim a removed background leaves in the edge pixels'
 * colour, by giving each edge pixel the colour of the solid art beside it, and rounds the
 * image's corners, up to a pill (a circle on a square image).
 */
import type { Rgba } from '@/photo/types';

export interface EdgeSettings {
  /** Pixels taken off the outline at full size: 0, 1 or 2. */
  shrink: 0 | 1 | 2;
  fringe: boolean;
  /** Corner radius in pixels at full size; absent or 0 keeps hard corners. */
  round?: number;
}

const inked = (data: Uint8ClampedArray, k: number): boolean => (data[k * 4 + 3] as number) > 0;

/** Whether inked pixel (x, y) has a clear pixel (or the image's edge) beside it. */
function onOutline(img: Rgba, x: number, y: number): boolean {
  const { width: w, height: h, data } = img;
  const k = y * w + x;
  if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return true;
  return !inked(data, k - 1) || !inked(data, k + 1) || !inked(data, k - w) || !inked(data, k + w);
}

/** The inked pixels on the outline, by index. */
function outline(img: Rgba): number[] {
  const { width: w, height: h, data } = img;
  const out: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (inked(data, y * w + x) && onOutline(img, x, y)) out.push(y * w + x);
    }
  }
  return out;
}

/** The mean colour of the solid pixels around pixel k, or null when it has none. */
function solidAround(img: Rgba, k: number): [number, number, number] | null {
  const { width: w, height: h, data } = img;
  const x = k % w;
  const y = Math.floor(k / w);
  const sum = [0, 0, 0];
  let count = 0;
  for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
    for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
      const n = (ny * w + nx) * 4;
      if (data[n + 3] !== 255 || onOutline(img, nx, ny)) continue;
      for (let c = 0; c < 3; c++) sum[c] = (sum[c] as number) + (data[n + c] as number);
      count++;
    }
  }
  return count ? (sum.map((v) => v / count) as [number, number, number]) : null;
}

/**
 * Takes `rings` outline rings off. On a shrunk preview a ring is a fraction of a pixel: whole
 * rings go, and the last one fades by its fraction, so 1 px and 2 px look different there too.
 * At full size it is exact.
 */
function shrinkBy(img: Rgba, rings: number): number {
  const { data } = img;
  let changed = 0;
  for (let r = 0; r < Math.floor(rings); r++) {
    const ring = outline(img);
    for (const k of ring) data.fill(0, k * 4, k * 4 + 4);
    changed += ring.length;
  }
  const part = rings - Math.floor(rings);
  if (part <= 0) return changed;
  const ring = outline(img);
  for (const k of ring) data[k * 4 + 3] = (data[k * 4 + 3] as number) * (1 - part);
  return changed + ring.length;
}

/** Whether pixel k already has this colour, as the byte array would store it. */
const sameColour = (data: Uint8ClampedArray, k: number, colour: readonly number[]): boolean => {
  // The byte array rounds halves to even, unlike Math.round.
  const stored = Uint8ClampedArray.from(colour);
  return stored.every((v, c) => v === data[k * 4 + c]);
};

/**
 * Shrinks and cleans the edges in place; `scale` is pixels per full-size pixel. Returns how
 * many pixels it changed, so Fix for print can tell whether the fringe fix does anything.
 */
export function applyEdges(img: Rgba, s: EdgeSettings, scale = 1): number {
  const inset = s.shrink * scale;
  let changed = shrinkBy(img, inset);
  if (s.fringe) changed += removeFringe(img);
  // Last, so the curve keeps its soft edge: a shrink after it would cut it back to hard pixels.
  // Inside the shrunk box: on a photo the shrink cleared the border ring, and a curve measured
  // from the full box would meet that ring in a flat spot on every side.
  return changed + roundCorners(img, (s.round ?? 0) * scale, inset);
}

/** Gives each outline pixel the colour of the solid art beside it; returns the pixels changed. */
function removeFringe(img: Rgba): number {
  const { data } = img;
  let changed = 0;
  const colours = outline(img).map((k) => [k, solidAround(img, k)] as const);
  for (const [k, colour] of colours) {
    if (!colour || sameColour(data, k, colour)) continue;
    data.set(colour, k * 4);
    changed++;
  }
  return changed;
}

/**
 * Clears the corners of the image's box, less `inset` on every side, outside circles of
 * `radius` pixels (at most half the box's shorter side, a pill; a circle on a square), with a
 * one-pixel soft edge on the curve. Only the four corner boxes are read. Returns the pixels
 * changed.
 */
function roundCorners(img: Rgba, radius: number, inset: number): number {
  const { width: w, height: h, data } = img;
  const r = Math.min(radius, w / 2 - inset, h / 2 - inset);
  if (r <= 0) return 0;
  const columns = cornerColumns(w, Math.ceil(r + inset));
  let changed = 0;
  for (let y = 0; y < h; y++) {
    // Distance from the pixel's centre to the corner circle's centre, along each axis.
    const dy = Math.max(0, r - Math.min(y + 0.5, h - y - 0.5) + inset);
    if (dy === 0) continue;
    for (const x of columns) {
      const dx = Math.max(0, r - Math.min(x + 0.5, w - x - 0.5) + inset);
      const keep = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5));
      const a = (y * w + x) * 4 + 3;
      const next = Math.round((data[a] as number) * keep);
      if (next === data[a]) continue;
      data[a] = next;
      changed++;
    }
  }
  return changed;
}

/** The columns of the left and right corner boxes, each once. */
function cornerColumns(w: number, box: number): number[] {
  const columns = new Set<number>();
  for (let x = 0; x < Math.min(box, w); x++) {
    columns.add(x);
    columns.add(w - 1 - x);
  }
  return [...columns];
}
