import { describe, expect, it } from 'vitest';
import {
  createRecent,
  defaultName,
  RECENT_LIMIT,
  type KeyValue,
  type RecentHeader,
  type WithLock,
} from '@/store/recent';
import { readRecentLink } from '@/store/persist';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';
import { PROJECT_VERSION } from '@/store/project-file';

/** A Map behind the KeyValue calls; `failNext` makes the next setMany throw, writing nothing. */
function memory(): KeyValue & { data: Map<string, unknown>; failNext: boolean } {
  const data = new Map<string, unknown>();
  const kv = {
    data,
    failNext: false,
    get: async (k: string) => data.get(k),
    getMany: async (ks: readonly string[]) => ks.map((k) => data.get(k)),
    setMany: async (entries: Array<[string, unknown]>) => {
      if (kv.failNext) {
        kv.failNext = false;
        throw new DOMException('full', 'QuotaExceededError');
      }
      for (const [k, v] of entries) data.set(k, v);
    },
    delMany: async (ks: readonly string[]) => {
      for (const k of ks) data.delete(k);
    },
    keys: async () => [...data.keys()],
  };
  return kv;
}

/** Calls run one after another, as the Web Lock makes them. */
function queue(): WithLock {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn);
    chain = next.catch(() => undefined);
    return next;
  };
}

function asset(id: string): ImageAsset {
  return {
    id,
    name: id,
    blob: new Blob([id], { type: 'image/png' }),
    widthPx: 100,
    heightPx: 50,
    hasTransparency: true,
  };
}

function design(id: string, assetId: string, name = assetId, over: Partial<Design> = {}): Design {
  return {
    id,
    assetId,
    name,
    xMm: 50,
    yMm: 30,
    widthMm: 100,
    heightMm: 50,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: false,
    ...over,
  };
}

function job(...assetIds: string[]): { sheet: Sheet; assets: Map<string, ImageAsset> } {
  return {
    sheet: {
      designs: assetIds.map((a, i) => design(`d${i}`, a, a, { yMm: 30 + i * 60 })),
      settings: { ...DEFAULT_SETTINGS },
    },
    assets: new Map(assetIds.map((a) => [a, asset(a)])),
  };
}

const thumb = new Blob(['thumb'], { type: 'image/png' });
const assetKeys = (kv: { data: Map<string, unknown> }): string[] =>
  [...kv.data.keys()].filter((k) => k.startsWith('asset:')).toSorted();
const headers = (items: unknown[]): RecentHeader[] =>
  items.filter((i): i is RecentHeader => !(i as { damaged?: boolean }).damaged);

