/**
 * Autosave in the browser (IndexedDB). Images are stored once each under `asset:<id>` when they
 * are added; the layout is stored under `sheet` a moment after each change. Images that neither
 * the sheet nor the undo history use any more are removed after a successful save.
 */
import { createStore as createIdbStore, del, get, keys, set, setMany, type UseStore } from 'idb-keyval';
import { validateSheet } from '@/model/validate';
import type { ImageAsset, Sheet } from '@/model/types';

const DB = 'printsheet';
const SHEET_KEY = 'sheet';
const ASSET_PREFIX = 'asset:';

interface StoredAsset {
  id: string;
  name: string;
  blob: Blob;
  widthPx: number;
  heightPx: number;
  hasTransparency: boolean;
}

export interface Autosave {
  /** Save the layout soon; `assets` are written at once if they are new. */
  schedule(sheet: Sheet, assets: ReadonlyMap<string, ImageAsset>, keep: ReadonlySet<string>): void;
  /** The saved sheet and its images, or null when nothing (valid) is saved. */
  load(): Promise<{ sheet: Sheet; assets: Map<string, ImageAsset> } | null>;
  clear(): Promise<void>;
}

export function createAutosave(onStatus: (status: { ok: boolean; message: string }) => void, delayMs = 500): Autosave {
  let db: UseStore | null = null;
  const store = (): UseStore => (db ??= createIdbStore(DB, 'keyval'));
  const written = new Set<string>();
  let timer: number | undefined;
  let chain: Promise<void> = Promise.resolve();

  async function save(sheet: Sheet, assets: ReadonlyMap<string, ImageAsset>, keep: ReadonlySet<string>): Promise<void> {
    const fresh: Array<[string, StoredAsset]> = [];
    for (const id of new Set(sheet.designs.map((d) => d.assetId))) {
      if (written.has(id)) continue;
      const a = assets.get(id);
      if (a) fresh.push([ASSET_PREFIX + id, { id, name: a.name, blob: a.blob, widthPx: a.widthPx, heightPx: a.heightPx, hasTransparency: a.hasTransparency }]);
    }
    if (fresh.length) await setMany(fresh, store());
    for (const [key] of fresh) written.add(key.slice(ASSET_PREFIX.length));
    await set(SHEET_KEY, { version: 1, sheet }, store());
    const stale = (await keys(store()))
      .map(String)
      .filter((k) => k.startsWith(ASSET_PREFIX) && !keep.has(k.slice(ASSET_PREFIX.length)));
    for (const key of stale) {
      await del(key, store());
      written.delete(key.slice(ASSET_PREFIX.length));
    }
  }

  return {
    schedule(sheet, assets, keep) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        chain = chain
          .then(() => save(sheet, assets, keep))
          .then(
            () => onStatus({ ok: true, message: 'Saved in this browser' }),
            (error: unknown) => {
              const quota = error instanceof DOMException && error.name === 'QuotaExceededError';
              onStatus({
                ok: false,
                message: quota
                  ? 'Not saved: the browser is out of storage space. Use Save to keep a project file.'
                  : `Not saved: ${error instanceof Error ? error.message : String(error)}. Use Save to keep a project file.`,
              });
            },
          );
      }, delayMs);
    },

    async load() {
      const saved = (await get(SHEET_KEY, store())) as { version?: number; sheet?: unknown } | undefined;
      if (!saved?.sheet) return null;
      const assets = new Map<string, ImageAsset>();
      for (const key of await keys(store())) {
        const k = String(key);
        if (!k.startsWith(ASSET_PREFIX)) continue;
        const a = (await get(k, store())) as StoredAsset | undefined;
        if (a && a.blob instanceof Blob) {
          assets.set(a.id, { ...a });
          written.add(a.id);
        }
      }
      const sheet = validateSheet(saved.sheet, new Set(assets.keys()));
      return { sheet, assets };
    },

    async clear() {
      window.clearTimeout(timer);
      await chain;
      for (const key of await keys(store())) await del(key, store());
      written.clear();
    },
  };
}

/** Ask the browser not to evict saved work under storage pressure. */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Not supported here; autosave still works, it may just be evicted under pressure.
  }
}

/** Warn when another tab is open: both would write the same autosave. */
export function watchOtherTabs(onOtherTab: () => void): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('printsheet');
  channel.addEventListener('message', (event: MessageEvent<string>) => {
    if (event.data === 'hello') channel.postMessage('here');
    if (event.data === 'hello' || event.data === 'here') onOtherTab();
  });
  channel.postMessage('hello');
}
