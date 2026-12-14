/**
 * Halftone for DTF. A DTF printer lays white ink under every pixel that is not fully clear, so a
 * soft shadow or glow prints as a white haze. A halftone turns those soft parts into full-strength
 * dots in the pixel's own colour, with open film between them; solid parts and thin details stay
 * solid. The output alpha is only ever 0 or 255.
 *
 * The dots are drawn at a real size in millimetres (`pxPerMm` says how big a pixel is), on a
 * lattice anchored to the design's centre and turned with it, so the same design gives the same
 * dots on screen, in a PNG and in a PDF, whatever its size on the sheet.
 */
import type { Rgba } from '@/photo/types';

export type HalftoneLook = 'clean-fades' | 'soft-feel' | 'vintage' | 'fine-detail';

export interface HalftoneSettings {
  look: HalftoneLook;
  /** soft: only the soft parts become dots; whole: every colour becomes dots by its tone. */
  mode: 'soft' | 'whole';
  /** The shirt colour, as #rrggbb. Whole mode fades the ink that is close to it. */
  shirt: string;
  /** Lab distance from the shirt colour where whole-mode coverage reaches full. */
  fadeReach: number;
  /** Lines (dots) per inch, 15 to 45. */
  lpi: number;
  /** The screen angle, 0 to 90 degrees. */
  angleDeg: number;
  shape: 'round' | 'ellipse' | 'line';
  /** The smallest dot the printer holds, in mm. */
  minDotMm: number;
  /** The smallest gap between dots that survives pressing, in mm. */
  minGapMm: number;
  /** Whole mode: how much ink the tones keep, 0.5 to 1. */
  level: number;
}

/**
 * The settings as a key in a fixed field order, so the same settings make the same key whether
 * they were chosen in the panel or read back from a saved file.
 */
export function halftoneKey(h: HalftoneSettings): string {
  return [
    h.look,
    h.mode,
    h.shirt,
    h.fadeReach,
    h.lpi,
    h.angleDeg,
    h.shape,
    h.minDotMm,
    h.minGapMm,
    h.level,
  ].join('|');
}

/** Where the dot lattice sits in the image: its centre in pixels and its turn in radians. */
export interface Lattice {
  cx: number;
  cy: number;
  angleRad: number;
}

/** Alpha at or above this is solid ink. */
export const SOLID_ALPHA = 230;
/** Solid parts thinner than this (as a radius, mm) are kept solid in whole mode. */
const THIN_MM = 0.6;
/** How much weaker the second axis is in the elliptical dot, so dots join along one axis first. */
const ELLIPSE_WEIGHT = 0.5;
/** Samples per side of the cell when ranking spot values. */
const SPOT_SAMPLES = 128;
/** Below this alpha a pixel's colour, read back from a canvas, is too coarse to print as is. */
const FAINT_ALPHA = 64;
/** The most colours whose fade is remembered at once in whole mode. */
const RAMP_CACHE = 1 << 16;
/** Cell indices are packed into one number; this keeps them positive. */
const CELL_OFFSET = 1 << 20;
const CELL_SPAN = 1 << 21;

export const LOOKS: Record<HalftoneLook, Omit<HalftoneSettings, 'shirt' | 'minDotMm'>> = {
  'clean-fades': {
    look: 'clean-fades',
    mode: 'soft',
    fadeReach: 60,
    lpi: 28,
    angleDeg: 22.5,
    shape: 'round',
    minGapMm: 0.4,
    level: 1,
  },
  'soft-feel': {
    look: 'soft-feel',
    mode: 'whole',
    fadeReach: 60,
    lpi: 28,
    angleDeg: 22.5,
    shape: 'round',
    minGapMm: 0.4,
    level: 0.8,
  },
  vintage: {
    look: 'vintage',
    mode: 'whole',
    fadeReach: 60,
    lpi: 20,
    angleDeg: 45,
    shape: 'ellipse',
    minGapMm: 0.4,
    level: 0.7,
  },
  'fine-detail': {
    look: 'fine-detail',
    mode: 'soft',
    fadeReach: 60,
    lpi: 36,
    angleDeg: 22.5,
    shape: 'round',
    minGapMm: 0.4,
    level: 1,
  },
};

