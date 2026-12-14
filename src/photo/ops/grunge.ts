/**
 * Grunge: a worn, distressed look made of holes in the art. DTF prints a pixel or not, so a hole
 * is a pixel made clear: alpha becomes 0 or stays as it was, never a fade, which would print as
 * haze. The noise is read at root-original points, so the preview and Done show one pattern, and
 * its cell is chosen in mm, so the printed grain is the same at any resolution.
 */
import type { Rgba } from '@/photo/types';

export interface GrungeSettings {
  /** How much of the art the holes take, 1 to 100. */
  amount: number;
  /** The noise cell, in root pixels (the tool turns its mm into these). */
  cell: number;
  /** Which pattern: the same seed gives the same holes. */
  seed: number;
}

export const MAX_GRUNGE_CELL = 4000;
export const MAX_GRUNGE_SEED = 2 ** 31 - 1;

/** An image pixel's centre in root-original pixels. */
export type RootPoint = (x: number, y: number) => [number, number];

/** A value from 0 to 1 for a lattice point, the same for the same seed. */
function lattice(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth value noise at a point measured in cells. */
function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const top = lattice(ix, iy, seed) + (lattice(ix + 1, iy, seed) - lattice(ix, iy, seed)) * fx;
  const below =
    lattice(ix, iy + 1, seed) + (lattice(ix + 1, iy + 1, seed) - lattice(ix, iy + 1, seed)) * fx;
  return top + (below - top) * fy;
}

/** The grunge noise at a root-original point: a coarse layer and a fine one for grit. */
export function grungeNoise(x: number, y: number, s: GrungeSettings): number {
  const coarse = valueNoise(x / s.cell, y / s.cell, s.seed);
  const fine = valueNoise((x * 3) / s.cell, (y * 3) / s.cell, s.seed + 1);
  return coarse * 0.65 + fine * 0.35;
}

/** The noise bunches around 0.5, close to a normal curve with this spread (measured). */
const NOISE_SPREAD = 0.16;

/** The share of noise values under n, by the normal curve (Abramowitz and Stegun 7.1.26). */
function shareUnder(n: number): number {
  const z = Math.abs(n - 0.5) / (NOISE_SPREAD * Math.SQRT2);
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    t * (0.2548296 + t * (-0.28449674 + t * (1.4214137 + t * (-1.453152 + t * 1.0614054))));
  const erf = 1 - poly * Math.exp(-z * z);
  return n < 0.5 ? (1 - erf) / 2 : (1 + erf) / 2;
}

/** The noise level under which about amount% of the art falls, so the slider reads as a share. */
export function grungeCut(amount: number): number {
  if (amount >= 100) return Infinity;
  const want = amount / 100;
  let low = 0;
  let high = 1;
  for (let k = 0; k < 30; k++) {
    const mid = (low + high) / 2;
    if (shareUnder(mid) < want) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** Makes the holes in place: an inked pixel whose noise is under the amount's cut becomes clear. */
export function applyGrunge(img: Rgba, s: GrungeSettings, at: RootPoint): void {
  const { width: w, height: h, data } = img;
  const cut = grungeCut(s.amount);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] === 0) continue;
      const [rx, ry] = at(x, y);
      if (grungeNoise(rx, ry, s) < cut) {
        data.fill(0, i, i + 4);
      }
    }
  }
}
