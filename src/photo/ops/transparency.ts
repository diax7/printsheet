/**
 * The transparency fixer. DTF prints a pixel or not: a half-transparent pixel prints as a weak,
 * washed-out patch. This finds those soft pixels and either makes them solid (at or above a
 * threshold) or clear, or removes every soft pixel. For a large soft area (a glow, a shadow)
 * halftone is the better fix, and the tool offers it.
 */
import type { Rgba } from '@/photo/types';

export interface TransparencySettings {
  /** `show` paints soft pixels magenta on the preview only; it is never saved. */
  mode: 'solid' | 'remove' | 'show';
  /** For `solid`: from this alpha (1 to 254) a soft pixel becomes solid, below it clear. */
  threshold: number;
}

export const DEFAULT_THRESHOLD = 128;
const MAGENTA = [255, 0, 255, 255] as const;

/** Soft pixels (0 < alpha < 255) and all inked pixels, counted. */
/** Pixels neither clear nor solid, and pixels with any ink. */
export interface SoftCount {
  soft: number;
  inked: number;
}

export function softCount(img: Rgba): SoftCount {
  let soft = 0;
  let inked = 0;
  for (let i = 3; i < img.data.length; i += 4) {
    const a = img.data[i] as number;
    if (a > 0) inked++;
    if (a > 0 && a < 255) soft++;
  }
  return { soft, inked };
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
