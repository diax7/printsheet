/**
 * The geometry of a recipe, without touching pixels: which part of the root original the result
 * shows (`region`, in root pixels) and how it is turned and mirrored (`orientation`). Replay and
 * Done both walk the steps through here, so the pixels and the frame can never disagree.
 */
import { MAX_IMPORT_AREA, MAX_IMPORT_SIDE } from '@/image/limits';
import type { EditStep, PixelRect } from '@/photo/types';

/**
 * One of the eight quarter-turn and mirror combinations, as the matrix [a, b, c, d] that maps a
 * point (u, v), measured from the region's centre, to (a·u + b·v, c·u + d·v) from the image's
 * centre. Entries are 0, 1 or -1; y points down.
 */
export type Orientation = readonly [number, number, number, number];

export interface Frame {
  region: PixelRect;
  orientation: Orientation;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

/** A crop that keeps no part of the image left by the steps before it. */
export class EmptyCropError extends Error {
  constructor() {
    super('This crop leaves nothing.');
    this.name = 'EmptyCropError';
  }
}

const IDENTITY: Orientation = [1, 0, 0, 1];
const QUARTER: Orientation = [0, -1, 1, 0];
const MIRROR_X: Orientation = [-1, 0, 0, 1];
const MIRROR_Y: Orientation = [1, 0, 0, -1];

/** p · q: q first, then p. */
export function multiply(p: Orientation, q: Orientation): Orientation {
  return [
    p[0] * q[0] + p[1] * q[2],
    p[0] * q[1] + p[1] * q[3],
    p[2] * q[0] + p[3] * q[2],
    p[2] * q[1] + p[3] * q[3],
  ];
}

/** The inverse of an orientation is its transpose. */
export function invert(o: Orientation): Orientation {
  return [o[0], o[2], o[1], o[3]];
}

export function apply(o: Orientation, p: Point): Point {
  return { x: o[0] * p.x + o[1] * p.y, y: o[2] * p.x + o[3] * p.y };
}

/** A turn step's own matrix: the quarter turns clockwise, then the mirrors. */
export function turnMatrix(step: Extract<EditStep, { tool: 'turn' }>): Orientation {
  let m = IDENTITY;
  for (let i = 0; i < step.quarter; i++) m = multiply(QUARTER, m);
  if (step.flipX) m = multiply(MIRROR_X, m);
  if (step.flipY) m = multiply(MIRROR_Y, m);
  return m;
}

/** True when the orientation swaps width and height. */
export function swapsAxes(o: Orientation): boolean {
  return o[0] === 0;
}

export function startFrame(root: Size): Frame {
  return { region: { x: 0, y: 0, w: root.w, h: root.h }, orientation: IDENTITY };
}

/** The frame after one more step (pixel steps leave it as it is). */
export function stepFrame(frame: Frame, step: EditStep): Frame {
  if (step.tool === 'turn') {
    return { ...frame, orientation: multiply(turnMatrix(step), frame.orientation) };
  }
  if (step.tool === 'outline') {
    // The outline grows the region on every side, past the root's edge if need be.
    const { x, y, w, h } = frame.region;
    const d = step.width;
    return { ...frame, region: { x: x - d, y: y - d, w: w + 2 * d, h: h + 2 * d } };
  }
  if (step.tool !== 'crop') return frame;
  const { region } = frame;
  const x0 = Math.max(region.x, step.rect.x);
  const y0 = Math.max(region.y, step.rect.y);
  const x1 = Math.min(region.x + region.w, step.rect.x + step.rect.w);
  const y1 = Math.min(region.y + region.h, step.rect.y + step.rect.h);
  if (x1 <= x0 || y1 <= y0) throw new EmptyCropError();
  return { ...frame, region: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

export function frameAt(steps: readonly EditStep[], upTo: number, root: Size): Frame {
  let frame = startFrame(root);
  for (const step of steps.slice(0, upTo)) frame = stepFrame(frame, step);
  return frame;
}

/** The frame's size in root pixels, as the image shows it (turned). */
export function frameSize(frame: Frame): Size {
  const { w, h } = frame.region;
  return swapsAxes(frame.orientation) ? { w: h, h: w } : { w, h };
}

/** Why an image of `size` cannot be made (past the side or area limit), or null. */
export function sizeProblem(size: Size): string | null {
  const { w, h } = size;
  if (w <= MAX_IMPORT_SIDE && h <= MAX_IMPORT_SIDE && w * h <= MAX_IMPORT_AREA) return null;
  const mp = MAX_IMPORT_AREA / 1_000_000;
  return `Too large: ${w} × ${h} px. The most is ${MAX_IMPORT_SIDE} px a side and ${mp} MP.`;
}

/**
 * Why the edit would make an image past the limits, or null: at an outline (it grows the image,
 * and a crop after it does not undo the memory it took), or at the end, times the upscale.
 */
export function recipeProblem(steps: readonly EditStep[], root: Size, upscale = 1): string | null {
  let frame = startFrame(root);
  for (const step of steps) {
    frame = stepFrame(frame, step);
    const problem = step.tool === 'outline' ? sizeProblem(frameSize(frame)) : null;
    if (problem) return problem;
  }
  const { w, h } = frameSize(frame);
  return upscale === 1 ? null : sizeProblem({ w: w * upscale, h: h * upscale });
}

/**
 * Where a recipe's result sits in the root original, and its size, without replaying pixels.
 * With an upscale, the result has `upscale` pixels per root pixel.
 */
export function resultFrame(
  steps: readonly EditStep[],
  root: Size,
  upscale = 1,
): Frame & { centre: Point; scale: number; size: Size } {
  const frame = frameAt(steps, steps.length, root);
  const { region } = frame;
  const { w, h } = frameSize(frame);
  return {
    ...frame,
    centre: { x: region.x + region.w / 2, y: region.y + region.h / 2 },
    scale: upscale,
    size: { w: w * upscale, h: h * upscale },
  };
}

/** A point on the image after `upTo` steps, in root-original pixels. */
export function mapToRoot(steps: readonly EditStep[], upTo: number, p: Point, root: Size): Point {
  const frame = frameAt(steps, upTo, root);
  const size = frameSize(frame);
  const u = apply(invert(frame.orientation), { x: p.x - size.w / 2, y: p.y - size.h / 2 });
  const { region } = frame;
  return { x: region.x + region.w / 2 + u.x, y: region.y + region.h / 2 + u.y };
}

/** A root-original point, on the image after `upTo` steps. */
export function mapFromRoot(steps: readonly EditStep[], upTo: number, p: Point, root: Size): Point {
  const frame = frameAt(steps, upTo, root);
  const size = frameSize(frame);
  const { region } = frame;
  const q = apply(frame.orientation, {
    x: p.x - region.x - region.w / 2,
    y: p.y - region.y - region.h / 2,
  });
  return { x: q.x + size.w / 2, y: q.y + size.h / 2 };
}
