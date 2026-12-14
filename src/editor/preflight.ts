/**
 * The export preflight: what on the sheet will print badly, each as one row with its fix. It is
 * advice only; what blocks an export stays in `exportBlocker` and `halftoneBlocker`.
 */
import { findIssues, type IssueKind, type Masks } from '@/model/checks';
import { LOW_DPI } from '@/model/geometry';
import type { Design, ExportOptions, ImageAsset, Sheet } from '@/model/types';

export type PreflightKind =
  | 'soft'
  | 'no-transparency'
  | 'small-dots'
  | 'halftone-dpi'
  | 'sharpness'
  | 'too-close';

export interface PreflightRow {
  kind: PreflightKind;
  text: string;
  /** The designs the row is about. */
  ids: string[];
}

export interface PreflightInput {
  sheet: Sheet;
  assets: ReadonlyMap<string, ImageAsset>;
  masks?: Masks;
  options: ExportOptions;
  /** The user's smallest printable dot, from the preferences. */
  smallestDotMm: number;
  /** Assets found to have wide soft areas (see `findSoftAssets`). */
  softAssets: ReadonlySet<string>;
}

/** A halftone screened under this DPI loses its dots. */
const HALFTONE_MIN_DPI = 300;

/** "1 design has" or "3 designs have". */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const TEXTS: Record<PreflightKind, (n: number) => string> = {
  soft: (n) => `${count(n, 'design has', 'designs have')} soft parts that print as haze.`,
  'no-transparency': (n) => `${count(n, 'design has', 'designs have')} no transparent background.`,
  'small-dots': (n) =>
    `${count(n, 'halftone design has', 'halftone designs have')} dots smaller than your printer's smallest dot.`,
  'halftone-dpi': () => `Halftone needs ${HALFTONE_MIN_DPI} DPI or more.`,
  sharpness: (n) =>
    `${count(n, 'design is', 'designs are')} blurry at this size (under ${LOW_DPI} DPI).`,
  'too-close': (n) => `${count(n, 'design is', 'designs are')} closer than the cutting gap.`,
};

/** The designs of each row, in the order the rows show. */
function rowDesigns(input: PreflightInput): Array<[PreflightKind, Design[]]> {
  const { sheet, assets, options } = input;
  const issues = findIssues(sheet, assets, input.masks);
  const withIssue = (kind: IssueKind): Design[] =>
    sheet.designs.filter((d) => issues.get(d.id)?.some((i) => i.kind === kind));
  const raster = (d: Design): boolean => {
    const asset = assets.get(d.assetId);
    return asset !== undefined && !asset.vector;
  };
  const halftoned = sheet.designs.filter((d) => d.halftone);
  const lowDpi = options.format === 'png' && options.pngDpi < HALFTONE_MIN_DPI;
  return [
    [
      'soft',
      sheet.designs.filter((d) => !d.halftone && raster(d) && input.softAssets.has(d.assetId)),
    ],
    ['no-transparency', withIssue('no-transparency')],
    ['small-dots', halftoned.filter((d) => (d.halftone?.minDotMm ?? 0) < input.smallestDotMm)],
    ['halftone-dpi', lowDpi ? halftoned : []],
    ['sharpness', withIssue('low-dpi')],
    ['too-close', withIssue('too-close')],
  ];
}

/** The preflight rows for the sheet, only those with something found. */
export function preflightRows(input: PreflightInput): PreflightRow[] {
  return rowDesigns(input)
    .filter(([, designs]) => designs.length > 0)
    .map(([kind, designs]) => ({
      kind,
      text: TEXTS[kind](designs.length),
      ids: designs.map((d) => d.id),
    }));
}

/**
 * The design "Edit photo" opens for a row: the first one the sheet's own Edit photo would open
 * (not locked, not a vector), or null when there is none.
 */
export function editTarget(
  row: PreflightRow,
  sheet: Sheet,
  assets: ReadonlyMap<string, ImageAsset>,
): string | null {
  for (const id of row.ids) {
    const d = sheet.designs.find((x) => x.id === id);
    const asset = d && assets.get(d.assetId);
    if (d && !d.locked && asset && !asset.vector) return id;
  }
  return null;
}

/**
 * How an image is checked for wide soft areas. `screen` reads the small screen preview:
 * 'soft' and 'hard' are final (the preview is the full image), 'maybe' means the preview found
 * soft areas at a smaller scale, which `confirm` checks at full size. Resampling turns fine hard
 * texture (screened dots, grunge) into wide soft alpha, so a small copy alone is not trusted.
 */
export interface SoftCheck {
  screen(asset: ImageAsset): Promise<'soft' | 'hard' | 'maybe'>;
  confirm(asset: ImageAsset): Promise<boolean>;
}

/** Finished answers by asset id: an asset's pixels never change. */
const answers = new Map<string, boolean>();

/**
 * Checks running now, by asset id. A dialog that opens again while an earlier run is still on an
 * image waits for that check instead of starting a second full-size decode of it.
 */
const pending = new Map<string, Promise<boolean>>();

async function isSoft(asset: ImageAsset, check: SoftCheck): Promise<boolean> {
  const screened = await check.screen(asset);
  if (screened !== 'maybe') return screened === 'soft';
  return check.confirm(asset);
}

/**
 * The assets with wide soft areas, checked one per task so the page stays responsive. The abort
 * is checked between assets (the dialog closed); the asset in progress runs to its end, so every
 * remembered answer is a real one. Runs share a check in progress, so an image is never checked
 * twice at once. A check that fails counts as not soft and is tried again next time.
 *
 * Args:
 *   assets: The raster images to check, each once.
 *   check: How to check one image.
 *   signal: Aborted when the answer is no longer wanted.
 *   onFound: Called with the soft assets so far, each time one is found.
 */
export async function findSoftAssets(
  assets: readonly ImageAsset[],
  check: SoftCheck,
  signal: AbortSignal,
  onFound?: (soft: ReadonlySet<string>) => void,
): Promise<Set<string>> {
  const soft = new Set<string>();
  for (const asset of assets) {
    if (signal.aborted) break;
    let answer = answers.get(asset.id);
    if (answer === undefined) {
      answer = await checkOne(asset, check);
      if (signal.aborted) break;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (answer) {
      soft.add(asset.id);
      onFound?.(soft);
    }
  }
  return soft;
}

/** One answer, shared while it runs and remembered when found; a failure is logged, not kept. */
function checkOne(asset: ImageAsset, check: SoftCheck): Promise<boolean> {
  const running = pending.get(asset.id);
  if (running) return running;
  const answer = isSoft(asset, check).then(
    (soft) => {
      answers.set(asset.id, soft);
      return soft;
    },
    (error: unknown) => {
      console.warn(`The soft parts of "${asset.name}" could not be checked.`, error);
      return false;
    },
  );
  // `answer` never rejects (a failure becomes false above), so this `finally` cannot leave an
  // unhandled rejection; keep the error handler if this changes.
  const shared = answer.finally(() => pending.delete(asset.id));
  pending.set(asset.id, shared);
  return shared;
}
