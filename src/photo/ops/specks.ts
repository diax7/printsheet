/**
 * Faint specks: small groups of barely visible pixels, often left by a background removal or a
 * scan. DTF puts glue and powder under any pixel with ink, so each speck prints as a stray dot.
 */
import { FAINT_ALPHA_MAX } from '@/image/trim';
import type { Rgba } from '@/photo/types';

export interface SpecksSettings {
  /** A group is a speck only when none of its pixels is stronger than this alpha (1 to 254). */
  maxAlpha: number;
  /** ...and it holds at most this many pixels (1 to `MAX_SPECK_AREA`). */
  maxArea: number;
}

export const MAX_SPECK_AREA = 100_000;

/** A growable stack of pixel indices, so a large faint haze needs no stack the image's size. */
class IndexStack {
  private items = new Int32Array(1024);
  size = 0;

  push(k: number): void {
    if (this.size === this.items.length) {
      const grown = new Int32Array(this.items.length * 2);
      grown.set(this.items);
      this.items = grown;
    }
    this.items[this.size++] = k;
  }

  pop(): number {
    return this.items[--this.size] as number;
  }
}

interface Group {
  /** The group's pixels while it can still be a speck; dropped once it cannot. */
  members: number[];
  speck: boolean;
  /** Its strongest alpha. */
  peak: number;
}

/**
 * Pushes the unseen faint neighbours of pixel k (8-connected) onto `stack`. Returns false when
 * strong ink touches k: the group is then part of that ink (an anti-aliased edge), not a speck.
 */
function spread(
  img: Rgba,
  k: number,
  s: SpecksSettings,
  seen: Uint8Array,
  stack: IndexStack,
): boolean {
  const { width: w, height: h, data } = img;
  const x = k % w;
  const y = (k - x) / w;
  let alone = true;
  for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
    for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
      const n = ny * w + nx;
      const a = data[n * 4 + 3] as number;
      if (a > s.maxAlpha) alone = false;
      else if (a > 0 && !seen[n]) {
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return alone;
}

/** Walks the faint pixels 8-connected to `seed`, marking them in `seen`. */
function walk(img: Rgba, seed: number, s: SpecksSettings, seen: Uint8Array): Group {
  const group: Group = { members: [], speck: true, peak: 0 };
  const stack = new IndexStack();
  seen[seed] = 1;
  stack.push(seed);
  while (stack.size > 0) {
    const k = stack.pop();
    group.peak = Math.max(group.peak, img.data[k * 4 + 3] as number);
    const alone = spread(img, k, s, seen, stack);
    group.speck &&= alone && group.members.length < s.maxArea;
    // Once the group cannot be a speck, only its marking in `seen` matters.
    if (group.speck) group.members.push(k);
    else group.members.length = 0;
  }
  return group;
}

/** Whether pixel k starts a new walk: faint, inked and not yet part of a group. */
const isSeed = (data: Uint8ClampedArray, k: number, s: SpecksSettings, seen: Uint8Array): boolean =>
  !seen[k] && (data[k * 4 + 3] as number) > 0 && (data[k * 4 + 3] as number) <= s.maxAlpha;

/**
 * Clears the specks in place: each 8-connected group of inked pixels whose pixels all have
 * alpha at most `maxAlpha` and that holds at most `maxArea` pixels. Returns how many groups it
 * cleared that Done would have kept (any pixel above the faint level Done clears anyway).
 *
 * On a downscaled preview (`scale` below 1) it does nothing: averaging turns a small strong dot
 * into a faint one, so the preview would show a removal that Done does not make.
 */
export function applySpecks(img: Rgba, s: SpecksSettings, scale = 1): number {
  if (scale < 1) return 0;
  const { width: w, height: h, data } = img;
  const seen = new Uint8Array(w * h);
  let cleared = 0;
  for (let k = 0; k < w * h; k++) {
    if (!isSeed(data, k, s, seen)) continue;
    const group = walk(img, k, s, seen);
    for (const m of group.members) data.fill(0, m * 4, m * 4 + 4);
    if (group.speck && group.peak > FAINT_ALPHA_MAX) cleared++;
  }
  return cleared;
}
