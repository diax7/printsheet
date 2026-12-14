/**
 * Erase: paint to erase or to restore, or tap an area to erase it. Each stroke or tap is one
 * undoable step, added as soon as the finger lifts; the tool reopens on top of it with the same
 * mode and size. The brush size is in screen pixels, so zooming in gives a finer stroke.
 */
import { checkRadio, el, radioGroup, toast } from '@/editor/dom';
import { toHex } from '@/photo/colour';
import { PREVIEW_SIDE } from '@/photo/engine';
import { mapToRoot, type Point } from '@/photo/frame';
import {
  MAX_AREA_REACH,
  MAX_BRUSH_RADIUS,
  MAX_STROKE_POINTS,
  simplifyStroke,
} from '@/photo/ops/brush';
import type { EditStep, StepResult } from '@/photo/types';
import { slider } from '@/photo/ui/controls';
import type { StageView } from '@/photo/ui/stage';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type Mode = 'erase' | 'restore' | 'area';

const DEFAULTS = { mode: 'erase' as Mode, size: 30, tolerance: 15 };
/** The tool's settings, kept while the editor is open: each stroke reopens the tool. */
const settings = { ...DEFAULTS };

/** A press that moves less than this (screen pixels) is a tap. */
const TAP_SLOP = 6;
/** The stroke being drawn: red where it erases, green where it restores. */
const strokeColour = (): string =>
  settings.mode === 'restore' ? 'rgb(30 170 90 / 55%)' : 'rgb(230 40 80 / 55%)';
const LABEL: Record<Mode, string> = { erase: 'Erase', restore: 'Restore', area: 'Erase area' };

/** A canvas over the photo for the stroke being drawn and the brush circle. */
interface Layer {
  clear(): void;
  line(points: readonly Point[], width: number, colour: string): void;
  circle(at: Point, radius: number): void;
  remove(): void;
}

function strokeLayer(stage: StageView): Layer {
  const canvas = el('canvas', { class: 'pe-stroke', 'aria-hidden': 'true' });
  stage.overlay.append(canvas);
  const ctx = canvas.getContext('2d');
  /** Sizes the canvas to the overlay and returns where the overlay starts on screen. */
  const fit = (): DOMRect => {
    const box = stage.overlay.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(box.width * ratio);
    const h = Math.round(box.height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx?.setTransform(ratio, 0, 0, ratio, -box.left * ratio, -box.top * ratio);
    return box;
  };
  const clear = (): void => {
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  };
  return {
    clear,
    line(points, width, colour) {
      if (!ctx || points.length === 0) return;
      fit();
      clear();
      const first = points[0] as Point;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = width;
      ctx.strokeStyle = colour;
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      // A single point still shows as a dot.
      for (const p of points.length > 1 ? points.slice(1) : [first]) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    },
    circle(at, radius) {
      if (!ctx) return;
      fit();
      clear();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#000000';
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius + 1.5, 0, Math.PI * 2);
      ctx.stroke();
    },
    remove: () => canvas.remove(),
  };
}

/** A stroke being drawn: its finger, and its points on screen and in root pixels. */
interface Stroke {
  pointerId: number;
  start: Point;
  moved: boolean;
  screen: Point[];
  root: Point[];
  /** In root pixels. */
  radius: number;
  full: boolean;
}

/** Root pixels per screen pixel at the stage's current zoom. */
function rootPerScreen(stage: StageView, at: Point): number {
  const a = stage.toImage(at.x, at.y);
  const b = stage.toImage(at.x + 100, at.y);
  return Math.hypot(b.x - a.x, b.y - a.y) / 100;
}

/**
 * The brush radius in root pixels: never under half a preview pixel's diagonal, so the preview
 * shows every stroke the way Done makes it.
 */
function brushRadius(ctx: ToolContext, at: Point): number {
  const wanted = (settings.size / 2) * rootPerScreen(ctx.stage, at);
  const previewScale = Math.min(1, PREVIEW_SIDE / Math.max(ctx.rootSize.w, ctx.rootSize.h));
  return Math.min(MAX_BRUSH_RADIUS, Math.max(Math.SQRT1_2 / previewScale, wanted));
}

