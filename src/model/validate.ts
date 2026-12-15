/**
 * Checks a sheet read from outside (a project file or the browser's saved copy). Anything that
 * is not exactly the expected shape and within sane bounds is refused, so a damaged or crafted
 * file cannot put the editor in an impossible state.
 */
import {
  DEFAULT_SETTINGS,
  MAX_DESIGNS,
  MAX_SHEET_LENGTH_MM,
  MAX_SIZE_MM,
  MAX_WIDTH_MM,
  MIN_PAGE_LENGTH_MM,
  MIN_SIZE_MM,
  MIN_WIDTH_MM,
  type Design,
  type ImageEdit,
  type Settings,
  type Sheet,
} from '@/model/types';
import { MAX_IMPORT_SIDE } from '@/image/limits';
import { recipeProblem, resultFrame } from '@/photo/frame';
import { LOOKS, type HalftoneLook, type HalftoneSettings } from '@/photo/halftone';
import {
  MAX_AREA_REACH,
  MAX_BRUSH_RADIUS,
  MAX_STROKE_POINTS,
  MIN_BRUSH_RADIUS,
  strokesFit,
} from '@/photo/ops/brush';
import { FILTER_NAMES } from '@/photo/ops/colour';
import { MAX_GRUNGE_CELL, MAX_GRUNGE_SEED } from '@/photo/ops/grunge';
import { MAX_OUTLINE_MIN_AREA, MAX_OUTLINE_PX } from '@/photo/ops/outline';
import { MAX_SPECK_AREA } from '@/photo/ops/specks';
import {
  EDIT_TOOLS,
  MAX_EDIT_STEPS,
  type EditStep,
  type EditTool,
  type PixelRect,
} from '@/photo/types';

export class InvalidSheetError extends Error {
  constructor(what: string) {
    super(`Invalid sheet data: ${what}`);
    this.name = 'InvalidSheetError';
  }
}

/** Largest coordinate accepted, in mm (well beyond any real sheet). */
const LIMIT_MM = 1_000_000;
const MAX_NAME = 300;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, what: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new InvalidSheetError(`${what} must be a number from ${min} to ${max}`);
  }
  return v;
}

function bool(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') throw new InvalidSheetError(`${what} must be true or false`);
  return v;
}

function text(v: unknown, what: string): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > MAX_NAME) {
    throw new InvalidSheetError(`${what} must be text of 1 to ${MAX_NAME} characters`);
  }
  return v;
}

export function validateSettings(v: unknown): Settings {
  if (!isRecord(v)) throw new InvalidSheetError('settings are missing');
  const lengthMode = v['lengthMode'];
  if (lengthMode !== 'auto' && lengthMode !== 'fixed') {
    throw new InvalidSheetError('length mode must be auto or fixed');
  }
  // Keys added after the first release are optional: files saved before them get the defaults.
  const added = (key: keyof Settings): unknown => v[key] ?? DEFAULT_SETTINGS[key];
  return {
    sheetWidthMm: num(v['sheetWidthMm'], 'sheet width', MIN_WIDTH_MM, MAX_WIDTH_MM),
    lengthMode,
    fixedLengthMm: num(v['fixedLengthMm'], 'fixed length', 10, MAX_SHEET_LENGTH_MM),
    gapMm: num(v['gapMm'], 'cutting gap', 0, 100),
    layout: oneOf(added('layout'), 'layout', ['single', 'split'] as const),
    pageLengthMm: num(
      added('pageLengthMm'),
      'sheet length',
      MIN_PAGE_LENGTH_MM,
      MAX_SHEET_LENGTH_MM,
    ),
    lastPage: oneOf(added('lastPage'), 'last sheet', ['trim', 'full'] as const),
    // Unlike the other added keys, a file from before Real shape existed keeps rectangles: it
    // was laid out that way, and it opens with the warnings it was saved with.
    spacing: oneOf(v['spacing'] ?? 'box', 'spacing', ['box', 'shape'] as const),
  };
}

function oneOf<T extends string>(v: unknown, what: string, allowed: readonly T[]): T {
  if (!allowed.includes(v as T))
    throw new InvalidSheetError(`${what} must be ${allowed.join(' or ')}`);
  return v as T;
}

const HEX_COLOUR = /^#[0-9a-f]{6}$/;

