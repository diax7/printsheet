/**
 * Replays a recipe on the root original's pixels. Replay copies the root once and owns that
 * copy: steps that keep the size change it in place, crops and quarter turns make a new buffer.
 * At 36 MP every extra copy costs 144 MB, so nothing else is copied.
 */
import { apply, invert, startFrame, stepFrame, turnMatrix, type Frame } from '@/photo/frame';
import { applyBackground } from '@/photo/ops/background';
import { applyColourMaps, isColourMap, type ColourMapStep } from '@/photo/ops/colour';
import { applyArea, applyBrush } from '@/photo/ops/brush';
import { applyEdges } from '@/photo/ops/edges';
import { applyKnockout } from '@/photo/ops/knockout';
import { applyGrunge, type RootPoint } from '@/photo/ops/grunge';
import { applyOutline, outlinePad } from '@/photo/ops/outline';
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
 * (crops and turns move pixels exactly) and the colour-map runs so far, in order.
 */
interface Track {
  image: Rgba;
  frame: Frame;
  scale: number;
  root: Rgba;
  toRoot: (x: number, y: number) => [number, number];
  colourMaps: ColourMapStep[][];
}

/** `toRoot` for a pixel with no root pixel under it: one in an outline's margin. */
const OUTSIDE: [number, number] = [-1, -1];

/**
 * The pixels `ks` (indices in the image) as they are with only crop, turn and the colour maps
 * applied: read from the root copy, then the colour-map runs replayed on just those pixels. A
 * pixel in an outline's margin has none, so it stays clear.
 */
function plainPixels(t: Track, ks: readonly number[]): Uint8ClampedArray {
  const strip: Rgba = { width: ks.length, height: 1, data: new Uint8ClampedArray(ks.length * 4) };
  const { width } = t.image;
  ks.forEach((k, n) => {
    const [x, y] = t.toRoot(k % width, Math.floor(k / width));
    if (x < 0) return;
    const from = (y * t.root.width + x) * 4;
    strip.data.set(t.root.data.subarray(from, from + 4), n * 4);
  });
  for (const run of t.colourMaps) applyColourMaps(strip, run);
  return strip.data;
}

/**
 * Each image pixel's centre as a root-original point, from the frame: it holds in an outline's
 * margin too, where `toRoot` has no pixel.
 */
function rootPoint(t: Track): RootPoint {
  const { region, orientation } = t.frame;
  const back = invert(orientation);
  const { width: w, height: h } = t.image;
  const cx = region.x + region.w / 2;
  const cy = region.y + region.h / 2;
  return (x, y) => {
    const u = apply(back, { x: (x + 0.5 - w / 2) / t.scale, y: (y + 0.5 - h / 2) / t.scale });
    return [cx + u.x, cy + u.y];
  };
}

type StepOf<T extends PixelStep['tool']> = Extract<PixelStep, { tool: T }>;

/** Each pixel step's op, in place on the track's image. */
const PIXEL_OPS: { [T in PixelStep['tool']]: (t: Track, step: StepOf<T>) => void } = {
  background: (t, step) => applyBackground(t.image, step, t.scale),
  edges: (t, step) => void applyEdges(t.image, step, t.scale),
  knockout: (t, step) => applyKnockout(t.image, step),
  transparency: (t, step) => applyTransparency(t.image, step),
  brush: (t, step) => applyBrush(t.image, step, t, (ks) => plainPixels(t, ks)),
  area: (t, step) => applyArea(t.image, step, t),
  specks: (t, step) => void applySpecks(t.image, step, t.scale),
  grunge: (t, step) => applyGrunge(t.image, step, rootPoint(t)),
};

/** A clean-up step, in place. */
function applyPixelStep(t: Track, step: PixelStep): void {
  (PIXEL_OPS[step.tool] as (t: Track, step: PixelStep) => void)(t, step);
}

const isPixelStep = (step: EditStep): step is PixelStep =>
  (PIXEL_TOOLS as readonly string[]).includes(step.tool);

/** An outline: the image grows by its pad; the margin has no root pixel under it. */
function outlineMove(t: Track, step: Extract<EditStep, { tool: 'outline' }>): void {
  const before = t.toRoot;
  const pad = outlinePad(step.width, t.scale);
  const { width: w, height: h } = t.image;
  t.toRoot = (x, y) => {
    const ix = x - pad;
    const iy = y - pad;
    return ix < 0 || iy < 0 || ix >= w || iy >= h ? OUTSIDE : before(ix, iy);
  };
  t.image = applyOutline(t.image, step, t.scale);
}

/** A crop, a turn or an outline: the pixels move, and the map back to the root copy follows. */
function applyGeometry(
  t: Track,
  step: Extract<EditStep, { tool: 'crop' | 'turn' | 'outline' }>,
): void {
  const next = stepFrame(t.frame, step);
  const before = t.toRoot;
  if (step.tool === 'outline') {
    outlineMove(t, step);
  } else if (step.tool === 'turn') {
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
    colourMaps: [],
  };
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i] as EditStep;
    if (isColourMap(step)) {
      const run: ColourMapStep[] = [step];
      while (steps[i + 1] && isColourMap(steps[i + 1] as EditStep)) {
        run.push(steps[++i] as ColourMapStep);
      }
      applyColourMaps(t.image, run);
      t.colourMaps.push(run);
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
