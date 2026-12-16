import { describe, expect, it } from 'vitest';
import { lookSettings } from '@/photo/halftone';
import { sha256 } from '@/image/hash';
import { CLIP_MARKER, decodeDesigns, encodeDesigns, isDesignClip } from '@/store/clipboard';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';
import type { EditStep } from '@/photo/types';

const png = (bytes: number[]): Blob => new Blob([new Uint8Array(bytes)], { type: 'image/png' });

const source = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>'], {
  type: 'image/svg+xml',
});
const steps: EditStep[] = [
  { id: 's1', tool: 'crop', rect: { x: 0, y: 0, w: 60, h: 80 } },
  { id: 's2', tool: 'edges', shrink: 1, fringe: true, round: 40 },
];
const assets = new Map<string, ImageAsset>([
  [
    'root',
    {
      id: 'root',
      name: 'Root',
      blob: png([4, 4, 4]),
      widthPx: 120,
      heightPx: 80,
      hasTransparency: true,
    },
  ],
  [
    'edited',
    {
      id: 'edited',
      name: 'Edited',
      blob: png([1, 2, 3]),
      widthPx: 60,
      heightPx: 80,
      hasTransparency: true,
      edit: { originalId: 'root', steps, trim: { x: 0, y: 0, w: 60, h: 80 } },
    },
  ],
  [
    'vec',
    {
      id: 'vec',
      name: 'Vector',
      blob: png([7, 7]),
      widthPx: 200,
      heightPx: 100,
      hasTransparency: true,
      format: 'svg',
      vector: {
        type: 'svg',
        sourceId: 'src-1',
        blob: source,
        page: 1,
        crop: { x: 0, y: 0, w: 1, h: 1 },
        sizeMm: { w: 80, h: 40 },
      },
    },
  ],
  [
    'other',
    {
      id: 'other',
      name: 'Other',
      blob: png([9]),
      widthPx: 10,
      heightPx: 10,
      hasTransparency: false,
    },
  ],
]);

const design = (id: string, assetId: string, extra: Partial<Design> = {}): Design => ({
  id,
  assetId,
  name: id,
  xMm: 50,
  yMm: 60,
  widthMm: 40,
  heightMm: 30,
  angleDeg: 0,
  flipX: false,
  flipY: false,
  locked: false,
  ...extra,
});

const sheet: Sheet = {
  designs: [
    design('d1', 'edited', {
      angleDeg: 90,
      flipX: true,
      halftone: lookSettings('soft-feel', '#ffffff', 0.4),
    }),
    design('d2', 'other'),
    design('d3', 'vec', { xMm: 120, widthMm: 80, heightMm: 40, locked: true }),
  ],
  settings: { ...DEFAULT_SETTINGS, sheetWidthMm: 600 },
};

const withoutAsset = ({ assetId: _assetId, ...rest }: Design) => rest;
const bytesOf = async (blob: Blob | undefined): Promise<number[]> =>
  blob ? Array.from(new Uint8Array(await blob.arrayBuffer())) : [];

async function clipText(ids: string[]): Promise<string> {
  const result = await encodeDesigns(sheet, assets, ids);
  if ('tooLarge' in result) throw new Error('unexpectedly too large');
  return result.text;
}

