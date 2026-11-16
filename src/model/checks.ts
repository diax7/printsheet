import {
  corners,
  dpiLevel,
  effectiveDpi,
  footprint,
  polygonDistance,
  sheetLengthMm,
  contentLengthMm,
} from '@/model/geometry';
import { MAX_SHEET_LENGTH_MM, type ImageAsset, type Sheet } from '@/model/types';

export type IssueKind =
  | 'low-dpi'
  | 'ok-dpi'
  | 'no-transparency'
  | 'outside'
  | 'too-close'
  | 'past-length';

export interface Issue {
  kind: IssueKind;
  otherId?: string;
}

/** Tolerance for "touching the edge": a design flush with the edge is not outside. */
const EDGE_EPSILON_MM = 0.01;

/** Every problem on the sheet, keyed by design id. Designs with no issue are absent. */
export function findIssues(
  sheet: Sheet,
  assets: ReadonlyMap<string, ImageAsset>,
): Map<string, Issue[]> {
  const result = new Map<string, Issue[]>();
  const add = (id: string, issue: Issue): void => {
    const list = result.get(id) ?? [];
    list.push(issue);
    result.set(id, list);
  };
  const { sheetWidthMm, gapMm, lengthMode, fixedLengthMm } = sheet.settings;

  for (const d of sheet.designs) {
    const asset = assets.get(d.assetId);
    if (asset) {
      const level = dpiLevel(effectiveDpi(d, asset));
      if (level === 'low') add(d.id, { kind: 'low-dpi' });
      if (level === 'ok') add(d.id, { kind: 'ok-dpi' });
      if (!asset.hasTransparency) add(d.id, { kind: 'no-transparency' });
    }
    const box = footprint(d);
    if (box.minX < -EDGE_EPSILON_MM || box.minY < -EDGE_EPSILON_MM || box.maxX > sheetWidthMm + EDGE_EPSILON_MM) {
      add(d.id, { kind: 'outside' });
    }
    if (lengthMode === 'fixed' && box.maxY > fixedLengthMm + EDGE_EPSILON_MM) {
      add(d.id, { kind: 'past-length' });
    }
  }

  const polys = sheet.designs.map(corners);
  for (let i = 0; i < sheet.designs.length; i++) {
    for (let j = i + 1; j < sheet.designs.length; j++) {
      const a = sheet.designs[i];
      const b = sheet.designs[j];
      if (!a || !b) continue;
      if (polygonDistance(polys[i] ?? [], polys[j] ?? []) < gapMm - EDGE_EPSILON_MM) {
        add(a.id, { kind: 'too-close', otherId: b.id });
        add(b.id, { kind: 'too-close', otherId: a.id });
      }
    }
  }
  return result;
}

/** Why the sheet cannot be exported right now, or null when it can. */
export function exportBlocker(sheet: Sheet): string | null {
  if (sheet.designs.length === 0) return 'The sheet is empty. Add at least one design.';
  const length = Math.max(sheetLengthMm(sheet), contentLengthMm(sheet.designs));
  if (length > MAX_SHEET_LENGTH_MM) {
    return 'The sheet is longer than 5 m, the most one file can hold. Move some designs to a second sheet.';
  }
  return null;
}
