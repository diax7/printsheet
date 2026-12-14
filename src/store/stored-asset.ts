/**
 * How an image and a vector design's original file are kept in IndexedDB, shared by the autosave
 * (`persist.ts`) and recent sheets (`recent.ts`), which keep them in separate databases under the
 * same key names: `asset:<id>` and `source:<sourceId>`.
 */
import { isFileFormat } from '@/image/format';
import type { FileFormat, ImageAsset, Sheet, VectorSource } from '@/model/types';

export const ASSET_PREFIX = 'asset:';
export const SOURCE_PREFIX = 'source:';

export interface StoredAsset {
  id: string;
  name: string;
  blob: Blob;
  widthPx: number;
  heightPx: number;
  hasTransparency: boolean;
  format?: FileFormat;
  vector?: Omit<VectorSource, 'blob'>;
}

export interface StoredSource {
  id: string;
  blob: Blob;
}

export function toStored(a: ImageAsset): StoredAsset {
  const stored: StoredAsset = {
    id: a.id,
    name: a.name,
    blob: a.blob,
    widthPx: a.widthPx,
    heightPx: a.heightPx,
    hasTransparency: a.hasTransparency,
    ...(a.format ? { format: a.format } : {}),
  };
  if (a.vector) {
    const { blob: _blob, ...vector } = a.vector;
    stored.vector = vector;
  }
  return stored;
}

/** A stored image back in memory; a vector whose source file is gone stays a plain image. */
export function fromStored(a: StoredAsset, sources: ReadonlyMap<string, Blob>): ImageAsset {
  const { format, vector, ...rest } = a;
  const blob = vector && sources.get(vector.sourceId);
  return {
    ...rest,
    ...(isFileFormat(format) ? { format } : {}),
    ...(vector && blob ? { vector: { ...vector, blob } } : {}),
  };
}

/**
 * The storage keys a sheet's images need: each image its designs use, and each vector's original
 * file. Recent sheets record this list, and only delete keys no recent sheet lists. The Photo
 * Editor extends it (originals and `mask:` keys) through `usedAssetIds`.
 */
export function sheetImageKeys(sheet: Sheet, assets: ReadonlyMap<string, ImageAsset>): string[] {
  const keys = new Set<string>();
  for (const id of new Set(sheet.designs.map((d) => d.assetId))) {
    const a = assets.get(id);
    if (!a) continue;
    keys.add(ASSET_PREFIX + id);
    if (a.vector) keys.add(SOURCE_PREFIX + a.vector.sourceId);
  }
  return [...keys];
}

/** The records for `keys` that are not stored yet, ready for one `setMany`. */
export function missingImageRecords(
  keys: readonly string[],
  stored: ReadonlySet<string>,
  assets: ReadonlyMap<string, ImageAsset>,
): Array<[string, StoredAsset | StoredSource]> {
  const bySource = new Map<string, Blob>();
  for (const a of assets.values()) if (a.vector) bySource.set(a.vector.sourceId, a.vector.blob);
  const records: Array<[string, StoredAsset | StoredSource]> = [];
  for (const key of keys) {
    if (stored.has(key)) continue;
    if (key.startsWith(ASSET_PREFIX)) {
      const a = assets.get(key.slice(ASSET_PREFIX.length));
      if (a) records.push([key, toStored(a)]);
    } else if (key.startsWith(SOURCE_PREFIX)) {
      const id = key.slice(SOURCE_PREFIX.length);
      const blob = bySource.get(id);
      if (blob) records.push([key, { id, blob }]);
    }
  }
  return records;
}
