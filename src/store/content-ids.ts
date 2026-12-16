/**
 * Image ids name their content: `img-<hash of the PNG>` for an image, `vec-<hash of the source
 * file>-p<page>` for a vector page, and for a Photo Editor image a hash of its pixels and its
 * recipe (`photo/done.ts`). Storage writes an image only under a key it does not hold yet, so an
 * id from outside this browser (a pasted copy, an opened project file) is never trusted: each
 * one is worked out again from what it holds, and the designs and edits are pointed at the new
 * ids. A file that lies about an id then cannot put its pixels under an image the user imports
 * later. A vector page's id covers its source file, not its screen picture, which exports never
 * use (they draw the source afresh).
 */
import { sha256 } from '@/image/hash';
import type { ImageAsset, ImageEdit, Sheet } from '@/model/types';

/** The edit in the key order `photo/done.ts` hashes. */
function editKey(edit: ImageEdit): string {
  const { originalId, steps, trim, upscale } = edit;
  return JSON.stringify({ originalId, steps, trim, ...(upscale ? { upscale } : {}) });
}

/** The asset under the id its content gives, its references already moved by `ids`. */
async function withContentId(
  asset: ImageAsset,
  ids: ReadonlyMap<string, string>,
  sourceHash: (source: Blob) => Promise<string>,
): Promise<ImageAsset> {
  const { vector, edit } = asset;
  if (vector) {
    const sourceId = await sourceHash(vector.blob);
    return { ...asset, id: `vec-${sourceId}-p${vector.page}`, vector: { ...vector, sourceId } };
  }
  if (edit) {
    const moved: ImageEdit = {
      ...edit,
      originalId: ids.get(edit.originalId) ?? edit.originalId,
      ...(edit.fromVector ? { fromVector: ids.get(edit.fromVector) ?? edit.fromVector } : {}),
    };
    const key = new Blob([await sha256(asset.blob), '\n', editKey(moved)]);
    return { ...asset, id: `img-${await sha256(key)}`, edit: moved };
  }
  return { ...asset, id: `img-${await sha256(asset.blob)}` };
}

/** The sheet and images from outside with every image id worked out from its content. */
export async function withContentIds(
  sheet: Sheet,
  assets: ReadonlyMap<string, ImageAsset>,
): Promise<{ sheet: Sheet; assets: Map<string, ImageAsset> }> {
  // Each page hashes its own source file; the cache is keyed by the file, never by the source id
  // the page claims, so two pages claiming one source but holding different files part ways.
  const hashes = new Map<Blob, Promise<string>>();
  const sourceHash = (source: Blob): Promise<string> => {
    const known = hashes.get(source);
    if (known) return known;
    const hash = sha256(source);
    hashes.set(source, hash);
    return hash;
  };
  // Originals first: an edit's id hashes its original's id, which may move.
  const ordered = [...assets.values()].toSorted((a, b) => Number(!!a.edit) - Number(!!b.edit));
  const ids = new Map<string, string>();
  const out = new Map<string, ImageAsset>();
  for (const asset of ordered) {
    const next = await withContentId(asset, ids, sourceHash);
    ids.set(asset.id, next.id);
    out.set(next.id, next);
  }
  const designs = sheet.designs.map((d) => ({ ...d, assetId: ids.get(d.assetId) ?? d.assetId }));
  return { sheet: { ...sheet, designs }, assets: out };
}
