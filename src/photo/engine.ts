/**
 * The Photo Editor's pixel engine: it holds the root original once, with two small copies for
 * live previews, and replays recipes on them. It runs inside the editor worker, or on the main
 * thread when no worker can start; both use this same class.
 */
import { encodePng } from '@/export/png-stream';
import { sha256 } from '@/image/hash';
import { clearFaintPixels, hasTransparentPixelsIn, trimBounds } from '@/image/trim';
import { planFixes, type Fix, type FixFacts } from '@/photo/fix-for-print';
import { maskFromRgba, type MaskCells } from '@/model/mask';
import { screenInPlace, type HalftoneSettings } from '@/photo/halftone';
import { downscale } from '@/photo/ops/geometry';
import { softCount, type SoftCount } from '@/photo/ops/transparency';
import { replay } from '@/photo/recipe';
import type { EditStep, PixelRect, Rgba, StepResult } from '@/photo/types';

/** Longest side of the live preview while a control rests, and while it moves. */
export const PREVIEW_SIDE = 1600;
export const DRAFT_SIDE = 1200;

export type PreviewQuality = 'rest' | 'draft';

/** Dots on the preview: the settings, and the printed millimetres per root-original pixel. */
export interface PreviewDots {
  settings: HalftoneSettings;
  mmPerRootPx: number;
}

const STRIP_ROWS = 256;

export const NOTHING_LEFT_MESSAGE = 'Nothing left to print. Undo the last step.';

/** A finished edit, made ready for the sheet the way an import is. */
export interface Finished {
  /** The trimmed result as a 300 DPI PNG, and the hash of its bytes. */
  png: Blob;
  hash: string;
  widthPx: number;
  heightPx: number;
  hasTransparency: boolean;
  mask: MaskCells;
  /** Where the trimmed image sat in the recipe's result. */
  trim: PixelRect;
}

interface Scaled {
  image: Rgba;
  scale: number;
}

export class PhotoEngine {
  private readonly scaled = new Map<PreviewQuality, Scaled>();
  private counted: { key: string; count: SoftCount } | null = null;
  private planned: { key: string; fixes: Fix[] } | null = null;

  constructor(private readonly root: Rgba) {}

  get size(): { w: number; h: number } {
    return { w: this.root.width, h: this.root.height };
  }

  private previewRoot(quality: PreviewQuality): Scaled {
    let found = this.scaled.get(quality);
    if (!found) {
      const side = quality === 'rest' ? PREVIEW_SIDE : DRAFT_SIDE;
      const scale = Math.min(1, side / Math.max(this.root.width, this.root.height));
      found = { image: scale < 1 ? downscale(this.root, scale) : this.root, scale };
      this.scaled.set(quality, found);
    }
    return found;
  }

  /** The recipe on a small copy, for the live preview; with `dots`, screened at the true pitch. */
  preview(steps: readonly EditStep[], quality: PreviewQuality, dots?: PreviewDots): StepResult {
    const { image, scale } = this.previewRoot(quality);
    // Replay always works on its own copy, so screening it in place leaves the root alone.
    const result = replay(image, steps, { scale });
    if (dots) screenInPlace(result.image, dots.settings, result.scale / dots.mmPerRootPx);
    return result;
  }

  /**
   * Soft and inked pixels of the recipe at full size, after the faint haze is cleared as Done
   * clears it: counted on the preview, a shrunk hard edge would look soft.
   */
  softCount(steps: readonly EditStep[]): SoftCount {
    // Opening Transparency again on the same steps asks again: a full-size replay is slow on a
    // phone, so the last answer is kept.
    const key = JSON.stringify(steps);
    if (this.counted?.key === key) return this.counted.count;
    const { image } = replay(this.root, steps, { scale: 1 });
    clearFaintPixels(image.data);
    const count = softCount(image);
    this.counted = { key, count };
    return count;
  }

  /**
   * What Fix for print proposes for the recipe, read at full size (see `planFixes`). The last
   * answer is kept, so opening the tool again on the same steps is instant.
   */
  fixes(steps: readonly EditStep[], facts: FixFacts): Fix[] {
    const key = JSON.stringify([steps, facts]);
    if (this.planned?.key === key) return this.planned.fixes;
    const fixes = planFixes(replay(this.root, steps, { scale: 1 }).image, facts);
    this.planned = { key, fixes };
    return fixes;
  }

  /**
   * The recipe at full size, then the import pipeline: the faint haze cleared, clear margins
   * trimmed, transparency and the ink mask read, and the trimmed pixels encoded as a PNG.
   */
  async finish(steps: readonly EditStep[]): Promise<Finished> {
    const { width, data } = replay(this.root, steps, { scale: 1 }).image;
    const height = data.length / 4 / width;
    clearFaintPixels(data);
    const trim = trimBounds(data, width, height);
    if (!trim) throw new Error(NOTHING_LEFT_MESSAGE);
    const png = await encodePng({
      width: trim.w,
      height: trim.h,
      dpi: 300,
      rowsPerStrip: STRIP_ROWS,
      renderStrip: async (y0, rows) => {
        const strip = new Uint8ClampedArray(trim.w * rows * 4);
        for (let r = 0; r < rows; r++) {
          const from = ((trim.y + y0 + r) * width + trim.x) * 4;
          strip.set(data.subarray(from, from + trim.w * 4), r * trim.w * 4);
        }
        return strip;
      },
    });
    return {
      png,
      hash: await sha256(png),
      widthPx: trim.w,
      heightPx: trim.h,
      hasTransparency: hasTransparentPixelsIn(data, width, trim),
      mask: maskFromRgba(data, width, trim),
      trim,
    };
  }
}