/** A screen point in root pixels, through the steps before the tool. */
function toRoot(ctx: ToolContext, at: Point): Point {
  const p = ctx.stage.toImage(at.x, at.y);
  return mapToRoot(ctx.before, ctx.before.length, p, ctx.rootSize);
}

/** The stroke as a step: whole root pixels, simplified, kept within reach of the photo. */
function strokeStep(ctx: ToolContext, stroke: Stroke): EditStep {
  const margin = Math.ceil(stroke.radius);
  const clampTo = (v: number, size: number): number =>
    Math.min(size + margin, Math.max(-margin, Math.round(v)));
  const points = simplifyStroke(stroke.root, 0.5).flatMap((p) => [
    clampTo(p.x, ctx.rootSize.w),
    clampTo(p.y, ctx.rootSize.h),
  ]);
  return {
    id: crypto.randomUUID(),
    tool: 'brush',
    mode: settings.mode === 'restore' ? 'restore' : 'erase',
    radius: stroke.radius,
    points,
  };
}

/** The Tap area step for a tap at `at` on `preview`, or null on a clear pixel or off the photo. */
function areaStep(ctx: ToolContext, at: Point, preview: StepResult): EditStep | null {
  const p = ctx.stage.toImage(at.x, at.y);
  const { width, height, data } = preview.image;
  const x = Math.floor(p.x * preview.scale);
  const y = Math.floor(p.y * preview.scale);
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const i = (y * width + x) * 4;
  if (data[i + 3] === 0) return null;
  const root = toRoot(ctx, at);
  return {
    id: crypto.randomUUID(),
    tool: 'area',
    x: Math.min(ctx.rootSize.w, Math.max(0, root.x)),
    y: Math.min(ctx.rootSize.h, Math.max(0, root.y)),
    colour: toHex(data[i] as number, data[i + 1] as number, data[i + 2] as number),
    tolerance: settings.tolerance,
    reach: Math.min(MAX_AREA_REACH, Math.max(1, Math.ceil(1 / preview.scale))),
  };
}

/** Adds a point to the stroke when it is far enough from the last one, up to the cap. */
function extend(ctx: ToolContext, stroke: Stroke, at: Point): void {
  const root = toRoot(ctx, at);
  const last = stroke.root.at(-1) as Point;
  if (Math.hypot(root.x - last.x, root.y - last.y) < stroke.radius / 4) return;
  if (stroke.root.length >= MAX_STROKE_POINTS) {
    stroke.full = true;
    return;
  }
  stroke.root.push(root);
  stroke.screen.push(at);
}

/** A pointer's place on screen. */
const local = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

/** The pointer handling: strokes, taps, the brush circle, and a second finger cancelling. */
function pointerHandlers(ctx: ToolContext, layer: Layer, open: () => boolean) {
  let stroke: Stroke | null = null;
  const draw = (s: Stroke): void => {
    const width = (s.radius * 2) / rootPerScreen(ctx.stage, s.start);
    layer.line(s.screen, width, strokeColour());
  };
  const cancel = (): void => {
    stroke = null;
    layer.clear();
  };
  const down = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Any second finger cancels the stroke; the stage, which sees both, pinches.
    if (stroke || !event.isPrimary) return cancel();
    const at = local(event);
    const radius = brushRadius(ctx, at);
    stroke = {
      pointerId: event.pointerId,
      start: at,
      moved: false,
      screen: [at],
      root: [],
      radius,
      full: false,
    };
    stroke.root.push(toRoot(ctx, at));
    if (settings.mode !== 'area') draw(stroke);
  };
  const move = (event: PointerEvent): void => {
    const at = local(event);
    if (!stroke) {
      if (event.pointerType === 'mouse' && settings.mode !== 'area')
        layer.circle(at, brushRadius(ctx, at) / rootPerScreen(ctx.stage, at));
      return;
    }
    if (event.pointerId !== stroke.pointerId) return;
    if (Math.hypot(at.x - stroke.start.x, at.y - stroke.start.y) > TAP_SLOP) stroke.moved = true;
    if (settings.mode === 'area' || stroke.full) return;
    extend(ctx, stroke, at);
    draw(stroke);
  };
  const up = (event: PointerEvent): void => {
    const done = stroke;
    if (!done || event.pointerId !== done.pointerId) return;
    cancel();
    if (settings.mode !== 'area') ctx.commit([strokeStep(ctx, done)], LABEL[settings.mode]);
    else if (!done.moved) void tap(done.start);
  };
  /**
   * A tap reads the photo as it is before the tool, without halftone dots (a gap between dots
   * would read as clear). Right after the previous tap the preview may still be on its way: the
   * tap waits for it rather than being lost.
   */
  const tap = async (at: Point): Promise<void> => {
    try {
      const shown = ctx.halftone ? null : ctx.current();
      const preview = shown ?? (await ctx.plain());
      if (!open()) return;
      const step = areaStep(ctx, at, preview);
      if (step) ctx.commit([step], LABEL.area);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };
  const leave = (event: PointerEvent): void => {
    if (!stroke && event.pointerType === 'mouse') layer.clear();
  };
  // A wheel pan or zoom in the middle of a stroke would leave the drawn line behind: it ends
  // the stroke instead, adding nothing.
  const wheel = (): void => {
    if (stroke) cancel();
  };
  return { down, move, up, cancel, leave, wheel };
}

