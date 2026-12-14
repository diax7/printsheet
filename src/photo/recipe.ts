/**
 * Replays a recipe on the root original's pixels. Replay copies the root once and owns that
 * copy: steps that keep the size change it in place, crops and quarter turns make a new buffer.
 * At 36 MP every extra copy costs 144 MB, so nothing else is copied.
 */
import { apply, startFrame, stepFrame, turnMatrix, type Frame } from '@/photo/frame';
import { applyAdjust, type AdjustStep } from '@/photo/ops/adjust';
import { applyBackground } from '@/photo/ops/background';
import { applyArea, applyBrush } from '@/photo/ops/brush';
import { applyEdges } from '@/photo/ops/edges';
import { applyKnockout } from '@/photo/ops/knockout';
import { applySpecks } from '@/photo/ops/specks';
import { applyTransparency } from '@/photo/ops/transparency';
import { cropPixels, orient, orientSource } from '@/photo/ops/geometry';
import {
  PIXEL_TOOLS,
  type EditStep,
  type PixelRect,
  type PixelStep,
  type Rgba,
  type StepResult,
} from '@/photo/types';

const clamp = (v: number, max: number): number => Math.min(max, Math.max(0, Math.round(v)));

/**
 * The pixels a crop keeps, on an image that shows `before` at `scale` image pixels per root
 * pixel: the kept region's corners, measured from the region's centre, turned like the image.
 */
function cropBox(img: Rgba, before: Frame, kept: PixelRect, scale: number): PixelRect {
  const cx = before.region.x + before.region.w / 2;
  const cy = before.region.y + before.region.h / 2;
  const a = apply(before.orientation, { x: kept.x - cx, y: kept.y - cy });
  const b = apply(before.orientation, { x: kept.x + kept.w - cx, y: kept.y + kept.h - cy });
  const x0 = clamp(img.width / 2 + Math.min(a.x, b.x) * scale, img.width - 1);
  const y0 = clamp(img.height / 2 + Math.min(a.y, b.y) * scale, img.height - 1);
  const x1 = clamp(img.width / 2 + Math.max(a.x, b.x) * scale, img.width);
  const y1 = clamp(img.height / 2 + Math.max(a.y, b.y) * scale, img.height);
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

/**
 * Replay's state: the image, where it sits in the root original, and what restore needs to
 * rebuild a pixel without a second copy: where each image pixel came from in the root copy
 * (crops and turns move pixels exactly) and the Adjust runs so far, in order.
 */
interface Track {
  image: Rgba;
  frame: Frame;
  scale: number;
  root: Rgba;
  toRoot: (x: number, y: number) => [number, number];
  adjusts: AdjustStep[][];
}

/**
 * The pixels `ks` (indices in the image) as they are with only crop, turn and adjust applied:
 * read from the root copy, then the Adjust runs replayed on just those pixels.
 */
function plainPixels(t: Track, ks: readonly number[]): Uint8ClampedArray {
  const strip: Rgba = { width: ks.length, height: 1, data: new Uint8ClampedArray(ks.length * 4) };
  const { width } = t.image;
  ks.forEach((k, n) => {
    const [x, y] = t.toRoot(k % width, Math.floor(k / width));
    const from = (y * t.root.width + x) * 4;
    strip.data.set(t.root.data.subarray(from, from + 4), n * 4);
  });
  for (const run of t.adjusts) applyAdjust(strip, run);
  return strip.data;
}

/** A clean-up step, in place. */
function applyPixelStep(t: Track, step: PixelStep): void {
  const { image, scale } = t;
  if (step.tool === 'background') applyBackground(image, step, scale);
  else if (step.tool === 'edges') applyEdges(image, step, scale);
  else if (step.tool === 'knockout') applyKnockout(image, step);
  else if (step.tool === 'transparency') applyTransparency(image, step);
  else if (step.tool === 'brush') applyBrush(image, step, t, (ks) => plainPixels(t, ks));
  else if (step.tool === 'specks') applySpecks(image, step, scale);
  else applyArea(image, step, t);
}

const isPixelStep = (step: EditStep): step is PixelStep =>
  (PIXEL_TOOLS as readonly string[]).includes(step.tool);

/** A crop or a turn: the pixels move, and the map back to the root copy follows them. */
function applyGeometry(t: Track, step: Extract<EditStep, { tool: 'crop' | 'turn' }>): void {
  const next = stepFrame(t.frame, step);
  const before = t.toRoot;
  if (step.tool === 'turn') {
    const o = turnMatrix(step);
    const source = orientSource(o, t.image.width, t.image.height);
    t.toRoot = (x, y) => before(...source(x, y));
    t.image = orient(t.image, o);
  } else {
    const box = cropBox(t.image, t.frame, next.region, t.scale);
    t.toRoot = (x, y) => before(x + box.x, y + box.y);
    t.image = cropPixels(t.image, box.x, box.y, box.w, box.h);
  }
  t.frame = next;
}

/**
 * The recipe's result. `root` is the root original, or for a preview the root already scaled
 * down by `opts.scale` (its pixels per root pixel), which crop rectangles are scaled by.
 */
export function replay(
  root: Rgba,
  steps: readonly EditStep[],
  opts: { scale: number },
): StepResult {
  const t: Track = {
    image: { width: root.width, height: root.height, data: root.data.slice() },
    frame: startFrame({ w: root.width / opts.scale, h: root.height / opts.scale }),
    scale: opts.scale,
    root,
    toRoot: (x, y) => [x, y],
    adjusts: [],
  };
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i] as EditStep;
    if (step.tool === 'adjust') {
      const run: AdjustStep[] = [step];
      while (steps[i + 1]?.tool === 'adjust') run.push(steps[++i] as AdjustStep);
      applyAdjust(t.image, run);
      t.adjusts.push(run);
    } else if (isPixelStep(step)) {
      applyPixelStep(t, step);
    } else {
      applyGeometry(t, step);
    }
  }
  const { region } = t.frame;
  return {
    image: t.image,
    centre: { x: region.x + region.w / 2, y: region.y + region.h / 2 },
    scale: opts.scale,
  };
}
