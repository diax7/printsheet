/**
 * Recent sheets: past sheets kept in the browser so a reorder is a tap away.
 *
 * They live in their own IndexedDB database (`printsheet-recent`), apart from the autosave, so the
 * autosave's start-up and clean-up never touch them, nor does an older build open in another
 * tab. Each sheet is two records, `head:<id>` (what the list shows) and `sheet:<id>` (the layout),
 * and every image is stored once under `asset:` / `source:` however many sheets use it.
 *
 * Every write and delete runs inside one exclusive lock, so two tabs take turns. An image is
 * deleted only when no header lists it, and nothing is deleted while any header is unreadable.
 */
import {
  createStore as createIdbStore,
  delMany,
  get,
  getMany,
  keys as idbKeys,
  setMany,
  type UseStore,
} from 'idb-keyval';
import { groupDesigns } from '@/model/groups';
import { filmLengthMm } from '@/model/pages';
import { validateSheetLenient } from '@/model/validate';
import type { ImageAsset, Sheet } from '@/model/types';
import { formatVersion, PROJECT_VERSION } from '@/store/project-file';
import { restoreEdits } from '@/store/used-assets';
import {
  ASSET_PREFIX,
  fromStored,
  missingImageRecords,
  sheetImageKeys,
  SOURCE_PREFIX,
  type StoredAsset,
  type StoredSource,
} from '@/store/stored-asset';

/** The few storage calls recent sheets need; the app adapts idb-keyval, tests use a Map. */
export interface KeyValue {
  get(key: string): Promise<unknown>;
  getMany(keys: readonly string[]): Promise<unknown[]>;
  setMany(entries: Array<[string, unknown]>): Promise<void>;
  delMany(keys: readonly string[]): Promise<void>;
  keys(): Promise<string[]>;
}

/** Runs `fn` while holding the one exclusive recent-sheets lock. */
export type WithLock = <T>(fn: () => Promise<T>) => Promise<T>;

export interface RecentSummary {
  lengthMm: number;
  designs: number;
  prints: number;
}

export interface RecentHeader {
  id: string;
  name: string;
  /**
   * True when the user gave the name (Rename); false while it is the default, which each keep
   * works out again from the designs. Absent on entries saved before it existed: those may have
   * been renamed, so they count as named.
   */
  named?: boolean;
  savedAt: number;
  version: number;
  summary: RecentSummary;
  thumb: Blob;
  /** The image and source keys this sheet uses (`sheetImageKeys`). */
  keys: string[];
}

export type RecentItem = RecentHeader | { id: string; damaged: true };

export const RECENT_LIMIT = 100;
const HEAD = 'head:';
const SHEET = 'sheet:';
const MAX_NAME = 120;
const isImageKey = (k: string): boolean =>
  k.startsWith(ASSET_PREFIX) || k.startsWith(SOURCE_PREFIX);

export const newSheetId = (): string => crypto.randomUUID();

/** Rows and copies on a sheet, and its film length, for the list. */
export function summarize(sheet: Sheet): RecentSummary {
  return {
    lengthMm: filmLengthMm(sheet),
    designs: groupDesigns(sheet.designs).length,
    prints: sheet.designs.length,
  };
}

/** The first two distinct print names in the order added, plus how many more: "Club, Pocket +1". */
export function defaultName(sheet: Sheet): string {
  const names = [...new Set(sheet.designs.map((d) => d.name))];
  const shown = names.slice(0, 2).join(', ');
  const more = names.length - 2;
  return (more > 0 ? `${shown} +${more}` : shown).slice(0, MAX_NAME) || 'Sheet';
}

const count = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;

/**
 * The name a keep writes. A new entry, or one still on its default name, gets the default for
 * the designs as they are now; a name the user gave (or an older entry's, which may be one)
 * stays. A keep from a stale copy carries the old entry's name into its new entry the same way.
 */
function nameFor(existing: RecentHeader | null, sheet: Sheet): { name: string; named: boolean } {
  const named = existing ? (existing.named ?? true) : false;
  return named && existing ? { name: existing.name, named } : { name: defaultName(sheet), named };
}

