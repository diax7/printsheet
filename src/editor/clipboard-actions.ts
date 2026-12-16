/**
 * Copy, cut and paste of designs through the system clipboard (`store/clipboard.ts` holds the
 * format). A copy pastes into PrintSheet in any browser with its print size, rotation, edits and
 * original file; apps that take pictures get the design's image beside it.
 */
import { removeDesigns, roomForDesigns } from '@/model/ops';
import { placePastedDesigns } from '@/model/place';
import { MAX_DESIGNS, type ImageAsset } from '@/model/types';
import { toast } from '@/editor/dom';
import { loadPreview } from '@/image/previews';
import { decodeDesigns, encodeDesigns, isDesignClip, MAX_CLIP_BYTES } from '@/store/clipboard';
import { usedAssetIds } from '@/store/used-assets';
import type { Store } from '@/store/store';

/** Larger images go as designs only: iPhone Safari fails to decode them, failing the whole copy. */
const MAX_IMAGE_PIXELS = 16_000_000;

export interface ClipboardDeps {
  store: Store;
  newId(): string;
  /** Resolves once the saved sheet is restored, so a paste is not replaced by it. */
  ready(): Promise<unknown>;
  /** Shows a busy line, or hides it with null. */
  busy(text: string | null): void;
  /** Whether designs may be turned 90° to fit (the Arrange preference). */
  allowRotate(): boolean;
  /** Adds image files as new designs (the Add images path). */
  addFiles(files: ReadonlyArray<{ blob: Blob; name: string }>): Promise<void>;
  /** The messages a sheet open uses for left-out designs and edits. */
  droppedMessage(count: number, verb: string): string;
  editsDroppedMessage(count: number): string;
}

const designsWord = (n: number): string => `${n} design${n === 1 ? '' : 's'}`;

class TooLarge extends Error {}

/** Images whose picture the clipboard refused this session: their copies go without it. */
const refusedPictures = new Set<string>();

/** The image to put beside the designs: only when they all use one image, not too large. */
function pictureFor(store: Store, ids: readonly string[]): { id: string; blob: Blob } | null {
  const { sheet, assets } = store.get();
  const wanted = new Set(ids);
  const used = new Set(sheet.designs.filter((d) => wanted.has(d.id)).map((d) => d.assetId));
  const [only] = used;
  const asset = used.size === 1 && only ? assets.get(only) : undefined;
  if (!asset || refusedPictures.has(asset.id)) return null;
  if (asset.widthPx * asset.heightPx > MAX_IMAGE_PIXELS) return null;
  // Every image is a PNG; a blob read back from storage can lose its type, which a
  // ClipboardItem would refuse as a mismatch.
  return { id: asset.id, blob: new Blob([asset.blob], { type: 'image/png' }) };
}

