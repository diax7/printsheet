import { describe, expect, it } from 'vitest';
import { lookSettings } from '@/photo/halftone';
import { parseProject, serializeProject, PROJECT_MAGIC } from '@/store/project-file';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';
import type { EditStep } from '@/photo/types';

function asset(id: string, bytes: number[]): ImageAsset {
  return {
    id,
    name: `${id} <b>name</b>.png`,
    blob: new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
    widthPx: 120,
    heightPx: 80,
    hasTransparency: id !== 'a2',
  };
}

const designs: Design[] = [
  {
    id: 'd1',
    assetId: 'a1',
    name: 'Logo',
    xMm: 10.5,
    yMm: 20.25,
    widthMm: 30,
    heightMm: 20,
    angleDeg: 30,
    flipX: true,
    flipY: false,
    locked: true,
  },
  {
    id: 'd2',
    assetId: 'a2',
    name: 'Back print',
    xMm: 200,
    yMm: 300,
    widthMm: 250,
    heightMm: 300,
    angleDeg: 0,
    flipX: false,
    flipY: true,
    locked: false,
  },
  {
    id: 'd3',
    assetId: 'a1',
    name: 'Logo copy',
    xMm: 50,
    yMm: 20,
    widthMm: 30,
    heightMm: 20,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: false,
  },
];

const sheet: Sheet = {
  designs,
  settings: {
    ...DEFAULT_SETTINGS,
    sheetWidthMm: 600,
    lengthMode: 'fixed',
    fixedLengthMm: 1500,
    gapMm: 3,
  },
};
const assets = new Map([
  ['a1', asset('a1', [1, 2, 3, 4, 5])],
  ['a2', asset('a2', [9, 8, 7])],
]);

async function bytesOf(blob: Blob): Promise<number[]> {
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
}

/** Rebuild a file from a header object, so tests can tamper with it. */
async function withHeader(
  file: Blob,
  edit: (header: Record<string, unknown>) => void,
): Promise<Blob> {
  const buffer = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(buffer.buffer);
  const headerLength = view.getUint32(8);
  const header = JSON.parse(
    new TextDecoder().decode(buffer.subarray(12, 12 + headerLength)),
  ) as Record<string, unknown>;
  edit(header);
  const json = new TextEncoder().encode(JSON.stringify(header));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, json.length);
  return new Blob([buffer.subarray(0, 8), length, json, buffer.subarray(12 + headerLength)]);
}

/** The version number written into a project file's header. */
async function versionOf(file: Blob): Promise<unknown> {
  let version: unknown;
  await withHeader(file, (h) => {
    version = h['version'];
  });
  return version;
}

