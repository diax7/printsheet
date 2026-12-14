/**
 * Halftone in the export, with no resample after the dots are made. A halftoned design is drawn,
 * turned and flipped, into its own bitmap lined up with the sheet's pixel grid at the export DPI,
 * and screened there. The PNG copies that bitmap pixel for pixel; the PDF embeds it unturned at
 * exactly its size. Any later resample would bring back soft pixels and change the dot size.
 *
 * The dot lattice is anchored to the design (its centre, at its angle plus the screen angle), so
 * the PNG and the PDF of the same design at the same DPI carry the same dots.
 */
import { MAX_IMPORT_AREA } from '@/image/limits';
import type { Design, ExportOptions, ImageAsset } from '@/model/types';
import { halftoneKey, screenInPlace, type Lattice } from '@/photo/halftone';

/** The most pixels one screened bitmap may have on a phone (provisional, see the plan). */
export const PHONE_SCREEN_AREA = 16_777_216;
/**
 * The most pixels one screened bitmap may have on a computer. Drawing holds the decoded image,
 * the canvas and the read-back pixels (about 12 bytes a pixel); the first two are freed before
 * screening, which holds the pixels plus about 7 bytes of masks (11 bytes a pixel). So 64 MP
 * peaks near 770 MB, inside the 920 MB the spike ran at. A 40 × 50 cm design fits at 300 DPI;
 * at 600 DPI it is refused with the largest size that fits.
 */
export const COMPUTER_SCREEN_AREA = Math.min(MAX_IMPORT_AREA, 64_000_000);

