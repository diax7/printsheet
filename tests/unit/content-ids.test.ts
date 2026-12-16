import { describe, expect, it } from 'vitest';
import { sha256 } from '@/image/hash';
import { withContentIds } from '@/store/content-ids';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';
import type { EditStep } from '@/photo/types';

const png = (text: string): Blob => new Blob([text], { type: 'image/png' });
const image = (id: string, bytes: string, extra: Partial<ImageAsset> = {}): ImageAsset => ({
  id,
  name: id,
  blob: png(bytes),
  widthPx: 10,
  heightPx: 10,
  hasTransparency: true,
  ...extra,
});
const design = (id: string, assetId: string): Design => ({
  id,
  assetId,
  name: id,
  xMm: 10,
  yMm: 10,
  widthMm: 10,
  heightMm: 10,
  angleDeg: 0,
  flipX: false,
  flipY: false,
  locked: false,
});
const sheetOf = (...designs: Design[]): Sheet => ({ designs, settings: { ...DEFAULT_SETTINGS } });

/** A vector page that claims the source id `same`, whatever file it holds. */
const claimingPage = (id: string, text: string): ImageAsset =>
  image(id, id, {
    vector: {
      type: 'pdf',
      sourceId: 'same',
      blob: new Blob([text], { type: 'application/pdf' }),
      page: 1,
      crop: { x: 0, y: 0, w: 1, h: 1 },
      sizeMm: { w: 10, h: 10 },
    },
  });

describe('image ids from outside are worked out from their content', () => {
  it('an image gets the id of its own bytes, and its design follows', async () => {
    const out = await withContentIds(
      sheetOf(design('d', 'made-up')),
      new Map([['made-up', image('made-up', 'pixels')]]),
    );
    const id = `img-${await sha256(png('pixels'))}`;
    expect([...out.assets.keys()]).toEqual([id]);
    expect(out.assets.get(id)?.id).toBe(id);
    expect(out.sheet.designs[0]?.assetId).toBe(id);
  });

  it("a file claiming another image's id for its own pixels cannot keep that id", async () => {
    const real = `img-${await sha256(png('the real logo'))}`;
    const out = await withContentIds(
      sheetOf(design('d', real)),
      new Map([[real, image(real, 'something else')]]),
    );
    expect(out.assets.has(real)).toBe(false);
    expect(out.sheet.designs[0]?.assetId).toBe(`img-${await sha256(png('something else'))}`);
  });

  it('honest ids stay as they are', async () => {
    const id = `img-${await sha256(png('pixels'))}`;
    const out = await withContentIds(
      sheetOf(design('d', id)),
      new Map([[id, image(id, 'pixels')]]),
    );
    expect([...out.assets.keys()]).toEqual([id]);
  });

  it('vector pages take their source file hash, shared by every page', async () => {
    const source = new Blob(['%PDF-1.7 pages'], { type: 'application/pdf' });
    const page = (n: number): ImageAsset =>
      image(`v${n}`, `page ${n}`, {
        vector: {
          type: 'pdf',
          sourceId: 'lie',
          blob: source,
          page: n,
          crop: { x: 0, y: 0, w: 1, h: 1 },
          sizeMm: { w: 10, h: 10 },
        },
      });
    const out = await withContentIds(
      sheetOf(design('a', 'v1'), design('b', 'v2')),
      new Map([
        ['v1', page(1)],
        ['v2', page(2)],
      ]),
    );
    const hash = await sha256(source);
    expect(out.sheet.designs.map((d) => d.assetId)).toEqual([`vec-${hash}-p1`, `vec-${hash}-p2`]);
    for (const a of out.assets.values()) expect(a.vector?.sourceId).toBe(hash);
  });

  it('pages claiming one source but holding different files get their own hashes', async () => {
    const out = await withContentIds(
      sheetOf(design('a', 'v1'), design('b', 'v2')),
      new Map([
        ['v1', claimingPage('v1', '%PDF-1.7 real')],
        ['v2', claimingPage('v2', '%PDF-1.7 forged')],
      ]),
    );
    const real = await sha256(new Blob(['%PDF-1.7 real']));
    const forged = await sha256(new Blob(['%PDF-1.7 forged']));
    expect(out.sheet.designs.map((d) => d.assetId)).toEqual([`vec-${real}-p1`, `vec-${forged}-p1`]);
  });

  it('an edited image points at its original by the new id, hashed as the Photo Editor does', async () => {
    const steps: EditStep[] = [{ id: 's1', tool: 'crop', rect: { x: 0, y: 0, w: 5, h: 5 } }];
    const trim = { x: 0, y: 0, w: 5, h: 5 };
    const edited = image('e', 'edited pixels', { edit: { originalId: 'root', steps, trim } });
    const out = await withContentIds(
      sheetOf(design('d', 'e')),
      new Map([
        ['e', edited],
        ['root', image('root', 'root pixels')],
      ]),
    );
    const rootId = `img-${await sha256(png('root pixels'))}`;
    const key = new Blob([
      await sha256(png('edited pixels')),
      '\n',
      JSON.stringify({ originalId: rootId, steps, trim }),
    ]);
    const editedId = `img-${await sha256(key)}`;
    expect(out.sheet.designs[0]?.assetId).toBe(editedId);
    expect(out.assets.get(editedId)?.edit?.originalId).toBe(rootId);
    expect(out.assets.has(rootId)).toBe(true);
  });
});
