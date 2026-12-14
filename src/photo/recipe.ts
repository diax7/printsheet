/**
 * Replays a recipe on the root original's pixels. Replay copies the root once and owns that
 * copy: steps that keep the size change it in place, crops and quarter turns make a new buffer.
 * At 36 MP every extra copy costs 144 MB, so nothing else is copied.
 */
import { apply, startFrame, stepFrame, turnMatrix, type Frame } from '@/photo/frame';
import { applyAdjust, type AdjustStep } from '@/photo/ops/adjust';
import { applyBackground } from '@/photo/ops/background';
import { applyEdges } from '@/photo/ops/edges';
import { applyKnockout } from '@/photo/ops/knockout';
import { applyTransparency } from '@/photo/ops/transparency';
import { cropPixels, orient } from '@/photo/ops/geometry';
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

/** A clean-up step, in place; `scale` is the image's pixels per root pixel. */
function applyPixelStep(image: Rgba, step: PixelStep, scale: number): void {
  if (step.tool === 'background') applyBackground(image, step, scale);
  else if (step.tool === 'edges') applyEdges(image, step, scale);
  else if (step.tool === 'knockout') applyKnockout(image, step);
  else applyTransparency(image, step);
}

const isPixelStep = (step: EditStep): step is PixelStep =>
  (PIXEL_TOOLS as readonly string[]).includes(step.tool);

/**
 * The recipe's result. `root` is the root original, or for a preview the root already scaled
 * down by `opts.scale` (its pixels per root pixel), which crop rectangles are scaled by.
 */
export function replay(
  root: Rgba,
  steps: readonly EditStep[],
  opts: { scale: number },
): StepResult {
  let image: Rgba = { width: root.width, height: root.height, data: root.data.slice() };
  let frame = startFrame({ w: root.width / opts.scale, h: root.height / opts.scale });
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i] as EditStep;
    if (step.tool === 'adjust') {
      const run: AdjustStep[] = [step];
      while (steps[i + 1]?.tool === 'adjust') run.push(steps[++i] as AdjustStep);
      applyAdjust(image, run);
      continue;
    }
    if (isPixelStep(step)) {
      applyPixelStep(image, step, opts.scale);
      continue;
    }
    const next = stepFrame(frame, step);
    if (step.tool === 'turn') {
      image = orient(image, turnMatrix(step));
    } else {
      const box = cropBox(image, frame, next.region, opts.scale);
      image = cropPixels(image, box.x, box.y, box.w, box.h);
    }
    frame = next;
  }
  const { region } = frame;
  return {
    image,
    centre: { x: region.x + region.w / 2, y: region.y + region.h / 2 },
    scale: opts.scale,
  };
}