/** A design's halftone settings, every value inside the range the tool can set. */
export function parseHalftone(v: unknown, at: string): HalftoneSettings {
  if (!isRecord(v)) throw new InvalidSheetError(`${at} halftone is not settings`);
  const shirt = v['shirt'];
  if (typeof shirt !== 'string' || !HEX_COLOUR.test(shirt)) {
    throw new InvalidSheetError(`${at} halftone shirt must be a colour like #000000`);
  }
  return {
    look: oneOf(v['look'], `${at} halftone look`, Object.keys(LOOKS) as HalftoneLook[]),
    mode: oneOf(v['mode'], `${at} halftone mode`, ['soft', 'whole'] as const),
    shirt,
    fadeReach: num(v['fadeReach'], `${at} halftone fade reach`, 10, 150),
    lpi: num(v['lpi'], `${at} halftone lines per inch`, 15, 45),
    angleDeg: num(v['angleDeg'], `${at} halftone angle`, 0, 90),
    shape: oneOf(v['shape'], `${at} halftone dot shape`, ['round', 'ellipse', 'line'] as const),
    minDotMm: num(v['minDotMm'], `${at} halftone smallest dot`, 0.2, 1.5),
    minGapMm: num(v['minGapMm'], `${at} halftone smallest gap`, 0.1, 2),
    level: num(v['level'], `${at} halftone level`, 0.5, 1),
  };
}

function validateDesign(v: unknown, index: number, assetIds: ReadonlySet<string>): Design {
  const at = `design ${index + 1}`;
  if (!isRecord(v)) throw new InvalidSheetError(`${at} is not a design`);
  const assetId = text(v['assetId'], `${at} image`);
  if (!assetIds.has(assetId)) throw new InvalidSheetError(`${at} points at a missing image`);
  const halftone = v['halftone'] === undefined ? undefined : parseHalftone(v['halftone'], at);
  return {
    ...(halftone ? { halftone } : {}),
    id: text(v['id'], `${at} id`),
    assetId,
    name: text(v['name'], `${at} name`),
    xMm: num(v['xMm'], `${at} x`, -LIMIT_MM, LIMIT_MM),
    yMm: num(v['yMm'], `${at} y`, -LIMIT_MM, LIMIT_MM),
    widthMm: num(v['widthMm'], `${at} width`, MIN_SIZE_MM, MAX_SIZE_MM),
    heightMm: num(v['heightMm'], `${at} height`, MIN_SIZE_MM, MAX_SIZE_MM),
    angleDeg: num(v['angleDeg'], `${at} angle`, -360, 360),
    flipX: bool(v['flipX'], `${at} flip`),
    flipY: bool(v['flipY'], `${at} flip`),
    locked: bool(v['locked'], `${at} lock`),
  };
}

/** A checked copy of the sheet. Every design must use one of `assetIds`; ids must be unique. */
export function validateSheet(v: unknown, assetIds: ReadonlySet<string>): Sheet {
  if (!isRecord(v) || !Array.isArray(v['designs']))
    throw new InvalidSheetError('designs are missing');
  if (v['designs'].length > MAX_DESIGNS)
    throw new InvalidSheetError(`more than ${MAX_DESIGNS} designs`);
  const designs = v['designs'].map((d, i) => validateDesign(d, i, assetIds));
  if (new Set(designs.map((d) => d.id)).size !== designs.length) {
    throw new InvalidSheetError('two designs share an id');
  }
  return { designs, settings: validateSettings(v['settings']) };
}

/**
 * Like validateSheet, but one bad design does not refuse the whole sheet: designs that are
 * malformed, point at a missing image, repeat an id or go past the design limit are left out and
 * counted. The settings and the designs list itself must still be valid.
 */
export function validateSheetLenient(
  v: unknown,
  assetIds: ReadonlySet<string>,
): { sheet: Sheet; dropped: number } {
  if (!isRecord(v) || !Array.isArray(v['designs'])) {
    throw new InvalidSheetError('designs are missing');
  }
  const settings = validateSettings(v['settings']);
  const designs: Design[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  v['designs'].forEach((raw, i) => {
    try {
      const d = validateDesign(raw, i, assetIds);
      if (seen.has(d.id) || designs.length >= MAX_DESIGNS) throw new InvalidSheetError('extra');
      seen.add(d.id);
      designs.push(d);
    } catch {
      dropped++;
    }
  });
  return { sheet: { designs, settings }, dropped };
}

/** What the edit reader needs to know about each image an edit may point at. */
export type EditRoots = ReadonlyMap<
  string,
  { widthPx: number; heightPx: number; edited: boolean; vector: boolean }
>;

const MAX_STEP_ID = 64;

function stepId(v: unknown, at: string, seen: Set<string>): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > MAX_STEP_ID || seen.has(v)) {
    throw new InvalidSheetError(`${at} needs its own id of 1 to ${MAX_STEP_ID} characters`);
  }
  seen.add(v);
  return v;
}