function write(text: Promise<Blob>, picture: Blob | null): Promise<void> {
  return navigator.clipboard.write([
    new ClipboardItem({
      'text/plain': text,
      ...(picture ? { 'image/png': Promise.resolve(picture) } : {}),
    }),
  ]);
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const canWrite = (): boolean =>
  typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';

/**
 * Copy the selected designs; with `cut`, only the unlocked ones, deleted once the copy is on the
 * clipboard, never before. The ids are taken now, so a selection changed while a large copy is
 * written changes nothing. Call it inside the click or key press: the clipboard is written from
 * it, and the slow part (encoding) is a promise the browser waits for.
 */
export function copySelection(deps: ClipboardDeps, cut: boolean): Promise<void> {
  const { sheet, selection } = deps.store.get();
  const chosen = sheet.designs.filter((d) => selection.includes(d.id));
  const ids = (cut ? chosen.filter((d) => !d.locked) : chosen).map((d) => d.id);
  if (chosen.length === 0) return Promise.resolve();
  if (ids.length === 0) {
    toast('Locked designs were kept. Unlock them to cut.');
    return Promise.resolve();
  }
  if (!canWrite()) {
    toast('This browser cannot copy designs. Use Save.', 'error');
    return Promise.resolve();
  }
  if (ids.length < chosen.length) toast('Locked designs were kept. Unlock them to cut.');
  return copyIds(deps, ids, cut, true);
}

/** Writes the designs `ids` (and their picture when `withPicture`), then reports. */
async function copyIds(
  deps: ClipboardDeps,
  ids: readonly string[],
  cut: boolean,
  withPicture: boolean,
): Promise<void> {
  const { store } = deps;
  const { sheet, assets } = store.get();
  const encoded = encodeDesigns(sheet, assets, ids).then((result) => {
    if ('tooLarge' in result) throw new TooLarge();
    return result;
  });
  const text = encoded.then((r) => new Blob([r.text], { type: 'text/plain' }));
  // The outcome is read from `encoded` below; this copy of it must not report as unhandled.
  text.catch(() => undefined);
  const picture = withPicture ? pictureFor(store, ids) : null;
  deps.busy('Copying…');
  try {
    await write(text, picture?.blob ?? null);
    const { count } = await encoded;
    if (cut) store.commit(removeDesigns(store.get().sheet, ids), { selection: [] });
    toast(`${cut ? 'Cut' : 'Copied'} ${designsWord(count)}.`);
  } catch (error) {
    await reportCopyFailure(deps, { ids, cut, encoded, picture, error });
  } finally {
    deps.busy(null);
  }
}

/**
 * A failed copy. A failed encode explains itself better than the browser's NotAllowedError.
 * When the write failed with a picture, Safari will not let it be tried again without a new tap,
 * so the user gets a button for that, and the picture is skipped from now on.
 */
async function reportCopyFailure(
  deps: ClipboardDeps,
  failure: {
    ids: readonly string[];
    cut: boolean;
    encoded: Promise<unknown>;
    picture: { id: string } | null;
    error: unknown;
  },
): Promise<void> {
  const encodeError = await failure.encoded.then(
    () => null,
    (error: unknown) => error,
  );
  if (encodeError) return toast(copyError(encodeError), 'error');
  console.warn('The clipboard refused the copy.', failure.error);
  if (!failure.picture) return toast(copyError(failure.error), 'error');
  refusedPictures.add(failure.picture.id);
  toast(copyError(failure.error), 'error', 15000, {
    label: 'Copy without picture',
    run: () => void copyIds(deps, failure.ids, failure.cut, false),
  });
}

function copyError(error: unknown): string {
  if (error instanceof TooLarge) {
    return `These designs are too large to copy (over ${MAX_CLIP_BYTES / 1024 / 1024} MB). Use Save, then Open the file in the other browser.`;
  }
  return `Could not copy: ${reason(error)}`;
}

/** Previews first, so the sheet shows the pasted designs at once (a failure marks them in red). */
async function preview(assets: readonly ImageAsset[]): Promise<void> {
  await Promise.all(
    assets.map((a) =>
      loadPreview(a).catch((error: unknown) => {
        console.warn(`The preview of "${a.name}" could not be made.`, error);
      }),
    ),
  );
}

/** Paste designs copied from PrintSheet (`text` passed `isDesignClip`), selected, in one undo. */
export async function pasteDesigns(deps: ClipboardDeps, text: string): Promise<void> {
  const { store } = deps;
  await deps.ready();
  deps.busy('Pasting…');
  try {
    const opened = await decodeDesigns(text);
    const room = roomForDesigns(store.get().sheet);
    const designs = opened.sheet.designs.slice(0, room);
    const left = opened.sheet.designs.length - designs.length;
    if (left > 0) {
      toast(
        `A sheet holds at most ${MAX_DESIGNS} designs; ${designsWord(left)} not pasted.`,
        'error',
      );
    }
    if (designs.length === 0) return;
    // An image this browser already has (same id) is the same image: it is kept, not replaced.
    const have = store.get().assets;
    const needed = usedAssetIds({ ...opened.sheet, designs }, opened.assets);
    const fresh = [...needed]
      .filter((id) => !have.has(id))
      .map((id) => opened.assets.get(id))
      .filter((a): a is ImageAsset => a !== undefined);
    await preview(fresh.filter((a) => designs.some((d) => d.assetId === a.id)));
    store.addAssets(fresh);
    const placed = placePastedDesigns(store.get().sheet, designs, deps.newId, deps.allowRotate());
    store.commit(placed.sheet, { selection: placed.ids });
    toast(`Pasted ${designsWord(designs.length)}.`);
    if (placed.shrunk.length) {
      const width = (store.get().sheet.settings.sheetWidthMm / 10).toFixed(1);
      toast(`Shrunk to fit the ${width} cm sheet: ${placed.shrunk.join(', ')}.`, 'error');
    }
    if (opened.dropped) toast(deps.droppedMessage(opened.dropped, 'pasted'), 'error');
    if (opened.editsDropped) toast(deps.editsDroppedMessage(opened.editsDropped), 'error');
  } catch (error) {
    toast(`Could not paste: ${reason(error)}`, 'error');
  } finally {
    deps.busy(null);
  }
}

/** The Paste buttons: read the clipboard (the browser may ask), designs first, else images. */
export async function pasteFromClipboard(deps: ClipboardDeps): Promise<void> {
  let items: ClipboardItems;
  try {
    items = await navigator.clipboard.read();
  } catch (error) {
    console.warn('Reading the clipboard was refused.', error);
    toast('Paste was not allowed. Use Ctrl+V.', 'error');
    return;
  }
  for (const item of items) {
    if (!item.types.includes('text/plain')) continue;
    const text = await (await item.getType('text/plain')).text();
    if (isDesignClip(text)) return pasteDesigns(deps, text);
  }
  const images: Array<{ blob: Blob; name: string }> = [];
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith('image/'));
    if (type)
      images.push({ blob: await item.getType(type), name: `Pasted image ${images.length + 1}` });
  }
  if (images.length) return deps.addFiles(images);
  toast('Nothing to paste.');
}
