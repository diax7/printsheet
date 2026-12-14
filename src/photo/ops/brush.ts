/**
 * The Erase / Restore brush and Tap area. A stroke is kept as its points in root-original
 * pixels, so it stays on the same part of the photo whatever crop or turn comes before it, and
 * replays at any preview scale. Strokes are hard-edged: a covered pixel is erased or restored
 * whole, so the brush never adds soft pixels, which print badly.
 */
import { apply, type Frame, type Point } from '@/photo/frame';
import { distanceFrom } from '@/photo/colour';
import { scanFill } from '@/photo/ops/fill';
import type { Rgba } from '@/photo/types';

export interface BrushSettings {
  mode: 'erase' | 'restore';
  /** In root-original pixels. */
  radius: number;
  /** Flat x, y pairs in root-original pixels. */
  points: number[];
}

export interface AreaSettings {
  /** The tapped pixel, in root-original pixels. */
  x: number;
  y: number;
  /** The tapped colour, as the preview showed it. */
  colour: string;
  /** Lab distance from `colour`, 0 to 100. */
  tolerance: number;
  /**
   * The tapped preview pixel's footprint, in root pixels: full size looks for the seed across
   * all of it, since the preview pixel was an average of the pixels under it.
   */
  reach: number;
}

export const MAX_BRUSH_RADIUS = 2000;
export const MAX_STROKE_POINTS = 4000;
export const MIN_BRUSH_RADIUS = 0.7;

/**
 * Replay visits every pixel in each stroke segment's box, so the strokes of one edit may cost
 * at most this many times the photo's area (and at least `MIN_STROKE_WORK` pixels). A real
 * stroke costs about 18 × radius × length; this allows dozens of strokes across the whole photo
 * at a large size, and refuses a crafted file that would take minutes to open.
 */
const STROKE_WORK_PER_AREA = 64;
const MIN_STROKE_WORK = 16_000_000;

/** The pixels replay visits for one stroke at full size: each segment's box. */
function strokeWork(radius: number, points: readonly number[]): number {
  const d = 2 * radius + 1;
  let work = 0;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const dx = Math.abs((points[i + 2] ?? points[i] ?? 0) - (points[i] ?? 0));
    const dy = Math.abs((points[i + 3] ?? points[i + 1] ?? 0) - (points[i + 1] ?? 0));
    work += (dx + d) * (dy + d);
  }
  return work;
}

/** Whether the strokes of a recipe fit the replay budget for a root of `w` × `h` pixels. */
export function strokesFit(
  steps: ReadonlyArray<{ tool: string; radius?: number; points?: readonly number[] }>,
  w: number,
  h: number,
): boolean {
  const budget = Math.max(MIN_STROKE_WORK, STROKE_WORK_PER_AREA * w * h);
  let work = 0;
  for (const step of steps) {
    if (step.radius !== undefined && step.points) work += strokeWork(step.radius, step.points);
    if (work > budget) return false;
  }
  return true;
}
export const MAX_AREA_REACH = 64;

/** Where a root-original point lands in an image showing `frame` at `scale`. */
export function toImagePoint(img: Rgba, frame: Frame, scale: number, p: Point): Point {
  const { region, orientation } = frame;
  const v = apply(orientation, {
    x: p.x - (region.x + region.w / 2),
    y: p.y - (region.y + region.h / 2),
  });
  return { x: img.width / 2 + v.x * scale, y: img.height / 2 + v.y * scale };
}

/** Squared distance from (px, py) to the segment a to b. */
function segmentDistance2(px: number, py: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / length2)) : 0;
  const ex = px - (a.x + t * dx);
  const ey = py - (a.y + t * dy);
  return ex * ex + ey * ey;
}

/** A box of whole pixels, inclusive, inside the image. */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The pixels within `r` of any of `points`, inside 0 to w - 1 and 0 to h - 1; null for none. */
function boxAround(w: number, h: number, points: readonly Point[], r: number): Box | null {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const box = {
    x0: Math.max(0, Math.floor(Math.min(...xs) - r)),
    y0: Math.max(0, Math.floor(Math.min(...ys) - r)),
    x1: Math.min(w - 1, Math.ceil(Math.max(...xs) + r)),
    y1: Math.min(h - 1, Math.ceil(Math.max(...ys) + r)),
  };
  return box.x0 > box.x1 || box.y0 > box.y1 ? null : box;
}

/**
 * Marks in `hit` (one byte per pixel of `box`) each pixel whose centre lies within `r` of the
 * segment a to b.
 */
function markSegment(hit: Uint8Array, box: Box, a: Point, b: Point, r: number): void {
  // The segment's own box lies inside the stroke's, which lies inside the image.
  const inner = boxAround(box.x1 + 1, box.y1 + 1, [a, b], r);
  if (!inner) return;
  const bw = box.x1 - box.x0 + 1;
  const r2 = r * r;
  for (let y = inner.y0; y <= inner.y1; y++) {
    for (let x = inner.x0; x <= inner.x1; x++) {
      if (segmentDistance2(x + 0.5, y + 0.5, a, b) <= r2) hit[(y - box.y0) * bw + x - box.x0] = 1;
    }
  }
}