/** The largest corner radius: half of the longest side an edited image may have. */
const MAX_ROUND = 8192;

/** A whole number of pixels from `min` to `max`. */
function px(v: unknown, what: string, min: number, max: number): number {
  const n = num(v, what, min, max);
  if (!Number.isInteger(n)) throw new InvalidSheetError(`${what} must be a whole number`);
  return n;
}

type StepFields = Record<string, unknown>;
type RootSize = { widthPx: number; heightPx: number };

/**
 * How far past the root's edge a crop, stroke or tap may reach. Outlines grow the image beyond
 * the root, and no image within the size limit reaches further than this. It is fixed, not the
 * recipe's own outline width, so removing or narrowing an outline later never makes a saved
 * recipe unreadable: replay already ignores a point outside the image, and a crop that keeps
 * nothing is refused by the frame check.
 */
const REACH = MAX_IMPORT_SIDE;

/**
 * A stroke's points: x, y pairs in root pixels, each within the radius of the root (a stroke
 * may start just off the photo's edge), at most `MAX_STROKE_POINTS` points.
 */
function strokePoints(v: unknown, at: string, root: RootSize, radius: number): number[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > MAX_STROKE_POINTS * 2 || v.length % 2) {
    throw new InvalidSheetError(`${at} needs 1 to ${MAX_STROKE_POINTS} points`);
  }
  const margin = Math.ceil(radius) + REACH;
  return v.map((n, i) =>
    px(n, `${at} point`, -margin, (i % 2 ? root.heightPx : root.widthPx) + margin),
  );
}

/** A colour like #ffffff. */
function hexColour(v: unknown, at: string): string {
  if (typeof v !== 'string' || !HEX_COLOUR.test(v)) {
    throw new InvalidSheetError(`${at} colour must be a colour like #ffffff`);
  }
  return v;
}