describe('recent sheets', () => {
  it('filing then listing returns the newest first with its summary', async () => {
    const recent = createRecent(memory(), queue());
    await recent.file({ id: 'one', ...job('club'), thumb });
    await recent.file({ id: 'two', ...job('club', 'pocket', 'pocket'), thumb });
    const list = headers(await recent.list());
    expect(list.map((h) => h.id)).toEqual(['two', 'one']);
    expect(list[0]?.summary).toMatchObject({ designs: 2, prints: 3 });
    expect(list[0]?.summary.lengthMm).toBeGreaterThan(0);
    expect(list[0]?.name).toBe('club, pocket');
  });

  it('filing the same id again updates it, keeps its name and moves it to the top', async () => {
    const recent = createRecent(memory(), queue());
    const first = await recent.file({ id: 'one', ...job('club'), thumb });
    await recent.file({ id: 'two', ...job('pocket'), thumb });
    await recent.rename('one', 'Club reorder');
    const again = await recent.file({
      id: 'one',
      expectSavedAt: first.savedAt,
      ...job('club', 'club'),
      thumb,
    });
    expect(again.id).toBe('one');
    const list = headers(await recent.list());
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: 'one', name: 'Club reorder' });
    expect(list[0]?.summary.prints).toBe(2);
  });

  it('a stale tab files under a fresh id instead of overwriting', async () => {
    const recent = createRecent(memory(), queue());
    const first = await recent.file({ id: 'one', ...job('club'), thumb });
    await recent.file({ id: 'one', expectSavedAt: first.savedAt, ...job('club', 'club'), thumb });
    const stale = await recent.file({
      id: 'one',
      expectSavedAt: first.savedAt,
      ...job('pocket'),
      thumb,
    });
    expect(stale.id).not.toBe('one');
    expect(headers(await recent.list())).toHaveLength(2);
  });

  it(`the ${RECENT_LIMIT + 1}st filing drops the oldest and reports it`, async () => {
    const recent = createRecent(memory(), queue());
    for (let i = 0; i < RECENT_LIMIT; i++) {
      const result = await recent.file({ id: `s${i}`, ...job(`a${i}`), thumb });
      expect(result.dropped).toBe(0);
    }
    const last = await recent.file({ id: 'newest', ...job('fresh'), thumb });
    expect(last.dropped).toBe(1);
    const ids = headers(await recent.list()).map((h) => h.id);
    expect(ids).toHaveLength(RECENT_LIMIT);
    expect(ids).not.toContain('s0');
    expect(ids[0]).toBe('newest');
  });

  it('two sheets share one stored image', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await recent.file({ id: 'one', ...job('club'), thumb });
    await recent.file({ id: 'two', ...job('club', 'pocket'), thumb });
    expect(assetKeys(kv)).toEqual(['asset:club', 'asset:pocket']);
  });

  it('deleting one keeps the images the other uses, and removes the rest', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await recent.file({ id: 'one', ...job('club', 'sleeve'), thumb });
    await recent.file({ id: 'two', ...job('club', 'pocket'), thumb });
    await recent.remove('one');
    expect(assetKeys(kv)).toEqual(['asset:club', 'asset:pocket']);
    const opened = await recent.open('two');
    expect(opened.dropped).toBe(0);
    expect(opened.sheet.designs).toHaveLength(2);
  });

  it('an unreadable header deletes no image', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await recent.file({ id: 'one', ...job('club'), thumb });
    await recent.file({ id: 'two', ...job('pocket'), thumb });
    kv.data.set('head:broken', { id: 'broken', name: 42 });
    await recent.remove('one');
    expect(assetKeys(kv)).toEqual(['asset:club', 'asset:pocket']);
  });

  it('a damaged header is listed as damaged and can be deleted', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await recent.file({ id: 'one', ...job('club'), thumb });
    kv.data.set('head:broken', 'text');
    expect(await recent.list()).toContainEqual({ id: 'broken', damaged: true });
    await recent.remove('broken');
    expect((await recent.list()).map((i) => i.id)).toEqual(['one']);
  });

  it('a newer version is refused', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await recent.file({ id: 'one', ...job('club'), thumb });
    kv.data.set('sheet:one', {
      ...(kv.data.get('sheet:one') as object),
      version: PROJECT_VERSION + 1,
    });
    await expect(recent.open('one')).rejects.toThrow(/newer version/);
  });

  it('an entry whose image is gone opens with that design dropped and counted', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await recent.file({ id: 'one', ...job('club', 'pocket'), thumb });
    kv.data.delete('asset:pocket');
    const opened = await recent.open('one');
    expect(opened.dropped).toBe(1);
    expect(opened.sheet.designs.map((d) => d.assetId)).toEqual(['club']);
    expect([...opened.assets.keys()]).toEqual(['club']);
  });

  it('a failing write leaves the list and the images as they were', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await recent.file({ id: 'one', ...job('club'), thumb });
    kv.failNext = true;
    await expect(recent.file({ id: 'two', ...job('pocket'), thumb })).rejects.toThrow('full');
    expect((await recent.list()).map((i) => i.id)).toEqual(['one']);
    expect(assetKeys(kv)).toEqual(['asset:club']);
  });

  it('names a sheet after its first two prints', () => {
    expect(defaultName(job('club', 'pocket', 'sleeve', 'club').sheet)).toBe('club, pocket +1');
    expect(defaultName(job('club', 'club').sheet)).toBe('club');
  });
});

/** Files `assetIds` under `id`, as the open sheet is kept again and again. */
async function keep(recent: ReturnType<typeof createRecent>, id: string, ...assetIds: string[]) {
  const now = headers(await recent.list()).find((h) => h.id === id);
  return recent.file({
    id,
    ...(now ? { expectSavedAt: now.savedAt } : {}),
    ...job(...assetIds),
    thumb,
  });
}
const nameOf = async (recent: ReturnType<typeof createRecent>, id: string) =>
  headers(await recent.list()).find((h) => h.id === id);

