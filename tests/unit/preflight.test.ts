import { describe, expect, it } from 'vitest';
import {
  editTarget,
  findSoftAssets,
  preflightRows,
  type PreflightInput,
  type SoftCheck,
} from '@/editor/preflight';
import { halftoneBlocker } from '@/export/halftone-pass';
import { clearFaintPixels } from '@/image/trim';
import { DEFAULT_PREFS } from '@/prefs';
import { DEFAULT_SETTINGS, type Design, type ImageAsset, type Sheet } from '@/model/types';
import { mostlyWideSoft } from '@/photo/fix-for-print';
import { lookSettings } from '@/photo/halftone';
import { softCount } from '@/photo/ops/transparency';
import type { Rgba } from '@/photo/types';

const dots = lookSettings('clean-fades', '#000000', 0.45);

function asset(id: string, over: Partial<ImageAsset> = {}): ImageAsset {
  return {
    id,
    name: id,
    blob: new Blob(),
    widthPx: 1200,
    heightPx: 1200,
    hasTransparency: true,
    ...over,
  };
}

/** Designs 100 mm square, in a row 150 mm apart so none is too close. */
function design(id: string, assetId: string, over: Partial<Design> = {}): Design {
  const n = Number(id.replace(/\D/g, '')) || 0;
  return {
    id,
    assetId,
    name: id,
    xMm: 60 + n * 150,
    yMm: 60,
    widthMm: 100,
    heightMm: 100,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: false,
    ...over,
  };
}

function input(designs: Design[], over: Partial<PreflightInput> = {}): PreflightInput {
  const sheet: Sheet = { designs, settings: { ...DEFAULT_SETTINGS, sheetWidthMm: 1600 } };
  const assets = new Map<string, ImageAsset>([
    ['a1', asset('a1')],
    [
      'vec',
      asset('vec', {
        vector: {
          type: 'svg',
          sourceId: 's',
          blob: new Blob(),
          page: 1,
          crop: { x: 0, y: 0, w: 1, h: 1 },
        } as unknown as NonNullable<ImageAsset['vector']>,
      }),
    ],
    ['solid', asset('solid', { hasTransparency: false })],
  ]);
  return {
    sheet,
    assets,
    options: { ...DEFAULT_PREFS.exportOptions, fileName: 'x' },
    smallestDotMm: 0.45,
    softAssets: new Set(['a1', 'vec']),
    ...over,
  };
}

/** PNG export options at `pngDpi`. */
const png = (pngDpi: 150 | 300): PreflightInput['options'] => ({
  ...DEFAULT_PREFS.exportOptions,
  fileName: 'x',
  format: 'png',
  pngDpi,
});

const kinds = (i: PreflightInput): string[] => preflightRows(i).map((r) => r.kind);

/** A check that counts its calls and answers from `soft`. */
function countingCheck(screen: Record<string, 'soft' | 'hard' | 'maybe'>, full: Set<string>) {
  const calls: string[] = [];
  const check: SoftCheck = {
    screen: async (a) => {
      calls.push(`screen:${a.id}`);
      return screen[a.id] ?? 'hard';
    },
    confirm: async (a) => {
      calls.push(`confirm:${a.id}`);
      return full.has(a.id);
    },
  };
  return { check, calls };
}

/** Alpha-only dots of 3 px at a 5 px pitch, as a pre-screened print looks. */
function dotGrid(side: number): Rgba {
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (x % 5 < 3 && y % 5 < 3) data.set([0, 0, 0, 255], (y * side + x) * 4);
    }
  }
  return { data, width: side, height: side };
}

/** A box average shrink by `k`, as a screen preview resamples. */
function shrink(img: Rgba, k: number): Rgba {
  const w = Math.floor(img.width / k);
  const h = Math.floor(img.height / k);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let dy = 0; dy < k; dy++) {
        for (let dx = 0; dx < k; dx++)
          a += img.data[((y * k + dy) * img.width + x * k + dx) * 4 + 3] ?? 0;
      }
      data[(y * w + x) * 4 + 3] = Math.round(a / (k * k));
    }
  }
  return { data, width: w, height: h };
}

function wideSoft(img: Rgba): boolean {
  clearFaintPixels(img.data);
  return mostlyWideSoft(softCount(img));
}