describe('project file', () => {
  it('reopens exactly what was saved', async () => {
    const file = await serializeProject(sheet, assets);
    const opened = await parseProject(file);
    expect(opened.sheet).toEqual(sheet);
    expect(opened.dropped).toBe(0);
    expect([...opened.assets.keys()]).toEqual(['a1', 'a2']);
    for (const [id, original] of assets) {
      const copy = opened.assets.get(id);
      expect(copy?.name).toBe(original.name);
      expect(copy?.widthPx).toBe(120);
      expect(copy?.hasTransparency).toBe(original.hasTransparency);
      expect(copy?.blob.type).toBe('image/png');
      expect(await bytesOf(copy?.blob ?? new Blob())).toEqual(await bytesOf(original.blob));
    }
  });

  it('keeps the file type of each image, and none for an image added before file types', async () => {
    const typed = new Map(assets).set('a1', { ...asset('a1', [1, 2, 3]), format: 'jpg' as const });
    const opened = await parseProject(await serializeProject(sheet, typed));
    expect(opened.assets.get('a1')?.format).toBe('jpg');
    expect(opened.assets.get('a2')).not.toHaveProperty('format');
  });

  it('drops a file type it does not know, and still opens the project', async () => {
    const typed = new Map(assets).set('a1', { ...asset('a1', [1, 2, 3]), format: 'jpg' as const });
    const file = await withHeader(await serializeProject(sheet, typed), (h) => {
      const list = h['assets'] as Array<Record<string, unknown>>;
      if (list[0]) list[0]['format'] = '<script>';
    });
    const opened = await parseProject(file);
    expect(opened.assets.get('a1')).not.toHaveProperty('format');
  });

  it('saves only images the sheet uses', async () => {
    const extra = new Map(assets).set('unused', asset('unused', [42]));
    const opened = await parseProject(await serializeProject(sheet, extra));
    expect(opened.assets.has('unused')).toBe(false);
  });

  it('starts with the PrintSheet signature', async () => {
    const file = await serializeProject(sheet, assets);
    expect(new TextDecoder().decode(new Uint8Array(await file.slice(0, 8).arrayBuffer()))).toBe(
      PROJECT_MAGIC,
    );
  });

  it('refuses a file that is not a PrintSheet project', async () => {
    await expect(parseProject(new Blob(['hello world, not a project']))).rejects.toThrow(
      /not a PrintSheet project/,
    );
    await expect(parseProject(new Blob([]))).rejects.toThrow(/not a PrintSheet project/);
  });

  it('refuses a file cut short', async () => {
    const file = await serializeProject(sheet, assets);
    await expect(parseProject(file.slice(0, file.size - 2))).rejects.toThrow(/damaged/);
    await expect(parseProject(file.slice(0, 14))).rejects.toThrow(/damaged/);
  });

  it('writes version 2 for a split job, so older copies refuse it instead of misreading it', async () => {
    const splitSheet: Sheet = { ...sheet, settings: { ...sheet.settings, layout: 'split' } };
    expect(await versionOf(await serializeProject(sheet, assets))).toBe(1);
    const file = await serializeProject(splitSheet, assets);
    expect(await versionOf(file)).toBe(2);
    expect((await parseProject(file)).sheet.settings.layout).toBe('split');
  });

  it('refuses a project from a newer version', async () => {
    const file = await withHeader(await serializeProject(sheet, assets), (h) => {
      h['version'] = 99;
    });
    await expect(parseProject(file)).rejects.toThrow(/newer version/);
  });

  it('refuses an image stored outside the file', async () => {
    const file = await withHeader(await serializeProject(sheet, assets), (h) => {
      const list = h['assets'] as Array<Record<string, unknown>>;
      if (list[0]) list[0]['offset'] = 1e9;
    });
    await expect(parseProject(file)).rejects.toThrow(/damaged/);
  });

  it('opens the rest of the sheet when one design points at a missing image', async () => {
    const file = await withHeader(await serializeProject(sheet, assets), (h) => {
      const s = h['sheet'] as { designs: Array<Record<string, unknown>> };
      if (s.designs[0]) s.designs[0]['assetId'] = 'nope';
    });
    const opened = await parseProject(file);
    expect(opened.sheet.designs.map((d) => d.id)).toEqual(['d2', 'd3']);
    expect(opened.dropped).toBe(1);
  });

  it('opens the rest of the sheet when one design has impossible numbers', async () => {
    for (const bad of [-5, 'NaN']) {
      const file = await withHeader(await serializeProject(sheet, assets), (h) => {
        const s = h['sheet'] as { designs: Array<Record<string, unknown>> };
        if (s.designs[0]) s.designs[0]['widthMm'] = bad;
      });
      const opened = await parseProject(file);
      expect(opened.sheet.designs).toHaveLength(2);
      expect(opened.dropped).toBe(1);
    }
  });

  it('refuses image entries that overlap or repeat, so a small file cannot claim huge images', async () => {
    const file = await serializeProject(sheet, assets);
    const repeated = await withHeader(file, (h) => {
      const list = h['assets'] as Array<Record<string, unknown>>;
      const first = list[0];
      if (first) for (let i = 0; i < 50; i++) list.push({ ...first, id: `copy${i}` });
    });
    await expect(parseProject(repeated)).rejects.toThrow(/damaged/);
    const sameId = await withHeader(file, (h) => {
      const list = h['assets'] as Array<Record<string, unknown>>;
      if (list[1] && list[0]) list[1]['id'] = list[0]['id'];
    });
    await expect(parseProject(sameId)).rejects.toThrow(/damaged/);
  });

  it('refuses broken sheet settings', async () => {
    for (const edit of [
      (s: { designs: Array<Record<string, unknown>>; settings: Record<string, unknown> }) => {
        s.settings['sheetWidthMm'] = 50000;
      },
      (s: { designs: Array<Record<string, unknown>>; settings: Record<string, unknown> }) => {
        s.settings['lengthMode'] = 'sideways';
      },
    ]) {
      const file = await withHeader(await serializeProject(sheet, assets), (h) =>
        edit(h['sheet'] as never),
      );
      await expect(parseProject(file)).rejects.toThrow(/damaged/);
    }
  });

  it('refuses a header that is not valid JSON', async () => {
    const magic = new TextEncoder().encode(PROJECT_MAGIC);
    const json = new TextEncoder().encode('{"version":1,');
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, json.length);
    await expect(parseProject(new Blob([magic, length, json]))).rejects.toThrow(/damaged/);
  });
});