export const DEFAULT_MIN_DOT_MM = 0.45;

/** A look's full settings for a shirt colour and a smallest dot. */
export function lookSettings(
  look: HalftoneLook,
  shirt: string,
  minDotMm: number,
): HalftoneSettings {
  return { ...LOOKS[look], shirt, minDotMm };
}

// Colour distance

function linear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

const labF = (t: number): number =>
  t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116;

/** sRGB (0 to 255) to CIE Lab (D65). */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const R = linear(r);
  const G = linear(g);
  const B = linear(b);
  const x = labF((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = labF(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = labF((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  const n = m ? Number.parseInt(m[1] as string, 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Masks

/** A 1-D min (erode) or max (dilate) filter of radius `r`, along rows or columns. */
function pass(
  src: Uint8Array,
  w: number,
  h: number,
  r: number,
  rows: boolean,
  max: boolean,
): Uint8Array {
  const out = new Uint8Array(src.length);
  const len = rows ? w : h;
  const lines = rows ? h : w;
  const step = rows ? 1 : w;
  for (let line = 0; line < lines; line++) {
    filterLine(src, out, { base: rows ? line * w : line, step, len }, r, max);
  }
  return out;
}

/** The min or max filter along one row or column, by a running count of set pixels. */
function filterLine(
  src: Uint8Array,
  out: Uint8Array,
  line: { base: number; step: number; len: number },
  r: number,
  max: boolean,
): void {
  const { base, step, len } = line;
  // Running count of set pixels in the window [i - r, i + r].
  let count = 0;
  for (let k = 0; k <= Math.min(r, len - 1); k++) count += src[base + k * step] as number;
  for (let i = 0; i < len; i++) {
    const size = Math.min(len - 1, i + r) - Math.max(0, i - r) + 1;
    const set = max ? count > 0 : count === size;
    out[base + i * step] = set ? 1 : 0;
    if (i - r >= 0) count -= src[base + (i - r) * step] as number;
    if (i + r + 1 < len) count += src[base + (i + r + 1) * step] as number;
  }
}

function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return pass(pass(mask, w, h, r, true, false), w, h, r, false, false);
}

function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return pass(pass(mask, w, h, r, true, true), w, h, r, false, true);
}

/** The mask with every part narrower than 2r + 1 pixels taken away (a morphological opening). */
export function opening(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return r < 1 ? mask : dilate(erode(mask, w, h, r), w, h, r);
}

/** What each pixel becomes: clear, solid ink, a 50% cut, or part of the dot screen. */
const CLEAR = 0;
const SOLID = 1;
const CUT = 2;
const SCREEN = 3;

/**
 * Sorts every pixel. Solid stays solid; in soft mode a soft pixel touching solid, or in a soft
 * band narrower than one cell, is cut at 50% (this removes the anti-aliased ring that would
 * otherwise print as stray dots); in whole mode every inked pixel is screened except thin solid
 * parts, which a screen would break.
 */
function classify(img: Rgba, s: HalftoneSettings, pitchPx: number, pxPerMm: number): Uint8Array {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const solid = new Uint8Array(n);
  const soft = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3] as number;
    if (a >= SOLID_ALPHA) solid[i] = 1;
    else if (a > 0) soft[i] = 1;
  }
  const masks = { solid, soft, w, h };
  return s.mode === 'whole'
    ? classifyWhole(masks, Math.round(THIN_MM * pxPerMm))
    : classifySoft(masks, Math.max(1, Math.floor(pitchPx / 2)));
}

interface Masks {
  solid: Uint8Array;
  soft: Uint8Array;
  w: number;
  h: number;
}

/** Whole mode: every inked pixel is screened, except solid parts too thin to hold dots. */
function classifyWhole({ solid, soft, w, h }: Masks, thinPx: number): Uint8Array {
  const kind = new Uint8Array(w * h);
  const thick = opening(solid, w, h, thinPx);
  for (let i = 0; i < kind.length; i++) {
    if (solid[i] && !thick[i]) kind[i] = SOLID;
    else if (solid[i] || soft[i]) kind[i] = SCREEN;
  }
  return kind;
}

/**
 * Soft mode: solid stays solid; a soft rim next to solid, or a soft area narrower than half a
 * cell, is cut at half; the wide soft areas are screened.
 */
function classifySoft({ solid, soft, w, h }: Masks, halfCellPx: number): Uint8Array {
  const kind = new Uint8Array(w * h);
  const nearSolid = dilate(solid, w, h, 1);
  const wide = opening(soft, w, h, halfCellPx);
  for (let i = 0; i < kind.length; i++) {
    if (solid[i]) kind[i] = SOLID;
    else if (!soft[i]) kind[i] = CLEAR;
    else kind[i] = nearSolid[i] || !wide[i] ? CUT : SCREEN;
  }
  return kind;
}

/** How much ink each pixel asks for, 0 to 255 (one byte a pixel keeps large exports in memory). */
function coverage(img: Rgba, s: HalftoneSettings): Uint8Array {
  const { data } = img;
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  if (s.mode === 'soft') {
    for (let i = 0; i < n; i++) out[i] = data[i * 4 + 3] as number;
    return out;
  }
  const [sr, sg, sb] = parseHex(s.shirt);
  const [sl, sa, sbb] = toLab(sr, sg, sb);
  const cache = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    // A photo can hold millions of colours: start the cache again rather than let it grow.
    if (cache.size >= RAMP_CACHE) cache.clear();
    const r = data[i * 4] as number;
    const g = data[i * 4 + 1] as number;
    const b = data[i * 4 + 2] as number;
    const key = (r << 16) | (g << 8) | b;
    let ramp = cache.get(key);
    if (ramp === undefined) {
      const [l, a, bb] = toLab(r, g, b);
      ramp = Math.min(1, Math.hypot(l - sl, a - sa, bb - sbb) / Math.max(1, s.fadeReach));
      cache.set(key, ramp);
    }
    out[i] = Math.round((data[i * 4 + 3] as number) * s.level * ramp);
  }
  return out;
}

/** A stable number in [0, 1) for a lattice cell, so the same cells drop every time. */
function cellHash(i: number, j: number): number {
  let x = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/**
 * The clustered dot: lowest at the cell centre, highest at its corners. Round dots grow until
 * they meet at half coverage; past that the clear parts are holes at the corners that shrink.
 */
function spotValue(shape: HalftoneSettings['shape'], du: number, dv: number): number {
  const weight = shape === 'ellipse' ? ELLIPSE_WEIGHT : 1;
  return -(Math.cos(2 * Math.PI * du) + weight * Math.cos(2 * Math.PI * dv));
}

const spotTables = new Map<HalftoneSettings['shape'], Float32Array>();

/** Every spot value over a fine grid of the cell, sorted, so a value's rank is its area share. */
function spotTable(shape: HalftoneSettings['shape']): Float32Array {
  let table = spotTables.get(shape);
  if (!table) {
    table = new Float32Array(SPOT_SAMPLES * SPOT_SAMPLES);
    for (let j = 0; j < SPOT_SAMPLES; j++) {
      for (let i = 0; i < SPOT_SAMPLES; i++) {
        const du = (i + 0.5) / SPOT_SAMPLES - 0.5;
        const dv = (j + 0.5) / SPOT_SAMPLES - 0.5;
        table[j * SPOT_SAMPLES + i] = spotValue(shape, du, dv);
      }
    }
    table.sort();
    spotTables.set(shape, table);
  }
  return table;
}

/** The share of a cell that is inked before this spot (0 at the centre, 1 at the corners). */
function spot(shape: HalftoneSettings['shape'], du: number, dv: number): number {
  if (shape === 'line') return Math.abs(dv) * 2;
  const table = spotTable(shape);
  const value = spotValue(shape, du, dv);
  let lo = 0;
  let hi = table.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((table[mid] as number) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo / table.length;
}

interface Screen {
  pxPerMm: number;
  pitchPx: number;
  cos: number;
  sin: number;
  lattice: Lattice;
  /** Coverage of the smallest dot that holds, and the coverage past which the cell is solid. */
  minCov: number;
  maxCov: number;
}

function screenFor(s: HalftoneSettings, pxPerMm: number, lattice: Lattice): Screen {
  const pitchMm = 25.4 / s.lpi;
  const ratio = (mm: number): number => Math.min(1, Math.max(0, mm / pitchMm));
  // A round dot (or hole) of diameter d covers pi (d / 2)^2 of a cell; a line of width d covers d.
  const area = (d: number): number => (s.shape === 'line' ? d : (Math.PI * d * d) / 4);
  return {
    pxPerMm,
    pitchPx: pitchMm * pxPerMm,
    cos: Math.cos(lattice.angleRad),
    sin: Math.sin(lattice.angleRad),
    lattice,
    minCov: area(ratio(s.minDotMm)),
    // Dark tones print as holes; a hole narrower than the smallest gap fills in, so print solid.
    maxCov: 1 - area(ratio(s.minGapMm)),
  };
}

/** Whether a screened pixel at (x, y) is inked, given the coverage read at its cell's centre. */
function inked(
  sc: Screen,
  s: HalftoneSettings,
  x: number,
  y: number,
  cellCoverage: (cx: number, cy: number) => number | null,
  own: number,
): boolean {
  const px = x + 0.5 - sc.lattice.cx;
  const py = y + 0.5 - sc.lattice.cy;
  const u = (px * sc.cos + py * sc.sin) / sc.pitchPx;
  const v = (-px * sc.sin + py * sc.cos) / sc.pitchPx;
  const i = Math.round(u);
  const j = Math.round(v);
  // The cell's centre, back in pixels.
  const cu = i * sc.pitchPx;
  const cv = j * sc.pitchPx;
  // Where the centre is clear (at the edge of the art), the pixel's own coverage stands in.
  const c =
    cellCoverage(
      sc.lattice.cx + cu * sc.cos - cv * sc.sin,
      sc.lattice.cy + cu * sc.sin + cv * sc.cos,
    ) ?? own;
  if (c <= 0) return false;
  if (c >= sc.maxCov) return true;
  let cov = c;
  if (c < sc.minCov) {
    // Too small to hold: print the smallest dot that holds, in a share of the cells.
    if (cellHash(i, j) >= c / sc.minCov) return false;
    cov = sc.minCov;
  }
  return spot(s.shape, u - i, v - j) < cov;
}

/** Where a pixel's lattice cell is: a key for the cell and its centre in pixels. */
function cellAt(sc: Screen, x: number, y: number): { key: number; x: number; y: number } {
  const px = x + 0.5 - sc.lattice.cx;
  const py = y + 0.5 - sc.lattice.cy;
  const i = Math.round((px * sc.cos + py * sc.sin) / sc.pitchPx);
  const j = Math.round((-px * sc.sin + py * sc.cos) / sc.pitchPx);
  const cu = i * sc.pitchPx;
  const cv = j * sc.pitchPx;
  return {
    key: (i + CELL_OFFSET) * CELL_SPAN + (j + CELL_OFFSET),
    x: sc.lattice.cx + cu * sc.cos - cv * sc.sin,
    y: sc.lattice.cy + cu * sc.sin + cv * sc.cos,
  };
}

/**
 * The alpha-weighted mean colour within `r` px of a cell centre, packed as 0xRRGGBB. A faint pixel
 * read back from a canvas keeps only a few colours (it was stored premultiplied), so a dot there
 * takes the colour its neighbourhood shows; the weighting lets the opaque pixels lead.
 */
function cellColour(img: Rgba, cx: number, cy: number, r: number): number | null {
  const { width: w, height: h, data } = img;
  let sum = 0;
  let red = 0;
  let green = 0;
  let blue = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, Math.ceil(cx + r)); x++) {
      const k = (y * w + x) * 4;
      const a = data[k + 3] as number;
      sum += a;
      red += (data[k] as number) * a;
      green += (data[k + 1] as number) * a;
      blue += (data[k + 2] as number) * a;
    }
  }
  if (sum === 0) return null;
  return (Math.round(red / sum) << 16) | (Math.round(green / sum) << 8) | Math.round(blue / sum);
}