describe('recent sheet names', () => {
  it('a default name follows the designs on every keep', async () => {
    const recent = createRecent(memory(), queue());
    await keep(recent, 'one', 'club');
    expect(await nameOf(recent, 'one')).toMatchObject({ name: 'club', named: false });
    await keep(recent, 'one', 'club', 'pocket', 'back');
    expect(await nameOf(recent, 'one')).toMatchObject({ name: 'club, pocket +1', named: false });
  });

  it('a name the user gave stays through later keeps', async () => {
    const recent = createRecent(memory(), queue());
    await keep(recent, 'one', 'club');
    await recent.rename('one', 'Ahmed order');
    await keep(recent, 'one', 'club', 'pocket');
    await keep(recent, 'one', 'club', 'pocket', 'back');
    expect(await nameOf(recent, 'one')).toMatchObject({ name: 'Ahmed order', named: true });
  });

  it('an entry saved before names were marked keeps its name through two keeps', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await keep(recent, 'one', 'club');
    const { named: _named, ...older } = kv.data.get('head:one') as RecentHeader;
    kv.data.set('head:one', { ...older, name: 'Ahmed order' });
    expect(await nameOf(recent, 'one')).toMatchObject({ name: 'Ahmed order' });
    await keep(recent, 'one', 'club', 'pocket');
    await keep(recent, 'one', 'club', 'pocket', 'back');
    expect(await nameOf(recent, 'one')).toMatchObject({ name: 'Ahmed order', named: true });
  });

  it('a damaged named field makes the header unreadable', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    await keep(recent, 'one', 'club');
    kv.data.set('head:one', { ...(kv.data.get('head:one') as RecentHeader), named: 'yes' });
    expect(await recent.list()).toEqual([{ id: 'one', damaged: true }]);
  });

  it('a keep from a stale copy carries the name into its new entry', async () => {
    const recent = createRecent(memory(), queue());
    const first = await keep(recent, 'one', 'club');
    await recent.rename('one', 'Ahmed order');
    await keep(recent, 'one', 'club', 'club');
    const stale = await recent.file({
      id: 'one',
      expectSavedAt: first.savedAt,
      ...job('pocket'),
      thumb,
    });
    expect(stale.id).not.toBe('one');
    expect(await nameOf(recent, stale.id)).toMatchObject({ name: 'Ahmed order', named: true });
  });
});

describe('the autosave record link', () => {
  it('a record from before recent sheets has no link', () => {
    expect(readRecentLink({})).toBeNull();
    expect(readRecentLink({ recentId: 7 })).toBeNull();
  });

  it('reads the id and the savedAt', () => {
    expect(readRecentLink({ recentId: 'one', recentSavedAt: 5 })).toEqual({
      id: 'one',
      savedAt: 5,
    });
    expect(readRecentLink({ recentId: 'one', recentSavedAt: 'x' })).toEqual({ id: 'one' });
  });
  it('the recent sweep keeps a root original no design uses', async () => {
    const kv = memory();
    const recent = createRecent(kv, queue());
    const edited = job('logo');
    const original = asset('logo-original');
    const steps = [
      { id: 's1', tool: 'turn' as const, quarter: 1 as const, flipX: false, flipY: false },
    ];
    edited.assets.set('logo', {
      ...asset('logo'),
      edit: { originalId: 'logo-original', steps, trim: { x: 0, y: 0, w: 1, h: 1 } },
    });
    edited.assets.set('logo-original', original);
    await recent.file({ id: 'edited', ...edited, thumb });
    await recent.file({ id: 'other', ...job('club'), thumb });
    // Removing the other sheet sweeps: the original stays, listed by the edited sheet.
    await recent.remove('other');
    expect(assetKeys(kv)).toEqual(['asset:logo', 'asset:logo-original']);
    const opened = await recent.open('edited');
    expect(opened.assets.get('logo')?.edit).toEqual({
      originalId: 'logo-original',
      steps,
      trim: { x: 0, y: 0, w: 1, h: 1 },
    });
    expect(opened.editsDropped).toBe(0);
  });
});