describe('designs on the clipboard', () => {
  it('round trips only the copied designs, with edits, halftone and the vector source', async () => {
    const text = await clipText(['d3', 'd1']);
    expect(text.startsWith('PrintSheet designs (2). Paste them into PrintSheet.\n')).toBe(true);
    const opened = await decodeDesigns(text);
    expect(opened.sheet.designs.map(withoutAsset)).toEqual(
      [sheet.designs[0] as Design, sheet.designs[2] as Design].map(withoutAsset),
    );
    // Ids come back worked out from the content (content-ids.ts), references moved with them.
    const [edited, vector] = opened.sheet.designs.map((d) => opened.assets.get(d.assetId));
    expect(opened.assets.size).toBe(3);
    expect(edited?.edit?.steps).toEqual(steps);
    expect(await bytesOf(opened.assets.get(edited?.edit?.originalId ?? '')?.blob)).toEqual([
      4, 4, 4,
    ]);
    expect(vector?.id).toBe(`vec-${await sha256(source)}-p1`);
    expect(await vector?.vector?.blob.text()).toBe(await source.text());
    expect(opened.dropped).toBe(0);
    expect(opened.editsDropped).toBe(0);
  });

  it('names one design in the singular', async () => {
    expect((await clipText(['d2'])).split('\n')[0]).toBe(
      'PrintSheet design (1). Paste it into PrintSheet.',
    );
  });

  it('recognises only a marker at the start of a line near the start', async () => {
    const text = await clipText(['d2']);
    expect(isDesignClip(text)).toBe(true);
    expect(isDesignClip(text.slice(text.indexOf(CLIP_MARKER)))).toBe(true);
    expect(isDesignClip('')).toBe(false);
    expect(isDesignClip('Hello there')).toBe(false);
    expect(isDesignClip(`see ${CLIP_MARKER}abc`)).toBe(false);
    expect(isDesignClip(`${'x'.repeat(300)}\n${CLIP_MARKER}abc`)).toBe(false);
  });

  it('still opens when the clipboard turned the line breaks into CRLF or wrapped the body', async () => {
    const text = await clipText(['d1']);
    const crlf = text.replace('\n', '\r\n');
    expect(isDesignClip(crlf)).toBe(true);
    const shapes = async (t: string) => (await decodeDesigns(t)).sheet.designs.map(withoutAsset);
    expect(await shapes(crlf)).toEqual([withoutAsset(sheet.designs[0] as Design)]);
    const [head, body = ''] = text.split(CLIP_MARKER);
    const wrapped = `${head}${CLIP_MARKER}${body.replace(/(.{76})/g, '$1\r\n')}\r\n`;
    expect(await shapes(wrapped)).toEqual([withoutAsset(sheet.designs[0] as Design)]);
  });

  it('a damaged copy throws a message for the user', async () => {
    const text = await clipText(['d1']);
    await expect(decodeDesigns(text.slice(0, text.length - 40))).rejects.toThrow(
      'The copied designs are damaged. Copy them again.',
    );
    await expect(decodeDesigns(`${CLIP_MARKER}%%%not base64`)).rejects.toThrow(/damaged/);
    await expect(decodeDesigns('plain text')).rejects.toThrow(/damaged/);
  });

  it('a copy from a newer PrintSheet asks for a reload', async () => {
    const text = await clipText(['d2']);
    const bytes = Uint8Array.from(atob(text.split(CLIP_MARKER)[1] ?? ''), (c) => c.charCodeAt(0));
    const length = new DataView(bytes.buffer).getUint32(8);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + length))) as Record<
      string,
      unknown
    >;
    header['version'] = 999;
    const newHeader = new TextEncoder().encode(JSON.stringify(header));
    const size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, newHeader.length);
    const rebuilt = new Uint8Array([
      ...bytes.subarray(0, 8),
      ...size,
      ...newHeader,
      ...bytes.subarray(12 + length),
    ]);
    const forged = `${CLIP_MARKER}${btoa(String.fromCharCode(...rebuilt))}`;
    await expect(decodeDesigns(forged)).rejects.toThrow(/newer PrintSheet. Reload the page/);
  });

  it('refuses a copy larger than the limit', async () => {
    expect(await encodeDesigns(sheet, assets, ['d1'], 10)).toEqual({ tooLarge: true });
  });

  it('encodes across chunk boundaries exactly', async () => {
    const big = Array.from({ length: 3 * 8192 * 2 + 7 }, (_, i) => i % 251);
    const many = new Map(assets);
    many.set('other', { ...(assets.get('other') as ImageAsset), blob: png(big) });
    const result = await encodeDesigns(sheet, many, ['d2']);
    if ('tooLarge' in result) throw new Error('unexpectedly too large');
    const opened = await decodeDesigns(result.text);
    const pasted = opened.assets.get(opened.sheet.designs[0]?.assetId ?? '');
    expect(await bytesOf(pasted?.blob)).toEqual(big);
  });
});
