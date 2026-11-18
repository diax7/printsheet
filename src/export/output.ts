/**
 * What an export produces and what its files are called. Pure, so the worker and the dialog
 * agree and tests can pin it down.
 */
import type { ExportOptions } from '@/model/types';

/**
 * single: one file (one long sheet, or a split job with one non-empty sheet).
 * zip: one zip holding a file per sheet. pdf-pages: one PDF with a page per sheet.
 * files: a file per sheet, each downloaded with its own button.
 */
export type OutputKind = 'single' | 'zip' | 'pdf-pages' | 'files';

export function outputKind(
  opts: Pick<ExportOptions, 'format' | 'splitOutput'>,
  partCount: number,
): OutputKind {
  if (partCount <= 1) return 'single';
  // PNG has no pages, so "one PDF with pages" becomes a zip of PNGs.
  if (opts.format === 'png' && opts.splitOutput === 'pdf-pages') return 'zip';
  return opts.splitOutput;
}

/** `job-sheet-2-of-3.pdf` for a sheet of a split job, `job.pdf` for a single file. */
export function partFileName(
  base: string,
  part: { number: number; of: number },
  extension: string,
): string {
  if (part.of <= 1) return `${base}.${extension}`;
  return `${base}-sheet-${part.number}-of-${part.of}.${extension}`;
}