describe('project file with vector designs', () => {
  const source = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>'], {
    type: 'image/svg+xml',
  });
  const vectorAsset = (id: string, page: number): ImageAsset => ({
    ...asset(id, [7, 7, 7]),
    format: 'pdf',
    vector: {
      type: 'pdf',
      sourceId: 'src-1',
      blob: source,
      page,
      crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.25 },
      sizeMm: { w: 80, h: 40 },
    },
  });
  const vectors = new Map([
    ['a1', vectorAsset('a1', 1)],
    ['a2', vectorAsset('a2', 2)],
  ]);

  it('keeps each vector and stores a source file shared by two pages only once', async () => {
    const file = await serializeProject(sheet, vectors);
    const plain = await serializeProject(sheet, assets);
    expect(file.size - plain.size).toBeLessThan(source.size + 600);
    const opened = await parseProject(file);
    const one = opened.assets.get('a1')?.vector;
    const two = opened.assets.get('a2')?.vector;
    expect(one).toMatchObject({
      type: 'pdf',
      sourceId: 'src-1',
      page: 1,
      sizeMm: { w: 80, h: 40 },
    });
    expect(two?.page).toBe(2);
    expect(one?.crop).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.25 });
    expect(one?.blob).toBe(two?.blob);
    expect(await one?.blob.text()).toBe(await source.text());
  });

  it('writes version 3 only when the sheet uses a vector', async () => {
    expect(await versionOf(await serializeProject(sheet, vectors))).toBe(3);
    expect(await versionOf(await serializeProject(sheet, assets))).toBe(1);
  });

  it('refuses a vector whose source is not in the file', async () => {
    const file = await withHeader(await serializeProject(sheet, vectors), (h) => {
      h['sources'] = [];
    });
    await expect(parseProject(file)).rejects.toThrow(/damaged/);
  });

  it('refuses a vector with an impossible crop, page or size', async () => {
    for (const tamper of [
      (v: Record<string, unknown>) => (v['crop'] = { x: 0.9, y: 0, w: 0.5, h: 1 }),
      (v: Record<string, unknown>) => (v['crop'] = { x: 0, y: 0, w: 0, h: 1 }),
      (v: Record<string, unknown>) => (v['page'] = 0),
      (v: Record<string, unknown>) => (v['type'] = 'eps'),
      (v: Record<string, unknown>) => (v['sizeMm'] = { w: Number.NaN, h: 1 }),
    ]) {
      const file = await withHeader(await serializeProject(sheet, vectors), (h) => {
        const list = h['assets'] as Array<Record<string, unknown>>;
        tamper(list[0]?.['vector'] as Record<string, unknown>);
      });
      await expect(parseProject(file)).rejects.toThrow(/damaged/);
    }
  });

  it('refuses a source whose bytes overlap an image', async () => {
    const file = await withHeader(await serializeProject(sheet, vectors), (h) => {
      const list = h['sources'] as Array<Record<string, unknown>>;
      const images = h['assets'] as Array<Record<string, unknown>>;
      if (list[0]) list[0]['offset'] = images[0]?.['offset'];
    });
    await expect(parseProject(file)).rejects.toThrow(/damaged/);
  });
});