describe('preflight rows', () => {
  it('no rows on a clean sheet', () => {
    expect(kinds(input([design('d1', 'a1')], { softAssets: new Set() }))).toEqual([]);
  });

  it('a soft raster design without halftone is a soft row; with halftone it is not', () => {
    expect(kinds(input([design('d1', 'a1')]))).toEqual(['soft']);
    expect(kinds(input([design('d1', 'a1', { halftone: dots })]))).toEqual([]);
  });

  it('a vector design is never a soft row', () => {
    expect(kinds(input([design('d1', 'vec')]))).toEqual([]);
  });

  it('two copies of one soft image count as two designs', () => {
    const [row] = preflightRows(input([design('d1', 'a1'), design('d2', 'a1')]));
    expect(row).toMatchObject({ kind: 'soft', ids: ['d1', 'd2'] });
    expect(row?.text).toBe('2 designs have soft parts that print as haze.');
  });

  it('a design with no transparency is its own row', () => {
    const rows = preflightRows(input([design('d1', 'solid')]));
    expect(rows).toEqual([
      { kind: 'no-transparency', text: '1 design has no transparent background.', ids: ['d1'] },
    ]);
  });

  it('a halftone with minDotMm below the preference is a small-dots row; at it, no row', () => {
    const small = design('d1', 'a1', { halftone: { ...dots, minDotMm: 0.3 } });
    expect(kinds(input([small]))).toEqual(['small-dots']);
    const same = design('d1', 'a1', { halftone: { ...dots, minDotMm: 0.45 } });
    expect(kinds(input([same]))).toEqual([]);
  });

  it('PNG 150 DPI with a halftone design is a halftone-dpi row; 300 DPI or PDF, none', () => {
    const d = [design('d1', 'a1', { halftone: dots })];
    expect(kinds(input(d, { options: png(150) }))).toEqual(['halftone-dpi']);
    expect(kinds(input(d, { options: png(300) }))).toEqual([]);
    expect(kinds(input(d, { options: { ...png(150), format: 'pdf' } }))).toEqual([]);
    expect(
      kinds(input([design('d1', 'a1')], { options: png(150), softAssets: new Set() })),
    ).toEqual([]);
  });

  it('too close and blurry designs are rows of their own, after the fixable ones', () => {
    const near = [design('d1', 'a1'), design('d2', 'a1', { xMm: 160 + 2 })];
    expect(kinds(input(near, { softAssets: new Set() }))).toEqual(['too-close']);
    const small = asset('a1', { widthPx: 100, heightPx: 100 });
    const blurry = input([design('d1', 'a1')], { softAssets: new Set() });
    blurry.assets = new Map([['a1', small]]);
    expect(kinds(blurry)).toEqual(['sharpness']);
  });

  it('Edit photo picks the first unlocked raster design, and none when all are locked', () => {
    const i = input([
      design('d1', 'vec'),
      design('d2', 'a1', { locked: true }),
      design('d3', 'a1'),
    ]);
    const row = { kind: 'soft' as const, text: '', ids: ['d1', 'd2', 'd3'] };
    expect(editTarget(row, i.sheet, i.assets)).toBe('d3');
    expect(editTarget({ ...row, ids: ['d1', 'd2'] }, i.sheet, i.assets)).toBeNull();
  });

  it('Use 300 DPI can make a large halftone design pass the screen area, which then blocks', () => {
    const big = design('d1', 'a1', { widthMm: 400, heightMm: 400, halftone: dots });
    // 400 mm is 2362 px a side at 150 DPI (5.6 MP) and 4724 px at 300 DPI (22.3 MP).
    const area = 10_000_000;
    expect(halftoneBlocker([big], 150, area)).toBeNull();
    expect(halftoneBlocker([big], 300, area)).toMatch(/./);
  });
});

describe('the soft check', () => {
  it('checks each asset once', async () => {
    const { check, calls } = countingCheck({ once1: 'soft' }, new Set());
    const one = asset('once1');
    const signal = new AbortController().signal;
    expect(await findSoftAssets([one, one], check, signal)).toEqual(new Set(['once1']));
    await findSoftAssets([one], check, signal);
    expect(calls).toEqual(['screen:once1']);
  });

  it('a flag from the screen is not soft when the full-size check says no', async () => {
    const { check, calls } = countingCheck(
      { maybeNo: 'maybe', maybeYes: 'maybe', hard1: 'hard' },
      new Set(['maybeYes']),
    );
    const found = await findSoftAssets(
      [asset('maybeNo'), asset('maybeYes'), asset('hard1')],
      check,
      new AbortController().signal,
    );
    expect(found).toEqual(new Set(['maybeYes']));
    expect(calls).toEqual([
      'screen:maybeNo',
      'confirm:maybeNo',
      'screen:maybeYes',
      'confirm:maybeYes',
      'screen:hard1',
    ]);
  });

  it('closing the dialog stops the check', async () => {
    const stop = new AbortController();
    const { check, calls } = countingCheck({ stop1: 'soft', stop2: 'soft' }, new Set());
    const found = await findSoftAssets([asset('stop1'), asset('stop2')], check, stop.signal, () =>
      stop.abort(),
    );
    expect(found).toEqual(new Set(['stop1']));
    expect(calls).toEqual(['screen:stop1']);
  });

  it('a check that fails is not remembered and is tried again', async () => {
    let fail = true;
    const check: SoftCheck = {
      screen: async () => {
        if (fail) throw new Error('worker stopped');
        return 'soft';
      },
      confirm: async () => false,
    };
    const signal = new AbortController().signal;
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      expect(await findSoftAssets([asset('flaky1')], check, signal)).toEqual(new Set());
    } finally {
      console.warn = warn;
    }
    fail = false;
    expect(await findSoftAssets([asset('flaky1')], check, signal)).toEqual(new Set(['flaky1']));
  });

  it('a run started while another checks the same asset waits for it; confirm runs once', async () => {
    let confirms = 0;
    let running = 0;
    let peak = 0;
    const gate: { release?: (soft: boolean) => void } = {};
    const check: SoftCheck = {
      screen: async () => 'maybe',
      confirm: async () => {
        confirms++;
        running++;
        peak = Math.max(peak, running);
        const soft = await new Promise<boolean>((resolve) => (gate.release = resolve));
        running--;
        return soft;
      },
    };
    const first = new AbortController();
    const one = asset('overlap1');
    const firstRun = findSoftAssets([one], check, first.signal);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The dialog closes and opens again while the first run is still on the image.
    first.abort();
    const secondRun = findSoftAssets([one], check, new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 0));
    gate.release?.(true);
    expect(await secondRun).toEqual(new Set(['overlap1']));
    expect(await firstRun).toEqual(new Set());
    expect(confirms).toBe(1);
    expect(peak).toBe(1);
  });

  it('a 3 px dot grid shrunk 4x is flagged by softCount but not at full size', () => {
    const grid = dotGrid(300);
    // At 4x every preview pixel mixes dots and gaps: all soft, as a resampled preview is.
    expect(wideSoft(shrink(grid, 4))).toBe(true);
    expect(wideSoft(grid)).toBe(false);
  });
});
