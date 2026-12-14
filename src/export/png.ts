/**
 * Renders the sheet as a transparent PNG at a chosen DPI, strip by strip (see png-stream.ts).
 * Runs in the export worker. Each image is decoded only when the first strip that needs it is
 * reached, at the size it is printed, and released after the last strip that needs it.
 */
import { screenBox, screenDesign, screenKey } from '@/export/halftone-pass';
import { encodePng } from '@/export/png-stream';
import { contentLengthMm, footprint, sheetLengthMm } from '@/model/geometry';
import { mmToPx } from '@/model/units';
import type { Design, ImageAsset, Sheet } from '@/model/types';

/** Chromium canvases larger than this on a side come back blank instead of failing. */
export const MAX_CANVAS_SIDE = 32000;
/** Pixels per strip: keeps each strip's raw pixels around 64 MB. */
export const STRIP_AREA = 16_777_216;

export interface PngSize {
  widthPx: number;
  heightPx: number;
}

export function pngSize(sheet: Sheet, dpi: number): PngSize {
  const lengthMm = Math.max(sheetLengthMm(sheet), contentLengthMm(sheet.designs));
  return {
    widthPx: Math.round(mmToPx(sheet.settings.sheetWidthMm, dpi)),
    heightPx: Math.max(1, Math.round(mmToPx(lengthMm, dpi))),
  };
}

/** Why a PNG at this DPI cannot be made, or null when it can. */
export function pngBlocker(sheet: Sheet, dpi: number): string | null {
  const { widthPx } = pngSize(sheet, dpi);
  if (widthPx > MAX_CANVAS_SIDE) {
    return `At ${dpi} DPI the image would be ${widthPx} px wide, more than a browser can draw. Choose a lower DPI or export a PDF.`;
  }
  return null;
}

interface Placement {
  design: Design;
  top: number;
  bottom: number;
}

/**
 * Decoded images for the strips: each decoded once, at the largest size it prints, when the
 * first strip needs it, and closed after the last strip that needs it.
 */
class StripImages {
  private readonly bitmaps = new Map<string, Promise<ImageBitmap>>();
  private readonly lastRow = new Map<string, number>();
  private readonly neededPx = new Map<string, { w: number; h: number }>();
  /** Screened bitmaps of halftoned designs, shared by copies (see `screenKey`). */
  private readonly screened = new Map<string, Promise<ImageBitmap>>();
  private readonly lastScreenRow = new Map<string, number>();

  constructor(
    private readonly assets: ReadonlyMap<string, ImageAsset>,
    private readonly placements: readonly Placement[],
    readonly dpi: number,
  ) {
    const pxPerMm = dpi / 25.4;
    for (const p of placements) {
      if (p.design.halftone) {
        const key = screenKey(p.design);
        this.lastScreenRow.set(key, Math.max(this.lastScreenRow.get(key) ?? 0, p.bottom));
        continue;
      }
      const id = p.design.assetId;
      this.lastRow.set(id, Math.max(this.lastRow.get(id) ?? 0, p.bottom));
      const n = this.neededPx.get(id) ?? { w: 0, h: 0 };
      this.neededPx.set(id, {
        w: Math.max(n.w, p.design.widthMm * pxPerMm),
        h: Math.max(n.h, p.design.heightMm * pxPerMm),
      });
    }
  }

  private asset(assetId: string): ImageAsset {
    const asset = this.assets.get(assetId);
    if (!asset) throw new Error('An image used on the sheet is missing.');
    return asset;
  }

  bitmap(assetId: string): Promise<ImageBitmap> {
    const existing = this.bitmaps.get(assetId);
    if (existing) return existing;
    const asset = this.asset(assetId);
    const need = this.neededPx.get(assetId) ?? { w: asset.widthPx, h: asset.heightPx };
    // Decode at the printed size when that is smaller than the original; never enlarge.
    const scale = Math.min(1, Math.max(need.w / asset.widthPx, need.h / asset.heightPx));
    const created =
      scale < 1
        ? createImageBitmap(asset.blob, {
            resizeWidth: Math.max(1, Math.ceil(asset.widthPx * scale)),
            resizeHeight: Math.max(1, Math.ceil(asset.heightPx * scale)),
            resizeQuality: 'high',
          })
        : createImageBitmap(asset.blob);
    this.bitmaps.set(assetId, created);
    return created;
  }

  screen(d: Design): Promise<ImageBitmap> {
    const key = screenKey(d);
    const existing = this.screened.get(key);
    if (existing) return existing;
    const created = screenDesign(d, this.asset(d.assetId), this.dpi).then((s) =>
      createImageBitmap(new ImageData(s.rgba, s.box.width, s.box.height)),
    );
    this.screened.set(key, created);
    return created;
  }

