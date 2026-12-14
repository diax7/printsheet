/**
 * The test strip: 60 × 12 mm of solid dots at 0.3, 0.4, 0.5 and 0.6 mm, each patch labelled,
 * with the export DPI beside them. Printed once, it shows the smallest dot the printer and film
 * hold, which the Halftone tool then takes as its smallest dot. It is added to the exported copy
 * of the sheet only, in free space: it never moves a design and is never saved.
 */
import { contentLengthMm, footprint, sheetLengthMm } from '@/model/geometry';
import { Packer } from '@/model/packer';
import { bandsFor, filmLengthMm, splitForExport } from '@/model/pages';
import type { Design, ImageAsset, Sheet } from '@/model/types';
import { lookSettings } from '@/photo/halftone';
import { DEFAULT_SHIRT } from '@/photo/shirts';
import { MIN_DOT_RANGE } from '@/prefs';

export const STRIP_W_MM = 60;
export const STRIP_H_MM = 12;
export const STRIP_DOTS_MM = [0.3, 0.4, 0.5, 0.6] as const;
export const STRIP_ID = 'test-strip';
/** A blue that shows on white, black and coloured shirts alike. */
export const STRIP_COLOUR = '#1565c0';

/** The patches, in mm within the strip: one column each, from the left. */
export const STRIP_PATCH = { left: 1, step: 12, w: 11, top: 1, h: 7 } as const;
const LABEL_Y_MM = 10.2;
const LABEL_MM = 2.2;
/** The column right of the patches that names the export DPI. */
const DPI_CENTRE_MM = 54.5;

export interface StripDot {
  /** Centre in mm from the strip's top-left corner. */
  x: number;
  y: number;
  /** Diameter in mm. */
  d: number;
}

/** Every dot: a grid in each patch, 2.5 dots apart, kept one dot clear of the patch's edges. */
export function stripDots(): StripDot[] {
  const dots: StripDot[] = [];
  STRIP_DOTS_MM.forEach((d, column) => {
    const spacing = d * 2.5;
    const left = STRIP_PATCH.left + column * STRIP_PATCH.step;
    const across = Math.floor((STRIP_PATCH.w - 2 * d) / spacing);
    const down = Math.floor((STRIP_PATCH.h - 2 * d) / spacing);
    for (let j = 0; j <= down; j++) {
      for (let i = 0; i <= across; i++) {
        dots.push({ x: left + d + i * spacing, y: STRIP_PATCH.top + d + j * spacing, d });
      }
    }
  });
  return dots;
}

/**
 * The strip's size at `dpi`: an even number of whole pixels each way, so it sits on the screened
 * bitmap's grid (centred on a whole pixel) and is drawn pixel for pixel, never resampled.
 */
export function stripPixels(dpi: number): { width: number; height: number } {
  const pxPerMm = dpi / 25.4;
  return {
    width: 2 * Math.round((STRIP_W_MM * pxPerMm) / 2),
    height: 2 * Math.round((STRIP_H_MM * pxPerMm) / 2),
  };
}

/**
 * Film the job takes: one long sheet's set length, or more when designs reach past it; the sum
 * of the exported sheets for a split job.
 */
const filmLength = (sheet: Sheet): number =>
  sheet.settings.layout === 'split'
    ? filmLengthMm(sheet)
    : Math.max(sheetLengthMm(sheet), contentLengthMm(sheet.designs));

/** How many files a split job exports: its sheets that hold a design. */
const usedSheets = (sheet: Sheet): number => splitForExport(sheet).parts.length;

export interface StripPlacement {
  /** The strip as a design: locked, printed through the halftone pass so its dots stay exact. */
  design: Design;
  /** How much more film the job takes, in mm (0 when it fits in free space). */
  longerMm: number;
  /** In a split job: true when the strip lands on a sheet that held nothing, adding a file. */
  addsSheet: boolean;
}

/**
 * Where the strip goes: the highest, then leftmost, free spot that keeps the cutting gap from
 * every design (Arrange's search), past the last design when nothing is free. Null when the
 * sheet is narrower than the strip, or every sheet of a split job is full.
 */
export function placeStrip(sheet: Sheet, dpi: number): StripPlacement | null {
  const s = sheet.settings;
  const px = stripPixels(dpi);
  const widthMm = (px.width * 25.4) / dpi;
  const heightMm = (px.height * 25.4) / dpi;
  const packer = new Packer(s.sheetWidthMm, s.gapMm, sheet.designs.map(footprint), bandsFor(s));
  const box = packer.find(widthMm, heightMm);
  if (!box) return null;
  const design: Design = {
    id: STRIP_ID,
    assetId: STRIP_ID,
    name: 'Test strip',
    xMm: box.minX + widthMm / 2,
    yMm: box.minY + heightMm / 2,
    widthMm,
    heightMm,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: true,
    // Soft mode keeps the solid dots and cuts their soft rims at half: binary, at their size.
    halftone: lookSettings('clean-fades', DEFAULT_SHIRT, MIN_DOT_RANGE.min),
  };
  const withStrip = { ...sheet, designs: [...sheet.designs, design] };
  const addsSheet = s.layout === 'split' && usedSheets(withStrip) > usedSheets(sheet);
  return {
    design,
    longerMm: addsSheet ? 0 : filmLength(withStrip) - filmLength(sheet),
    addsSheet,
  };
}

/** The sheet with the strip added, for the export only. */
export function sheetWithStrip(sheet: Sheet, placement: StripPlacement): Sheet {
  return { ...sheet, designs: [...sheet.designs, placement.design] };
}

/** The strip's pixels at `dpi`, the DPI the export screens at, so nothing is resampled. */
export async function stripAsset(dpi: number): Promise<ImageAsset> {
  const pxPerMm = dpi / 25.4;
  const canvas = document.createElement('canvas');
  const px = stripPixels(dpi);
  canvas.width = px.width;
  canvas.height = px.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The test strip could not be drawn. Turn it off and export again.');
  ctx.fillStyle = STRIP_COLOUR;
  for (const dot of stripDots()) {
    ctx.beginPath();
    ctx.arc(dot.x * pxPerMm, dot.y * pxPerMm, (dot.d / 2) * pxPerMm, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = `700 ${LABEL_MM * pxPerMm}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  STRIP_DOTS_MM.forEach((d, column) => {
    const x = STRIP_PATCH.left + column * STRIP_PATCH.step + STRIP_PATCH.w / 2;
    ctx.fillText(`${d} mm`, x * pxPerMm, LABEL_Y_MM * pxPerMm);
  });
  ctx.fillText(String(dpi), DPI_CENTRE_MM * pxPerMm, 4 * pxPerMm);
  ctx.fillText('DPI', DPI_CENTRE_MM * pxPerMm, 7.5 * pxPerMm);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('The test strip could not be saved.'))),
      'image/png',
    ),
  );
  return {
    id: STRIP_ID,
    name: 'Test strip',
    blob,
    widthPx: canvas.width,
    heightPx: canvas.height,
    hasTransparency: true,
  };
}
