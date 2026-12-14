/**
 * Print sizes: one tap gives a design a common print width (adult front, left chest, sleeve...),
 * keeping its proportions. A size may also cap the height (a hat), and then a tall design is
 * scaled to the cap instead. Built-in sizes come from the size charts that agree in the research
 * (docs/superpowers/research/2026-12-14-gang-sheet-builders.md); the user's own are kept in prefs.
 */
import { resizeEachTo } from '@/model/ops';
import { MAX_SIZE_MM, MAX_WIDTH_MM, MIN_SIZE_MM, type Design, type Sheet } from '@/model/types';

export interface PrintSize {
  id: string;
  name: string;
  widthMm: number;
  /** The design is scaled down to this height when the width alone would make it taller. */
  maxHeightMm?: number;
  builtIn: boolean;
}

const builtIn = (id: string, name: string, widthMm: number, maxHeightMm?: number): PrintSize => ({
  id,
  name,
  widthMm,
  ...(maxHeightMm === undefined ? {} : { maxHeightMm }),
  builtIn: true,
});

export const BUILT_IN_PRINT_SIZES: readonly PrintSize[] = [
  builtIn('adult-front', 'Adult front', 280),
  builtIn('adult-back', 'Adult back', 300),
  builtIn('youth', 'Youth', 220),
  builtIn('toddler', 'Toddler', 140),
  builtIn('left-chest', 'Left chest', 90),
  builtIn('sleeve', 'Sleeve', 75),
  builtIn('hat', 'Hat', 110, 60),
  builtIn('neck-label', 'Neck label', 60),
];

/** How close a design must be to a size to count as that size (typing in cm rounds). */
const MATCH_MM = 0.5;
const MAX_NAME = 60;

/** The size a design takes for a print size, at its own proportions. */
export function printSizeOf(d: Design, size: PrintSize): { widthMm: number; heightMm: number } {
  const ratio = d.heightMm / d.widthMm;
  const heightMm = size.widthMm * ratio;
  if (size.maxHeightMm !== undefined && heightMm > size.maxHeightMm) {
    return { widthMm: size.maxHeightMm / ratio, heightMm: size.maxHeightMm };
  }
  return { widthMm: size.widthMm, heightMm };
}

const inBounds = (v: number): boolean => v >= MIN_SIZE_MM && v <= MAX_SIZE_MM;

/**
 * Give every unlocked design among `ids` the print size, each at its own proportions and keeping
 * its top-left corner. Locked designs are kept and counted. When any result would fall outside
 * the size limits (the same ones a typed size has), nothing changes and `refused` is true.
 */
export function applyPrintSize(
  sheet: Sheet,
  ids: readonly string[],
  size: PrintSize,
): { sheet: Sheet; changed: number; kept: number; refused: boolean } {
  const wanted = new Set(ids);
  const sizes = new Map<string, [number, number]>();
  let kept = 0;
  for (const d of sheet.designs) {
    if (!wanted.has(d.id)) continue;
    if (d.locked) {
      kept++;
      continue;
    }
    const next = printSizeOf(d, size);
    if (!inBounds(next.widthMm) || !inBounds(next.heightMm)) {
      return { sheet, changed: 0, kept, refused: true };
    }
    sizes.set(d.id, [next.widthMm, next.heightMm]);
  }
  return { sheet: resizeEachTo(sheet, sizes), changed: sizes.size, kept, refused: false };
}

/** True when every design already has this print size (an empty list never matches). */
export function matchesPrintSize(designs: readonly Design[], size: PrintSize): boolean {
  return (
    designs.length > 0 &&
    designs.every((d) => {
      const target = printSizeOf(d, size);
      return (
        Math.abs(d.widthMm - target.widthMm) <= MATCH_MM &&
        Math.abs(d.heightMm - target.heightMm) <= MATCH_MM
      );
    })
  );
}

const isLength = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= MAX_WIDTH_MM;

/** The user's own print sizes from saved prefs; anything malformed is dropped. */
export function parsePrintSizes(raw: unknown): PrintSize[] {
  if (!Array.isArray(raw)) return [];
  const sizes: PrintSize[] = [];
  for (const v of raw as unknown[]) {
    if (typeof v !== 'object' || v === null) continue;
    const p = v as Record<string, unknown>;
    const { id, name, widthMm, maxHeightMm } = p;
    const nameOk = typeof name === 'string' && name.length > 0 && name.length <= MAX_NAME;
    if (typeof id !== 'string' || !nameOk || !isLength(widthMm)) continue;
    if (maxHeightMm !== undefined && !isLength(maxHeightMm)) continue;
    sizes.push({
      id,
      name,
      widthMm,
      ...(maxHeightMm === undefined ? {} : { maxHeightMm }),
      builtIn: false,
    });
  }
  return sizes;
}