/** The steps read from their own fields: each value inside the range its tool can set. */
const FIELD_STEPS = {
  crop: (v: StepFields, at: string, root: RootSize) => {
    const r = isRecord(v['rect']) ? v['rect'] : {};
    const { widthPx, heightPx } = root;
    const x = px(r['x'], `${at} left`, -REACH, widthPx + REACH - 1);
    const y = px(r['y'], `${at} top`, -REACH, heightPx + REACH - 1);
    const w = px(r['w'], `${at} width`, 1, widthPx + REACH - x);
    const h = px(r['h'], `${at} height`, 1, heightPx + REACH - y);
    return { tool: 'crop' as const, rect: { x, y, w, h } };
  },
  turn: (v: StepFields, at: string) => {
    const quarter = num(v['quarter'], `${at} quarter turns`, 0, 3);
    if (!Number.isInteger(quarter))
      throw new InvalidSheetError(`${at} quarter turns must be whole`);
    return {
      tool: 'turn' as const,
      quarter: quarter as 0 | 1 | 2 | 3,
      flipX: bool(v['flipX'], `${at} flip`),
      flipY: bool(v['flipY'], `${at} flip`),
    };
  },
  adjust: (v: StepFields, at: string) => ({
    tool: 'adjust' as const,
    brightness: num(v['brightness'], `${at} brightness`, -100, 100),
    contrast: num(v['contrast'], `${at} contrast`, -100, 100),
    saturation: num(v['saturation'], `${at} saturation`, -100, 100),
  }),
  brush: (v: StepFields, at: string, root: RootSize) => {
    const radius = num(v['radius'], `${at} size`, MIN_BRUSH_RADIUS, MAX_BRUSH_RADIUS);
    return {
      tool: 'brush' as const,
      mode: oneOf(v['mode'], `${at} mode`, ['erase', 'restore'] as const),
      radius,
      points: strokePoints(v['points'], at, root, radius),
    };
  },
  area: (v: StepFields, at: string, root: RootSize) => ({
    tool: 'area' as const,
    x: num(v['x'], `${at} point`, -REACH, root.widthPx + REACH),
    y: num(v['y'], `${at} point`, -REACH, root.heightPx + REACH),
    colour: hexColour(v['colour'], at),
    tolerance: num(v['tolerance'], `${at} tolerance`, 0, 100),
    reach: px(v['reach'], `${at} reach`, 1, MAX_AREA_REACH),
  }),
  background: (v: StepFields, at: string) => ({
    tool: 'background' as const,
    colour: hexColour(v['colour'], at),
    tolerance: num(v['tolerance'], `${at} tolerance`, 0, 100),
    mode: oneOf(v['mode'], `${at} mode`, ['edges', 'everywhere'] as const),
    soft: bool(v['soft'], `${at} soft edge`),
  }),
  edges: (v: StepFields, at: string) => ({
    tool: 'edges' as const,
    shrink: px(v['shrink'], `${at} shrink`, 0, 2) as 0 | 1 | 2,
    fringe: bool(v['fringe'], `${at} fringe`),
    // Older files have no rounding; half the largest side a photo can have is the most.
    ...(v['round'] === undefined ? {} : { round: px(v['round'], `${at} round`, 0, MAX_ROUND) }),
  }),
  knockout: (v: StepFields, at: string) => ({
    tool: 'knockout' as const,
    colour: oneOf(v['colour'], `${at} colour`, ['black', 'white'] as const),
    fade: num(v['fade'], `${at} fade`, 0, 100),
    tolerance: num(v['tolerance'], `${at} tolerance`, 0, 50),
  }),
  recolour: (v: StepFields, at: string) => ({
    tool: 'recolour' as const,
    mode: oneOf(v['mode'], `${at} mode`, ['colour', 'invert'] as const),
    colour: hexColour(v['colour'], at),
  }),
  filter: (v: StepFields, at: string) => {
    const filter = oneOf(v['filter'], `${at} filter`, FILTER_NAMES);
    const [min, max] = filter === 'posterize' ? [2, 8] : [1, 254];
    return {
      tool: 'filter' as const,
      filter,
      strength: num(v['strength'], `${at} strength`, 0, 100),
      level: px(v['level'], `${at} level`, min, max),
      dark: hexColour(v['dark'], `${at} dark`),
      light: hexColour(v['light'], `${at} light`),
    };
  },
  grunge: (v: StepFields, at: string) => ({
    tool: 'grunge' as const,
    amount: num(v['amount'], `${at} amount`, 1, 100),
    cell: num(v['cell'], `${at} grain`, 1, MAX_GRUNGE_CELL),
    seed: px(v['seed'], `${at} pattern`, 0, MAX_GRUNGE_SEED),
  }),
  outline: (v: StepFields, at: string) => ({
    tool: 'outline' as const,
    width: px(v['width'], `${at} width`, 1, MAX_OUTLINE_PX),
    colour: hexColour(v['colour'], at),
    minArea: num(v['minArea'], `${at} island size`, 0, MAX_OUTLINE_MIN_AREA),
  }),
  specks: (v: StepFields, at: string) => ({
    tool: 'specks' as const,
    maxAlpha: px(v['maxAlpha'], `${at} strength`, 1, 254),
    maxArea: px(v['maxArea'], `${at} size`, 1, MAX_SPECK_AREA),
  }),
  // "show" only marks soft pixels on the preview; a saved step always fixes them.
  transparency: (v: StepFields, at: string) => ({
    tool: 'transparency' as const,
    mode: oneOf(v['mode'], `${at} mode`, ['solid', 'remove'] as const),
    threshold: px(v['threshold'], `${at} threshold`, 1, 254),
  }),
} satisfies Record<EditTool, (v: StepFields, at: string, root: RootSize) => Omit<EditStep, 'id'>>;

/** One recipe step, checked against the root original's size (crop rects are in its pixels). */
function parseEditStep(v: unknown, index: number, root: RootSize, seen: Set<string>): EditStep {
  const tool = isRecord(v) ? v['tool'] : undefined;
  const at = `Edit step ${index + 1}${typeof tool === 'string' ? ` (${tool})` : ''}`;
  if (!isRecord(v) || typeof tool !== 'string' || !EDIT_TOOLS.includes(tool as EditTool)) {
    throw new InvalidSheetError(`Edit step ${index + 1} has an unknown tool`);
  }
  const id = stepId(v['id'], `Edit step ${index + 1} id`, seen);
  return { id, ...FIELD_STEPS[tool as EditTool](v, at, root) };
}