describe('project file with photo edits', () => {
  const steps: EditStep[] = [
    { id: 's1', tool: 'crop', rect: { x: 0, y: 0, w: 60, h: 80 } },
    { id: 's2', tool: 'adjust', brightness: 10, contrast: 0, saturation: 0 },
  ];
  const root = asset('root', [4, 4, 4, 4]);
  const edited: ImageAsset = {
    ...asset('a1', [1, 2, 3, 4, 5]),
    widthPx: 60,
    edit: { originalId: 'root', steps, trim: { x: 0, y: 0, w: 60, h: 80 } },
  };
  const withEdit = new Map([
    ['a1', edited],
    ['a2', asset('a2', [9, 8, 7])],
    ['root', root],
  ]);

  /** The edited test image with one Edges step, rounded by `round` (none when undefined). */
  function roundedAssets(round: number | undefined): Map<string, ImageAsset> {
    const step: EditStep = {
      id: 'e1',
      tool: 'edges',
      shrink: 0,
      fringe: false,
      ...(round === undefined ? {} : { round }),
    };
    const map = new Map(withEdit);
    map.set('a1', { ...edited, edit: { ...edited.edit!, steps: [step] } });
    return map;
  }

  it('a sheet with an edit writes version 4 and reads back the original and steps', async () => {
    const file = await serializeProject(sheet, withEdit);
    expect(await versionOf(file)).toBe(4);
    const opened = await parseProject(file);
    expect(opened.assets.get('a1')?.edit).toEqual({
      originalId: 'root',
      steps,
      trim: { x: 0, y: 0, w: 60, h: 80 },
    });
    expect(await bytesOf(opened.assets.get('root')?.blob as Blob)).toEqual([4, 4, 4, 4]);
    expect(opened.editsDropped).toBe(0);
  });

  it('a halftoned design writes version 5 and reads its settings back', async () => {
    const halftone = lookSettings('soft-feel', '#ffffff', 0.4);
    const dotted = { ...sheet, designs: sheet.designs.map((d) => ({ ...d, halftone })) };
    const file = await serializeProject(dotted, assets);
    expect(await versionOf(file)).toBe(5);
    expect((await parseProject(file)).sheet).toEqual(dotted);
  });

  it('clean-up steps write version 6 and read back; a step out of range refuses the edit', async () => {
    const cleanUp: EditStep[] = [
      { id: 'c1', tool: 'background', colour: '#ffffff', tolerance: 20, mode: 'edges', soft: true },
      { id: 'c2', tool: 'edges', shrink: 1, fringe: true },
      { id: 'c3', tool: 'knockout', colour: 'black', tolerance: 10, fade: 30 },
      { id: 'c4', tool: 'transparency', mode: 'solid', threshold: 128 },
    ];
    const cleaned = new Map(withEdit);
    cleaned.set('a1', { ...edited, edit: { ...edited.edit!, steps: cleanUp } });
    const file = await serializeProject(sheet, cleaned);
    expect(await versionOf(file)).toBe(6);
    expect((await parseProject(file)).assets.get('a1')?.edit?.steps).toEqual(cleanUp);
    for (const bad of [
      { ...cleanUp[0], colour: 'white' },
      { ...cleanUp[1], shrink: 3 },
      { ...cleanUp[2], colour: 'red' },
      // The preview's marking mode is never saved.
      { ...cleanUp[3], mode: 'show' },
    ]) {
      const tampered = await withHeader(file, (h) => {
        const list = h['assets'] as Array<Record<string, unknown>>;
        const entry = list.find((a) => a['id'] === 'a1');
        const edit = entry?.['edit'] as Record<string, unknown>;
        edit['steps'] = [bad];
      });
      const opened = await parseProject(tampered);
      expect(opened.assets.get('a1')?.edit).toBeUndefined();
      expect(opened.editsDropped).toBe(1);
    }
  });

  it('a brush stroke or a tapped area writes version 7; clean-up alone still writes 6', async () => {
    const brushed = new Map(withEdit);
    const stroke: EditStep = { id: 'b1', tool: 'brush', mode: 'erase', radius: 3, points: [2, 2] };
    brushed.set('a1', { ...edited, edit: { ...edited.edit!, steps: [stroke] } });
    const file = await serializeProject(sheet, brushed);
    expect(await versionOf(file)).toBe(7);
    expect((await parseProject(file)).assets.get('a1')?.edit?.steps).toEqual([stroke]);
    const tapped = new Map(withEdit);
    const tap: EditStep = {
      id: 't1',
      tool: 'area',
      x: 1,
      y: 1,
      colour: '#ffffff',
      tolerance: 10,
      reach: 2,
    };
    tapped.set('a1', { ...edited, edit: { ...edited.edit!, steps: [tap] } });
    expect(await versionOf(await serializeProject(sheet, tapped))).toBe(7);
    const specked = new Map(withEdit);
    const specks: EditStep = { id: 'k1', tool: 'specks', maxAlpha: 40, maxArea: 200 };
    specked.set('a1', { ...edited, edit: { ...edited.edit!, steps: [specks] } });
    expect(await versionOf(await serializeProject(sheet, specked))).toBe(7);
  });

  it('rounded corners write version 9 and read back; no rounding stays version 6', async () => {
    const rounded = await serializeProject(sheet, roundedAssets(12));
    expect(await versionOf(rounded)).toBe(9);
    expect((await parseProject(rounded)).assets.get('a1')?.edit?.steps).toMatchObject([
      { tool: 'edges', round: 12 },
    ]);
    expect(await versionOf(await serializeProject(sheet, roundedAssets(0)))).toBe(6);
    const older = await serializeProject(sheet, roundedAssets(undefined));
    expect(await versionOf(older)).toBe(6);
    expect((await parseProject(older)).assets.get('a1')?.edit?.steps[0]).not.toHaveProperty(
      'round',
    );
    for (const bad of [-1, 8193, 2.5, 'big']) {
      const tampered = await withHeader(rounded, (h) => {
        const list = h['assets'] as Array<Record<string, unknown>>;
        const edit = list.find((a) => a['id'] === 'a1')?.['edit'] as Record<string, unknown>;
        (edit['steps'] as Array<Record<string, unknown>>)[0]!['round'] = bad;
      });
      expect((await parseProject(tampered)).editsDropped).toBe(1);
    }
  });

  it('a colour step writes version 8', async () => {
    const recoloured = new Map(withEdit);
    const step: EditStep = { id: 'r1', tool: 'recolour', mode: 'invert', colour: '#000000' };
    recoloured.set('a1', { ...edited, edit: { ...edited.edit!, steps: [step] } });
    const file = await serializeProject(sheet, recoloured);
    expect(await versionOf(file)).toBe(8);
    expect((await parseProject(file)).assets.get('a1')?.edit?.steps).toEqual([step]);
    const grunged = new Map(withEdit);
    const grunge: EditStep = { id: 'g1', tool: 'grunge', amount: 30, cell: 10, seed: 4 };
    grunged.set('a1', { ...edited, edit: { ...edited.edit!, steps: [grunge] } });
    expect(await versionOf(await serializeProject(sheet, grunged))).toBe(8);
    const outlined = new Map(withEdit);
    const outline: EditStep = {
      id: 'o1',
      tool: 'outline',
      width: 4,
      colour: '#ffffff',
      minArea: 2,
    };
    outlined.set('a1', { ...edited, edit: { ...edited.edit!, steps: [outline] } });
    expect(await versionOf(await serializeProject(sheet, outlined))).toBe(8);
    // An upscale alone, with no step, still needs version 8; it loads back as it was.
    const upscaled = new Map(withEdit);
    const twice = {
      ...edited.edit!,
      steps: [],
      upscale: 2 as const,
      trim: { x: 0, y: 0, w: 2, h: 2 },
    };
    upscaled.set('a1', { ...edited, edit: twice });
    const saved = await serializeProject(sheet, upscaled);
    expect(await versionOf(saved)).toBe(8);
    expect((await parseProject(saved)).assets.get('a1')?.edit).toMatchObject({ upscale: 2 });
  });

  it('a sheet without edits still writes version 1, 2 or 3 as before', async () => {
    expect(await versionOf(await serializeProject(sheet, assets))).toBe(1);
    const split = { ...sheet, settings: { ...sheet.settings, layout: 'split' as const } };
    expect(await versionOf(await serializeProject(split, assets))).toBe(2);
    // An original kept in memory but used by no edit on this sheet changes nothing.
    expect(
      await versionOf(await serializeProject(sheet, new Map([...assets, ['root', root]]))),
    ).toBe(1);
  });

  it('a crafted file with a self or missing originalId opens without the edit', async () => {
    const file = await serializeProject(sheet, withEdit);
    for (const originalId of ['a1', 'gone']) {
      const crafted = await withHeader(file, (h) => {
        const entries = h['assets'] as Array<Record<string, unknown>>;
        const entry = entries.find((e) => e['id'] === 'a1') as Record<string, unknown>;
        entry['edit'] = { originalId, steps };
      });
      const opened = await parseProject(crafted);
      expect(opened.assets.get('a1')?.edit).toBeUndefined();
      expect(opened.assets.get('a1')?.widthPx).toBe(60);
      expect(opened.sheet.designs).toHaveLength(3);
      expect(opened.editsDropped).toBe(1);
    }
  });
});