  /** Closes every image no strip from row `y` on needs. */
  async release(y: number): Promise<void> {
    for (const [assetId, last] of this.lastRow) {
      if (last < y && this.bitmaps.has(assetId)) {
        (await this.bitmaps.get(assetId))?.close();
        this.bitmaps.delete(assetId);
        this.lastRow.delete(assetId);
      }
    }
    for (const [key, pending] of this.screened) {
      if ((this.lastScreenRow.get(key) ?? 0) < y) {
        (await pending).close();
        this.screened.delete(key);
      }
    }
  }

  placementDesign(index: number): Design {
    return (this.placements[index] as Placement).design;
  }

  async closeAll(): Promise<void> {
    for (const pending of this.bitmaps.values()) (await pending.catch(() => null))?.close();
    for (const pending of this.screened.values()) (await pending.catch(() => null))?.close();
  }
}

function strip2d(widthPx: number, rows: number): OffscreenCanvasRenderingContext2D {
  const canvas = new OffscreenCanvas(widthPx, rows);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot draw the PNG here.');
  // Sentinel: an oversized canvas returns blank pixels instead of an error. Prove this one works.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(widthPx - 1, rows - 1, 1, 1);
  if (ctx.getImageData(widthPx - 1, rows - 1, 1, 1).data[3] !== 255) {
    throw new Error(
      'This sheet is too large for the browser to draw as one PNG. Choose a lower DPI or export a PDF.',
    );
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** Draws one design into the strip that starts at row `y0`. */
async function drawPlacement(
  ctx: OffscreenCanvasRenderingContext2D,
  images: StripImages,
  index: number,
  strip: { y0: number; widthPx: number; pxPerMm: number; mirror: boolean },
): Promise<void> {
  const d = images.placementDesign(index);
  if (strip.mirror) ctx.setTransform(-1, 0, 0, 1, strip.widthPx, 0);
  else ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (d.halftone) {
    // Pixel for pixel: whole-pixel offsets, no scaling and no smoothing keep the dots exact.
    const box = screenBox(d, images.dpi);
    const image = await images.screen(d);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, box.left, box.top - strip.y0);
    ctx.imageSmoothingEnabled = true;
    return;
  }
  const image = await images.bitmap(d.assetId);
  ctx.translate(0, -strip.y0);
  ctx.scale(strip.pxPerMm, strip.pxPerMm);
  ctx.translate(d.xMm, d.yMm);
  ctx.rotate((d.angleDeg * Math.PI) / 180);
  ctx.scale(d.flipX ? -1 : 1, d.flipY ? -1 : 1);
  ctx.drawImage(image, -d.widthMm / 2, -d.heightMm / 2, d.widthMm, d.heightMm);
}

export async function renderPng(
  sheet: Sheet,
  assets: ReadonlyMap<string, ImageAsset>,
  opts: { dpi: number; mirror: boolean },
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const blocker = pngBlocker(sheet, opts.dpi);
  if (blocker) throw new Error(blocker);
  const { widthPx, heightPx } = pngSize(sheet, opts.dpi);
  const pxPerMm = opts.dpi / 25.4;
  const rowsPerStrip = Math.max(1, Math.min(heightPx, Math.floor(STRIP_AREA / widthPx)));
  const ctx = strip2d(widthPx, rowsPerStrip);

  const placements: Placement[] = sheet.designs.map((design) => {
    if (design.halftone) {
      const box = screenBox(design, opts.dpi);
      return { design, top: box.top, bottom: box.top + box.height };
    }
    const box = footprint(design);
    return { design, top: Math.floor(box.minY * pxPerMm), bottom: Math.ceil(box.maxY * pxPerMm) };
  });
  const images = new StripImages(assets, placements, opts.dpi);

  return encodePng({
    width: widthPx,
    height: heightPx,
    dpi: opts.dpi,
    rowsPerStrip,
    ...(onProgress ? { onProgress } : {}),
    renderStrip: async (y0, rows) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, widthPx, rowsPerStrip);
      const strip = { y0, widthPx, pxPerMm, mirror: opts.mirror };
      for (const [index, p] of placements.entries()) {
        if (p.bottom < y0 || p.top >= y0 + rows) continue;
        await drawPlacement(ctx, images, index, strip);
      }
      await images.release(y0 + rows);
      return ctx.getImageData(0, 0, widthPx, rows).data;
    },
  }).finally(() => images.closeAll());
}