/** The trim box, inside the recipe's result. */
function parseTrim(
  v: unknown,
  steps: readonly EditStep[],
  root: { widthPx: number; heightPx: number },
  upscale = 1,
): PixelRect {
  let size: { w: number; h: number };
  const rootSize = { w: root.widthPx, h: root.heightPx };
  try {
    size = resultFrame(steps, rootSize, upscale).size;
  } catch {
    throw new InvalidSheetError('the edit steps leave nothing of the image');
  }
  const problem = recipeProblem(steps, rootSize, upscale);
  if (problem) throw new InvalidSheetError(problem);
  const r = isRecord(v) ? v : {};
  const x = px(r['x'], 'the edit trim left', 0, size.w - 1);
  const y = px(r['y'], 'the edit trim top', 0, size.h - 1);
  return {
    x,
    y,
    w: px(r['w'], 'the edit trim width', 1, size.w - x),
    h: px(r['h'], 'the edit trim height', 1, size.h - y),
  };
}

/** The recipe's steps, each checked, within the step cap and the brush replay budget. */
function parseSteps(v: unknown[], root: { widthPx: number; heightPx: number }): EditStep[] {
  if (v.length > MAX_EDIT_STEPS) {
    throw new InvalidSheetError(`an edit has at most ${MAX_EDIT_STEPS} steps`);
  }
  const seen = new Set<string>();
  const steps = v.map((s, i) => parseEditStep(s, i, root, seen));
  if (!strokesFit(steps, root.widthPx, root.heightPx)) {
    throw new InvalidSheetError('the edit has more brush strokes than can be replayed');
  }
  return steps;
}

/** The edit's root original: another image, plain (not edited, not a vector). */
function editRoot(v: Record<string, unknown>, selfId: string, roots: EditRoots) {
  const originalId = text(v['originalId'], 'the edit original');
  if (originalId === selfId) throw new InvalidSheetError('an edit cannot start from itself');
  const root = roots.get(originalId);
  if (!root) throw new InvalidSheetError('the edit original is missing');
  if (root.edited)
    throw new InvalidSheetError('an edit must start from an image, not an edited image');
  if (root.vector) throw new InvalidSheetError('an edit must start from an image, not a vector');
  return { originalId, root };
}

/** The edit's upscale: absent, or 2 (Upscale 2x). */
function upscaleOf(v: unknown): 2 | undefined {
  if (v === undefined) return undefined;
  if (v !== 2) throw new InvalidSheetError('the edit upscale must be 2');
  return 2;
}

/** The vector the edit's root was rendered from, if any. */
function fromVectorOf(v: unknown, roots: EditRoots): string {
  const fromVector = text(v, 'the edit vector');
  if (!roots.get(fromVector)?.vector) {
    throw new InvalidSheetError('the edit vector must be a vector image');
  }
  return fromVector;
}

/**
 * A checked copy of an image's edit recipe. `selfId` is the edited image's own id; `roots` lists
 * the other images it may point at. Throws `InvalidSheetError` naming what is wrong.
 */
export function parseImageEdit(v: unknown, selfId: string, roots: EditRoots): ImageEdit {
  if (!isRecord(v) || !Array.isArray(v['steps'])) {
    throw new InvalidSheetError('the edit has no steps');
  }
  const { originalId, root } = editRoot(v, selfId, roots);
  const steps = parseSteps(v['steps'], root);
  const upscale = upscaleOf(v['upscale']);
  const edit: ImageEdit = { originalId, steps, trim: parseTrim(v['trim'], steps, root, upscale) };
  if (upscale) edit.upscale = upscale;
  if (v['fromVector'] !== undefined) edit.fromVector = fromVectorOf(v['fromVector'], roots);
  return edit;
}

/**
 * Reads an image's edit leniently: a broken edit, or one whose original is gone, is dropped and
 * the edited image is kept as a plain image. `dropped` lets the caller say so once.
 */
export function readImageEdit(
  v: unknown,
  selfId: string,
  roots: EditRoots,
): { edit?: ImageEdit; dropped: boolean } {
  if (v === undefined) return { dropped: false };
  try {
    return { edit: parseImageEdit(v, selfId, roots), dropped: false };
  } catch {
    return { dropped: true };
  }
}