/** A header read back from storage, or null when it is damaged. */
export function readHeader(v: unknown): RecentHeader | null {
  if (typeof v !== 'object' || v === null) return null;
  const h = v as Record<string, unknown>;
  const s = h['summary'] as Record<string, unknown> | undefined;
  const ok =
    typeof h['id'] === 'string' &&
    typeof h['name'] === 'string' &&
    h['name'].length > 0 &&
    h['name'].length <= MAX_NAME &&
    (h['named'] === undefined || typeof h['named'] === 'boolean') &&
    count(h['savedAt']) &&
    count(h['version']) &&
    typeof s === 'object' &&
    s !== null &&
    count(s['lengthMm']) &&
    count(s['designs']) &&
    count(s['prints']) &&
    h['thumb'] instanceof Blob &&
    Array.isArray(h['keys']) &&
    // Any key a newer build lists (masks) is kept as listed; only image keys are ever swept.
    h['keys'].every((k) => typeof k === 'string');
  return ok ? (v as RecentHeader) : null;
}

export interface FileRequest {
  /** The open sheet's id, and the `savedAt` this tab last filed or opened it at. */
  id: string;
  expectSavedAt?: number;
  sheet: Sheet;
  assets: ReadonlyMap<string, ImageAsset>;
  thumb: Blob;
}