/** The stroke's points in the image, in order. */
function strokeIn(img: Rgba, frame: Frame, scale: number, points: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    out.push(
      toImagePoint(img, frame, scale, { x: points[i] as number, y: points[i + 1] as number }),
    );
  }
  return out;
}

/**
 * Every pixel the stroke covers, once each, in index order. The work and the memory follow the
 * stroke's own box, never the whole image, so many small strokes stay cheap on a large photo.
 */
function coveredPixels(img: Rgba, s: BrushSettings, at: { frame: Frame; scale: number }): number[] {
  const points = strokeIn(img, at.frame, at.scale, s.points);
  const r = Math.max(Math.SQRT1_2, s.radius * at.scale);
  const box = points.length ? boxAround(img.width, img.height, points, r) : null;
  if (!box) return [];
  const bw = box.x1 - box.x0 + 1;
  const hit = new Uint8Array(bw * (box.y1 - box.y0 + 1));
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as Point;
    markSegment(hit, box, a, points[i + 1] ?? a, r);
  }
  const out: number[] = [];
  for (let k = 0; k < hit.length; k++) {
    if (hit[k]) out.push((box.y0 + Math.floor(k / bw)) * img.width + box.x0 + (k % bw));
  }
  return out;
}

/**
 * Erases or restores along the stroke, in place. Restore asks `plain` for the covered pixels as
 * they are with only crop, turn and adjust applied up to this step. The radius never drops
 * under half a pixel's diagonal, so a stroke always covers at least one pixel, even on a small
 * preview.
 */
export function applyBrush(
  img: Rgba,
  s: BrushSettings,
  at: { frame: Frame; scale: number },
  plain: (ks: readonly number[]) => Uint8ClampedArray,
): void {
  const ks = coveredPixels(img, s, at);
  const { data } = img;
  if (s.mode === 'erase') {
    for (const k of ks) data.fill(0, k * 4, k * 4 + 4);
    return;
  }
  const back = plain(ks);
  ks.forEach((k, n) => data.set(back.subarray(n * 4, n * 4 + 4), k * 4));
}

/** Whether pixel `k` is inked and within the tolerance of the tapped colour. */
function nearTest(img: Rgba, s: AreaSettings): (k: number) => boolean {
  const { data } = img;
  const distance = distanceFrom(s.colour);
  return (k) =>
    data[k * 4 + 3] !== 0 &&
    distance(data[k * 4] as number, data[k * 4 + 1] as number, data[k * 4 + 2] as number) <=
      s.tolerance;
}

/**
 * The pixel to fill from: the nearest one to (px, py), within `reach` pixels, that passes `near`.
 * The preview's pixel is an average of the full-size pixels under it, so the exact pixel may
 * differ; looking a little around keeps both fills on the same region.
 */
function findSeed(img: Rgba, p: Point, reach: number, near: (k: number) => boolean): number | null {
  const { width: w, height: h } = img;
  let best: number | null = null;
  let bestDistance = Infinity;
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  for (let y = Math.max(0, cy - reach); y <= Math.min(h - 1, cy + reach); y++) {
    for (let x = Math.max(0, cx - reach); x <= Math.min(w - 1, cx + reach); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < bestDistance && near(y * w + x)) {
        best = y * w + x;
        bestDistance = d;
      }
    }
  }
  return best;
}

/**
 * Tap area, in place: the pixels connected (4-connected) to the seed whose colour is within the
 * tolerance of the tapped colour become transparent. With no such pixel near the tap, nothing.
 */
export function applyArea(img: Rgba, s: AreaSettings, at: { frame: Frame; scale: number }): void {
  const { width: w, height: h, data } = img;
  const near = nearTest(img, s);
  const p = toImagePoint(img, at.frame, at.scale, { x: s.x, y: s.y });
  const seed = findSeed(img, p, Math.max(1, Math.ceil(s.reach * at.scale)), near);
  if (seed === null) return;
  const taken = scanFill([seed], near, w, h);
  for (let k = 0; k < taken.length; k++) if (taken[k]) data.fill(0, k * 4, k * 4 + 4);
}

/** Distance from p to the segment a to b. */
function pointToSegment(p: Point, a: Point, b: Point): number {
  return Math.sqrt(segmentDistance2(p.x, p.y, a, b));
}

/**
 * The stroke with the points that change its path by less than `tolerance` dropped
 * (Ramer-Douglas-Peucker). The first and last points always stay.
 */
export function simplifyStroke(points: readonly Point[], tolerance: number): Point[] {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const spans: Array<[number, number]> = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop() as [number, number];
    let far = -1;
    let farthest = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = pointToSegment(points[i] as Point, points[from] as Point, points[to] as Point);
      if (d > farthest) {
        far = i;
        farthest = d;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    spans.push([from, far], [far, to]);
  }
  return points.filter((_, i) => keep[i]);
}
