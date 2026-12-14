/**
 * Brightness, contrast and saturation, in straight RGB and in place; alpha is never touched.
 * Brightness and contrast are one lookup table per step. Steps in a row share one pass over the
 * pixels: their tables are chained until a step that also changes saturation.
 */
import type { EditStep, Rgba } from '@/photo/types';

export type AdjustStep = Extract<EditStep, { tool: 'adjust' }>;

/** Rec. 709 luma weights, the grey that saturation moves towards. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

function identityTable(): Uint8ClampedArray {
  return Uint8ClampedArray.from({ length: 256 }, (_, v) => v);
}

/**
 * One step's brightness and contrast as a table. Brightness adds up to ±128 levels; contrast
 * scales around 128, from flat grey at -100 to 4 times at 100.
 */
export function adjustTable(step: AdjustStep): Uint8ClampedArray {
  const offset = step.brightness * 1.28;
  const factor = step.contrast >= 0 ? 1 + (step.contrast / 100) * 3 : 1 + step.contrast / 100;
  const table = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) table[v] = (v + offset - 128) * factor + 128;
  return table;
}

function pass(img: Rgba, table: Uint8ClampedArray, saturation: number): void {
  const data = img.data;
  const s = 1 + saturation / 100;
  for (let i = 0; i < data.length; i += 4) {
    const r = table[data[i] ?? 0] ?? 0;
    const g = table[data[i + 1] ?? 0] ?? 0;
    const b = table[data[i + 2] ?? 0] ?? 0;
    if (s === 1) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      continue;
    }
    const grey = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
    data[i] = grey + (r - grey) * s;
    data[i + 1] = grey + (g - grey) * s;
    data[i + 2] = grey + (b - grey) * s;
  }
}

/** Applies adjust steps that follow each other, in as few passes as gives the same pixels. */
export function applyAdjust(img: Rgba, steps: readonly AdjustStep[]): Rgba {
  let table = identityTable();
  let pending = false;
  for (const step of steps) {
    const next = adjustTable(step);
    table = table.map((v) => next[v] ?? 0);
    pending = true;
    if (step.saturation !== 0) {
      pass(img, table, step.saturation);
      table = identityTable();
      pending = false;
    }
  }
  if (pending) pass(img, table, 0);
  return img;
}
