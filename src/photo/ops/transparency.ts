/**
 * The transparency fixer. DTF prints a pixel or not: a half-transparent pixel prints as a weak,
 * washed-out patch. This finds those soft pixels and either makes them solid (at or above a
 * threshold) or clear, or removes every soft pixel. For a large soft area (a glow, a shadow)
 * halftone is the better fix, and the tool offers it.
 */
import { erode } from '@/photo/halftone';
import type { Rgba } from '@/photo/types';

export interface TransparencySettings {
  /** `show` paints soft pixels magenta on the preview only; it is never saved. */
  mode: 'solid' | 'remove' | 'show';
  /** For `solid`: from this alpha (1 to 254) a soft pixel becomes solid, below it clear. */
  threshold: number;
}

export const DEFAULT_THRESHOLD = 128;
const MAGENTA = [255, 0, 255, 255] as const;

/** A soft pixel is part of a wide soft area when no clear or solid pixel is this close. */
export const WIDE_SOFT_RADIUS = 2;

/** Pixels neither clear nor solid, those of them in wide soft areas, and pixels with any ink. */
export interface SoftCount {
  soft: number;
  /** Soft pixels with no clear or solid pixel within `WIDE_SOFT_RADIUS`: a glow, not an edge. */
  wide: number;
  inked: number;
}

export function softCount(img: Rgba): SoftCount {
  const { width: w, height: h, data } = img;
  const softMask = new Uint8Array(w * h);
  let soft = 0;
  let inked = 0;
  for (let k = 0; k < w * h; k++) {
    const a = data[k * 4 + 3] as number;
    if (a > 0) inked++;
    if (a > 0 && a < 255) {
      soft++;
      softMask[k] = 1;
    }
  }
  if (soft === 0) return { soft, wide: 0, inked };
  let wide = 0;
  for (const v of erode(softMask, w, h, WIDE_SOFT_RADIUS)) wide += v;
  return { soft, wide, inked };
}

/** Fixes (or, for `show`, marks) the soft pixels in place. */
export function applyTransparency(img: Rgba, s: TransparencySettings): void {
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] as number;
    if (a === 0 || a === 255) continue;
    if (s.mode === 'show') data.set(MAGENTA, i);
    else if (s.mode === 'solid' && a >= s.threshold) data[i + 3] = 255;
    else data.fill(0, i, i + 4);
  }
}