/** A copy of the image, halftoned (see `screenInPlace`). */
export function halftone(img: Rgba, s: HalftoneSettings, pxPerMm: number, lattice?: Lattice): Rgba {
  const copy: Rgba = {
    width: img.width,
    height: img.height,
    data: new Uint8ClampedArray(img.data),
  };
  screenInPlace(copy, s, pxPerMm, lattice);
  return copy;
}

const OFF = 0;
const ON = 1;
/** Inked, but faint in the source: its colour comes from its cell (see `cellColour`). */
const ON_FAINT = 2;

/** Decides every pixel before any is written, so the colour of a faint dot reads clean pixels. */
function decide(
  img: Rgba,
  s: HalftoneSettings,
  sc: Screen,
): { state: Uint8Array; colours: Map<number, number | null> } {
  const { width: w, height: h, data } = img;
  const kind = classify(img, s, sc.pitchPx, sc.pxPerMm);
  const cov = coverage(img, s);
  const cellCoverage = (cx: number, cy: number): number | null => {
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) return null;
    const k = Math.floor(cy) * w + Math.floor(cx);
    if (kind[k] === CLEAR) return null;
    return kind[k] === SOLID ? 1 : (cov[k] as number) / 255;
  };
  const state = new Uint8Array(w * h);
  const colours = new Map<number, number | null>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      const t = kind[k] as number;
      const dotted = t === SCREEN && inked(sc, s, x, y, cellCoverage, (cov[k] as number) / 255);
      state[k] = stateOf(t, data[k * 4 + 3] as number, dotted);
      if (state[k] !== ON_FAINT) continue;
      const cell = cellAt(sc, x, y);
      if (!colours.has(cell.key)) {
        colours.set(cell.key, cellColour(img, cell.x, cell.y, sc.pitchPx * 0.75));
      }
    }
  }
  return { state, colours };
}