function openErase(ctx: ToolContext): ToolPanel {
  const layer = strokeLayer(ctx.stage);
  const showCircle = (moving: boolean): void => {
    if (!moving) return layer.clear();
    const box = ctx.stage.overlay.getBoundingClientRect();
    const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    // The size the stroke will really have, which the smallest-size rule may raise.
    layer.circle(middle, brushRadius(ctx, middle) / rootPerScreen(ctx.stage, middle));
  };
  const size = slider({
    id: 'pe-erase-size',
    label: 'Size',
    min: 4,
    max: 200,
    value: settings.size,
    reset: DEFAULTS.size,
    onInput: (moving) => {
      settings.size = size.value();
      showCircle(moving);
    },
  });
  const tolerance = slider({
    id: 'pe-erase-tolerance',
    label: 'Tolerance',
    min: 0,
    max: 100,
    value: settings.tolerance,
    reset: DEFAULTS.tolerance,
    onInput: () => {
      settings.tolerance = tolerance.value();
    },
  });
  const showFields = (): void => {
    size.element.hidden = settings.mode === 'area';
    tolerance.element.hidden = settings.mode !== 'area';
  };
  const choices: Array<[Mode, string]> = [
    ['erase', 'Erase'],
    ['restore', 'Restore'],
    ['area', 'Tap area'],
  ];
  const modes = radioGroup('pe-erase-mode', 'Brush', choices, settings.mode, (v) => {
    settings.mode = v;
    showFields();
  });
  showFields();
  let isOpen = true;
  const handlers = pointerHandlers(ctx, layer, () => isOpen);
  const target = ctx.stage.element;
  // The stage sees every pointer too (nothing here stops them), so two fingers still pinch.
  target.addEventListener('pointerdown', handlers.down);
  target.addEventListener('pointermove', handlers.move);
  target.addEventListener('pointerup', handlers.up);
  target.addEventListener('pointercancel', handlers.cancel);
  target.addEventListener('pointerleave', handlers.leave);
  target.addEventListener('wheel', handlers.wheel, { passive: true });
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      el('div', { class: 'pe-field' }, el('span', { class: 'label', text: 'Brush' }), modes),
      size.element,
      tolerance.element,
    ),
    preview: () => null,
    apply: () => null,
    reset() {
      Object.assign(settings, DEFAULTS);
      checkRadio(modes, settings.mode);
      size.set(settings.size);
      tolerance.set(settings.tolerance);
      showFields();
    },
    dispose() {
      isOpen = false;
      target.removeEventListener('pointerdown', handlers.down);
      target.removeEventListener('pointermove', handlers.move);
      target.removeEventListener('pointerup', handlers.up);
      target.removeEventListener('pointercancel', handlers.cancel);
      target.removeEventListener('pointerleave', handlers.leave);
      target.removeEventListener('wheel', handlers.wheel);
      layer.remove();
    },
  };
}

export const eraseTool: Tool = {
  id: 'erase',
  label: 'Erase',
  icon: 'erase',
  key: 'x',
  pans: false,
  doubleTap: false,
  open: openErase,
};