export interface Recent {
  /**
   * File or update a sheet. When its entry was changed elsewhere since this tab saw it (another
   * tab on the same sheet), it is filed under a fresh id instead of overwriting. `dropped` counts
   * the oldest entries removed by the limit.
   */
  file(request: FileRequest): Promise<{ id: string; savedAt: number; dropped: number }>;
  /** Every entry, newest first; damaged ones are listed so they can be deleted. */
  list(): Promise<RecentItem[]>;
  /** One sheet and its images; designs whose image is gone are left out and counted. */
  open(id: string): Promise<{
    header: RecentHeader;
    sheet: Sheet;
    assets: Map<string, ImageAsset>;
    dropped: number;
    /** Edits left off because they were broken or their original was gone. */
    editsDropped: number;
  }>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export function createRecent(kv: KeyValue, withLock: WithLock): Recent {
  async function headers(): Promise<{ items: RecentItem[]; allReadable: boolean }> {
    const headKeys = (await kv.keys()).filter((k) => k.startsWith(HEAD));
    const values = await kv.getMany(headKeys);
    let allReadable = true;
    const items = headKeys.map((key, i): RecentItem => {
      const header = readHeader(values[i]);
      if (header && header.id === key.slice(HEAD.length)) return header;
      allReadable = false;
      return { id: key.slice(HEAD.length), damaged: true };
    });
    items.sort((a, b) => ('damaged' in b ? 0 : b.savedAt) - ('damaged' in a ? 0 : a.savedAt));
    return { items, allReadable };
  }

  /** Delete images no header lists; nothing at all when a header cannot be read. */
  async function sweep(): Promise<void> {
    const { items, allReadable } = await headers();
    if (!allReadable) return;
    const used = new Set(items.flatMap((h) => ('damaged' in h ? [] : h.keys)));
    const stale = (await kv.keys()).filter((k) => isImageKey(k) && !used.has(k));
    if (stale.length) await kv.delMany(stale);
  }

  /** Remove the oldest entries past the limit, keeping `keep`; returns how many went. */
  async function trim(keep: string): Promise<number> {
    const { items } = await headers();
    const old = items.filter((h) => h.id !== keep).slice(RECENT_LIMIT - 1);
    if (old.length) await kv.delMany(old.flatMap((h) => [HEAD + h.id, SHEET + h.id]));
    return old.length;
  }

  async function file(
    request: FileRequest,
  ): Promise<{ id: string; savedAt: number; dropped: number }> {
    return withLock(async () => {
      const raw = await kv.get(HEAD + request.id);
      const existing = readHeader(raw);
      // Filed elsewhere since this tab saw it (or damaged): keep that entry, file a new one.
      const stale = raw !== undefined && existing?.savedAt !== request.expectSavedAt;
      const id = stale ? newSheetId() : request.id;
      const keys = sheetImageKeys(request.sheet, request.assets);
      const stored = new Set(await kv.keys());
      // Always after the newest entry, so the list order is the filing order even within 1 ms.
      const newest = Math.max(
        0,
        ...(await headers()).items.map((h) => ('damaged' in h ? 0 : h.savedAt)),
      );
      const savedAt = Math.max(Date.now(), newest + 1);
      const version = formatVersion(request.sheet, request.assets);
      const header: RecentHeader = {
        id,
        ...nameFor(existing, request.sheet),
        savedAt,
        version,
        summary: summarize(request.sheet),
        thumb: request.thumb,
        keys,
      };
      // One transaction: the images, the header and the sheet are written together or not at all.
      await kv.setMany([
        ...missingImageRecords(keys, stored, request.assets),
        [HEAD + id, header],
        [SHEET + id, { version, sheet: request.sheet }],
      ]);
      const dropped = await trim(id);
      if (dropped) await sweep();
      return { id, savedAt, dropped };
    });
  }

  async function open(id: string): ReturnType<Recent['open']> {
    return withLock(async () => {
      const raw = await kv.get(HEAD + id);
      if (raw === undefined) throw new Error('it was deleted');
      const header = readHeader(raw);
      const record = (await kv.get(SHEET + id)) as
        | { version?: unknown; sheet?: unknown }
        | undefined;
      if (!header || !record?.sheet) throw new Error('it is damaged');
      const version = typeof record.version === 'number' ? record.version : 1;
      if (version > PROJECT_VERSION) {
        throw new Error('it was saved by a newer version of PrintSheet. Reload the page to update');
      }
      const values = await kv.getMany(header.keys);
      const sources = new Map<string, Blob>();
      header.keys.forEach((key, i) => {
        const s = values[i] as StoredSource | undefined;
        if (key.startsWith(SOURCE_PREFIX) && s?.blob instanceof Blob) sources.set(s.id, s.blob);
      });
      const assets = new Map<string, ImageAsset>();
      const edits = new Map<string, unknown>();
      header.keys.forEach((key, i) => {
        const a = values[i] as StoredAsset | undefined;
        if (key.startsWith(ASSET_PREFIX) && a?.blob instanceof Blob) {
          assets.set(a.id, fromStored(a, sources));
          if (a.edit !== undefined) edits.set(a.id, a.edit);
        }
      });
      const editsDropped = restoreEdits(assets, edits);
      const { sheet, dropped } = validateSheetLenient(record.sheet, new Set(assets.keys()));
      return { header, sheet, assets, dropped, editsDropped };
    });
  }

  async function rename(id: string, name: string): Promise<void> {
    const label = name.trim().slice(0, MAX_NAME);
    if (!label) return;
    await withLock(async () => {
      const header = readHeader(await kv.get(HEAD + id));
      if (header) await kv.setMany([[HEAD + id, { ...header, name: label, named: true }]]);
    });
  }

  async function remove(id: string): Promise<void> {
    await withLock(async () => {
      await kv.delMany([HEAD + id, SHEET + id]);
      await sweep();
    });
  }

  return { file, list: async () => (await headers()).items, open, rename, remove };
}

/** Recent sheets in this browser: the `printsheet-recent` database and one exclusive Web Lock. */
export function browserRecent(): Recent {
  let db: UseStore | null = null;
  const store = (): UseStore => (db ??= createIdbStore('printsheet-recent', 'keyval'));
  const kv: KeyValue = {
    get: (key) => get(key, store()),
    getMany: (list) => getMany([...list], store()),
    setMany: (entries) => setMany(entries, store()),
    delMany: (list) => delMany([...list], store()),
    keys: async () => (await idbKeys(store())).map(String),
  };
  // Without Web Locks (very old browsers) one tab is assumed; every call still runs in order.
  let chain: Promise<unknown> = Promise.resolve();
  const withLock: WithLock = (fn) => {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return navigator.locks.request('printsheet-recent', { mode: 'exclusive' }, fn);
    }
    const next = chain.then(fn);
    chain = next.catch(() => undefined);
    return next;
  };
  return createRecent(kv, withLock);
}
