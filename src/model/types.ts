/**
 * The sheet model. Every length is in millimetres; the screen is only a view of this.
 */

/** An uploaded image after trimming. `bytes` is the full-resolution trimmed PNG. */
export interface ImageAsset {
  id: string;
  name: string;
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  /** False when the image has no transparent pixel at all (prints as a solid block). */
  hasTransparency: boolean;
}

/**
 * One placed copy of an asset. `xMm`/`yMm` is the centre, measured from the sheet's top-left
 * corner. Rotation is clockwise in degrees around the centre. Array order is stacking order.
 */
export interface Design {
  id: string;
  assetId: string;
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  angleDeg: number;
  flipX: boolean;
  flipY: boolean;
  locked: boolean;
}

export type LengthMode = 'auto' | 'fixed';

export interface Settings {
  sheetWidthMm: number;
  lengthMode: LengthMode;
  fixedLengthMm: number;
  gapMm: number;
}

export interface Sheet {
  designs: Design[];
  settings: Settings;
}

export interface Preset {
  id: string;
  name: string;
  widthMm: number;
  builtIn: boolean;
}

export type PngDpi = 150 | 300 | 360 | 600;
export type PdfMaxDpi = 'original' | 600 | 300;

export interface ExportOptions {
  format: 'pdf' | 'png';
  color: 'rgb' | 'cmyk';
  pngDpi: PngDpi;
  pdfMaxDpi: PdfMaxDpi;
  mirror: boolean;
  fileName: string;
}

export interface Point {
  x: number;
  y: number;
}

export const MAX_SHEET_LENGTH_MM = 5000;
export const MIN_WIDTH_MM = 100;
export const MAX_WIDTH_MM = 3000;
export const PLACEMENT_DPI = 300;

export const DEFAULT_SETTINGS: Settings = {
  sheetWidthMm: 580,
  lengthMode: 'auto',
  fixedLengthMm: 1000,
  gapMm: 5,
};

export const BUILT_IN_PRESETS: readonly Preset[] = [
  { id: 'dtf-58', name: 'DTF 58 cm', widthMm: 580, builtIn: true },
  { id: 'dtf-60', name: 'DTF 60 cm', widthMm: 600, builtIn: true },
];
