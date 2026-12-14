/**
 * Preferences remembered in this browser (not part of the sheet or its undo history): the
 * workspace look, the user's own width presets and print sizes, and the last export settings.
 */
import {
  BUILT_IN_PRESETS,
  MAX_WIDTH_MM,
  MIN_WIDTH_MM,
  type ExportOptions,
  type Preset,
  type Spacing,
} from '@/model/types';
import { BUILT_IN_PRINT_SIZES, parsePrintSizes, type PrintSize } from '@/model/print-sizes';
import { DEFAULT_MIN_DOT_MM } from '@/photo/halftone';

export type Background = 'transparent' | 'white' | 'black' | 'custom';

export interface Prefs {
  background: Background;
  customColor: string;
  grid: boolean;
  allowRotate: boolean;
  /**
   * How the user last chose to measure the cutting gap, or null when they never chose. New
   * sheets follow it; without a choice they measure between real shapes.
   */
  spacing: Spacing | null;
  presets: Preset[];
  /** The user's own print sizes (a design's width), after the built-in ones. */
  printSizes: PrintSize[];
  /** Ids of built-in print sizes the user hid. */
  hiddenPrintSizes: string[];
  exportOptions: Omit<ExportOptions, 'fileName'>;
  /** The smallest halftone dot the user's printer holds, in mm: new halftones start from it. */
  smallestDotMm: number;
}

/** The range a calibrated screen can have, in CSS px per mm (about 25 to 500 DPI). */
export const SCREEN_PX_PER_MM_RANGE = { min: 1, max: 20 } as const;

/** The range a smallest dot can be set in, in mm. */
export const MIN_DOT_RANGE = { min: 0.2, max: 1.5 } as const;

const KEY = 'printsheet:prefs:v1';

export const DEFAULT_PREFS: Prefs = {
  background: 'transparent',
  customColor: '#e8d7c3',
  grid: false,
  allowRotate: true,
  spacing: null,
  presets: [],
  printSizes: [],
  hiddenPrintSizes: [],
  exportOptions: {
    format: 'pdf',
    color: 'rgb',
    pngDpi: 300,
    pdfMaxDpi: 'original',
    pdfCompression: 'compact',
    splitOutput: 'zip',
    mirror: false,
  },
  smallestDotMm: DEFAULT_MIN_DOT_MM,
};

function isPreset(v: unknown): v is Preset {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p['id'] === 'string' &&
    typeof p['name'] === 'string' &&
    p['name'].length > 0 &&
    p['name'].length <= 60 &&
    typeof p['widthMm'] === 'number' &&
    p['widthMm'] >= MIN_WIDTH_MM &&
    p['widthMm'] <= MAX_WIDTH_MM
  );
}

/** Saved preferences, with anything missing or malformed replaced by its default. */
export function loadPrefs(): Prefs {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    raw = null;
  }
  if (typeof raw !== 'object' || raw === null) return structuredClone(DEFAULT_PREFS);
  const r = raw as Record<string, unknown>;
  const e = (
    typeof r['exportOptions'] === 'object' && r['exportOptions'] !== null ? r['exportOptions'] : {}
  ) as Record<string, unknown>;
  const d = DEFAULT_PREFS.exportOptions;
  return {
    background: ['transparent', 'white', 'black', 'custom'].includes(r['background'] as string)
      ? (r['background'] as Background)
      : DEFAULT_PREFS.background,
    customColor:
      typeof r['customColor'] === 'string' && /^#[0-9a-f]{6}$/i.test(r['customColor'])
        ? r['customColor']
        : DEFAULT_PREFS.customColor,
    grid: r['grid'] === true,
    allowRotate: r['allowRotate'] !== false,
    spacing: r['spacing'] === 'box' || r['spacing'] === 'shape' ? r['spacing'] : null,
    presets: Array.isArray(r['presets'])
      ? r['presets'].filter(isPreset).map((p) => ({ ...p, builtIn: false }))
      : [],
    printSizes: parsePrintSizes(r['printSizes']),
    hiddenPrintSizes: Array.isArray(r['hiddenPrintSizes'])
      ? BUILT_IN_PRINT_SIZES.map((s) => s.id).filter((id) =>
          (r['hiddenPrintSizes'] as unknown[]).includes(id),
        )
      : [],
    exportOptions: {
      format: e['format'] === 'png' ? 'png' : e['format'] === 'pdf' ? 'pdf' : d.format,
      color: e['color'] === 'cmyk' ? 'cmyk' : 'rgb',
      pngDpi: [150, 300, 360, 600].includes(e['pngDpi'] as number)
        ? (e['pngDpi'] as ExportOptions['pngDpi'])
        : d.pngDpi,
      pdfMaxDpi: e['pdfMaxDpi'] === 300 || e['pdfMaxDpi'] === 600 ? e['pdfMaxDpi'] : 'original',
      pdfCompression: e['pdfCompression'] === 'lossless' ? 'lossless' : d.pdfCompression,
      splitOutput: (['zip', 'pdf-pages', 'files'] as const).includes(e['splitOutput'] as never)
        ? (e['splitOutput'] as ExportOptions['splitOutput'])
        : d.splitOutput,
      mirror: e['mirror'] === true,
    },
    smallestDotMm: dotSize(r['smallestDotMm']),
  };
}

/**
 * The screen calibration has its own key: it is a fact about this screen, saved from the Photo
 * Editor, and the app's settings are written whole from the copy the page loaded at start.
 */
const SCREEN_KEY = 'printsheet:screen:v1';

/** CSS px per mm on this screen, from the bank-card calibration, or null before it. */
export function loadScreenPxPerMm(): number | null {
  let v: unknown = null;
  try {
    v = JSON.parse(localStorage.getItem(SCREEN_KEY) ?? 'null');
  } catch {
    v = null;
  }
  const { min, max } = SCREEN_PX_PER_MM_RANGE;
  return typeof v === 'number' && v >= min && v <= max ? v : null;
}

/** Saves the calibration; returns false when the browser refuses. */
export function saveScreenPxPerMm(pxPerMm: number): boolean {
  try {
    localStorage.setItem(SCREEN_KEY, JSON.stringify(pxPerMm));
    return true;
  } catch {
    return false;
  }
}

function dotSize(v: unknown): number {
  const ok = typeof v === 'number' && v >= MIN_DOT_RANGE.min && v <= MIN_DOT_RANGE.max;
  return ok ? v : DEFAULT_MIN_DOT_MM;
}

/** Save preferences; returns false when the browser refuses (private mode, storage full). */
export function savePrefs(prefs: Prefs): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function allPresets(prefs: Prefs): Preset[] {
  return [...BUILT_IN_PRESETS, ...prefs.presets];
}

/** The print sizes shown as chips: the built-ins the user did not hide, then the user's own. */
export function shownPrintSizes(prefs: Prefs): PrintSize[] {
  const hidden = new Set(prefs.hiddenPrintSizes);
  return [...BUILT_IN_PRINT_SIZES.filter((s) => !hidden.has(s.id)), ...prefs.printSizes];
}