/** Where a design's screened bitmap sits on the sheet, in pixels at the export DPI. */
export interface ScreenBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A screened design: its place on the sheet and its pixels (alpha only 0 or 255). */
export interface Screened {
  box: ScreenBox;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

/** The DPI a PDF screens halftoned designs at: its image limit, or 600 for "original". */
export function pdfScreenDpi(pdfMaxDpi: ExportOptions['pdfMaxDpi']): number {
  return pdfMaxDpi === 'original' ? 600 : pdfMaxDpi;
}

/** The DPI halftoned designs are screened at: the PNG's DPI, or the PDF's (`pdfScreenDpi`). */
export function halftoneDpi(
  options: Pick<ExportOptions, 'format' | 'pngDpi' | 'pdfMaxDpi'>,
): number {
  return options.format === 'png' ? options.pngDpi : pdfScreenDpi(options.pdfMaxDpi);
}

/**
 * The sheet pixels a design's dots cover at `dpi`: a box around its turned outline, centred on
 * the design's centre snapped to the nearest whole pixel (at most 0.04 mm at 300 DPI). Snapping
 * makes the screened bitmap depend only on the design's size, angle, flips and look, never on
 * where it sits, so every copy shares one render and PNG and PDF place it on the same pixels.
 */
export function screenBox(d: Design, dpi: number): ScreenBox {
  const pxPerMm = dpi / 25.4;
  // From size and angle only: worked out from the placed outline, float noise at a whole-pixel
  // half-extent would give copies at other places a box one pixel bigger.
  const a = (d.angleDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  const half = (mm: number): number => Math.ceil(mm * pxPerMm - 1e-6) + 1;
  // One pixel of margin holds the anti-aliased edge.
  const halfW = half((d.widthMm * cos + d.heightMm * sin) / 2);
  const halfH = half((d.widthMm * sin + d.heightMm * cos) / 2);
  return {
    left: Math.round(d.xMm * pxPerMm) - halfW,
    top: Math.round(d.yMm * pxPerMm) - halfH,
    width: halfW * 2,
    height: halfH * 2,
  };
}

/** Designs with the same key screen to the same pixels, so one render serves them all. */
export function screenKey(d: Design): string {
  const { assetId, widthMm, heightMm, angleDeg, flipX, flipY, halftone } = d;
  const dots = halftone ? halftoneKey(halftone) : null;
  return JSON.stringify([assetId, widthMm, heightMm, angleDeg, flipX, flipY, dots]);
}

/**
 * The lattice in the screened bitmap: at the (snapped) design centre, turned with the design. A
 * single flip mirrors the art, so the screen angle turns the other way.
 */
export function exportLattice(d: Design, box: ScreenBox): Lattice {
  const screen = d.halftone?.angleDeg ?? 0;
  const angle = d.angleDeg + (d.flipX !== d.flipY ? -screen : screen);
  return { cx: box.width / 2, cy: box.height / 2, angleRad: (angle * Math.PI) / 180 };
}

/**
 * Why a halftoned design cannot be screened at this DPI, or null. The message names the largest
 * size that fits, with the design's proportions.
 *
 * Args:
 *   designs: The designs to export.
 *   dpi: The screening DPI (`halftoneDpi`).
 *   maxArea: The most pixels one screened bitmap may have on this device.
 */
export function halftoneBlocker(
  designs: readonly Design[],
  dpi: number,
  maxArea: number,
): string | null {
  for (const d of designs) {
    if (!d.halftone) continue;
    const box = screenBox(d, dpi);
    const area = box.width * box.height;
    if (area <= maxArea) continue;
    // The box grows with the square of the size; one step under the ratio stays inside it.
    const k = Math.sqrt(maxArea / area) * 0.995;
    const cm = (mm: number): string => (Math.floor(mm * k) / 10).toFixed(1);
    return `"${d.name}" is too large to print as dots at ${dpi} DPI. Largest at ${dpi} DPI: ${cm(d.widthMm)} × ${cm(d.heightMm)} cm.`;
  }
  return null;
}

/** The image decoded at the size it prints at `dpi`, never larger than the original. */
function decodeForPrint(asset: ImageAsset, d: Design, dpi: number): Promise<ImageBitmap> {
  const pxPerMm = dpi / 25.4;
  const scale = Math.min(
    1,
    Math.max((d.widthMm * pxPerMm) / asset.widthPx, (d.heightMm * pxPerMm) / asset.heightPx),
  );
  if (scale >= 1) return createImageBitmap(asset.blob);
  return createImageBitmap(asset.blob, {
    resizeWidth: Math.max(1, Math.ceil(asset.widthPx * scale)),
    resizeHeight: Math.max(1, Math.ceil(asset.heightPx * scale)),
    resizeQuality: 'high',
  });
}

/**
 * Draws the design into its sheet-aligned bitmap at `dpi` and screens it. Runs in the export
 * worker (it needs OffscreenCanvas).
 */
export async function screenDesign(d: Design, asset: ImageAsset, dpi: number): Promise<Screened> {
  const settings = d.halftone;
  if (!settings) throw new Error(`"${d.name}" has no halftone to print.`);
  const box = screenBox(d, dpi);
  const pxPerMm = dpi / 25.4;
  const rgba = await drawForPrint(d, asset, box, dpi);
  screenInPlace(
    { width: box.width, height: box.height, data: rgba },
    settings,
    pxPerMm,
    exportLattice(d, box),
  );
  return { box, rgba };
}

/**
 * The design drawn, turned and flipped, into its sheet-aligned box at `dpi`. The decoded image
 * and the canvas are freed before it returns, so screening holds only the pixels it works on.
 */
async function drawForPrint(
  d: Design,
  asset: ImageAsset,
  box: ScreenBox,
  dpi: number,
): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const pxPerMm = dpi / 25.4;
  const image = await decodeForPrint(asset, d, dpi);
  const canvas = new OffscreenCanvas(box.width, box.height);
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('This browser cannot draw the dots here.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // The design's centre sits exactly at the bitmap's centre (see `screenBox`).
    ctx.translate(box.width / 2, box.height / 2);
    ctx.scale(pxPerMm, pxPerMm);
    ctx.rotate((d.angleDeg * Math.PI) / 180);
    ctx.scale(d.flipX ? -1 : 1, d.flipY ? -1 : 1);
    ctx.drawImage(image, -d.widthMm / 2, -d.heightMm / 2, d.widthMm, d.heightMm);
    const rgba = ctx.getImageData(0, 0, box.width, box.height).data;
    // Sentinel against a canvas that silently came back blank.
    if (!rgba.some((v, i) => i % 4 === 3 && v > 0)) {
      throw new Error(`"${d.name}" could not be drawn for its dots. Try a smaller size.`);
    }
    return rgba;
  } finally {
    image.close();
    // Free the canvas memory now rather than at the next collection.
    canvas.width = 1;
    canvas.height = 1;
  }
}