/** One pixel's state from its kind, its alpha and whether a dot covers it. */
function stateOf(kind: number, alpha: number, dotted: boolean): number {
  if (dotted) return alpha < FAINT_ALPHA ? ON_FAINT : ON;
  return kind === SOLID || (kind === CUT && alpha >= 128) ? ON : OFF;
}

/**
 * Halftones the image in place: afterwards alpha is only 0 or 255, and every inked pixel keeps its
 * own colour at full strength (a faint one takes its cell's colour, see `cellColour`).
 *
 * Args:
 *   img: Straight RGBA pixels of the design.
 *   s: The halftone settings.
 *   pxPerMm: The image's pixels per millimetre at its printed size.
 *   lattice: Where the dot lattice sits; by default at the image centre, at the screen angle.
 */
export function screenInPlace(
  img: Rgba,
  s: HalftoneSettings,
  pxPerMm: number,
  lattice?: Lattice,
): void {
  const { width: w, height: h, data } = img;
  const at: Lattice = lattice ?? {
    cx: w / 2,
    cy: h / 2,
    angleRad: (s.angleDeg * Math.PI) / 180,
  };
  const sc = screenFor(s, pxPerMm, at);
  const { state, colours } = decide(img, s, sc);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (state[k] === OFF) {
        data.fill(0, k * 4, k * 4 + 4);
        continue;
      }
      data[k * 4 + 3] = 255;
      const colour = state[k] === ON_FAINT ? colours.get(cellAt(sc, x, y).key) : null;
      if (colour === null || colour === undefined) continue;
      data[k * 4] = colour >> 16;
      data[k * 4 + 1] = (colour >> 8) & 255;
      data[k * 4 + 2] = colour & 255;
    }
  }
}

/** True when every pixel is fully clear or fully solid. */
export function isBinaryAlpha(img: Rgba): boolean {
  for (let i = 3; i < img.data.length; i += 4) {
    const a = img.data[i] as number;
    if (a !== 0 && a !== 255) return false;
  }
  return true;
}
