import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SheetDots } from '@/editor/sheet-dots';
import type { Design, ImageAsset } from '@/model/types';
import { lookSettings } from '@/photo/halftone';

const halftone = lookSettings('clean-fades', '#000000', 0.45);

/** Decodes counted, and whether the next decode comes back blank. */
const drawn = { decodes: 0, blank: false };

/** A canvas stand-in: pixels of solid ink, or none when a blank draw is asked for. */
function fakeCanvas(): unknown {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: () => undefined,
      putImageData: () => undefined,
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        drawn.decodes++;
        return { data: new Uint8ClampedArray(w * h * 4).fill(drawn.blank ? 0 : 255) };
      },
    }),
  };
  return canvas;
}

function design(i: number, widthMm = 20): Design {
  return {
    id: `d${i}`,
    assetId: `a${i}`,
    name: `Art ${i}`,
    xMm: 50,
    yMm: 50,
    widthMm,
    heightMm: widthMm,
    angleDeg: 0,
    flipX: false,
    flipY: false,
    locked: false,
    halftone,
  };
}

function asset(i: number): ImageAsset {
  return {
    id: `a${i}`,
    name: `Art ${i}`,
    blob: new Blob(),
    widthPx: 200,
    heightPx: 200,
    hasTransparency: true,
  };
}

/** A sheet of designs: like the canvas, it asks for every render after each one lands. */
function sheetOf(designs: Design[], bytes: number) {
  const shown = new Map<string, string>();
  let zoom = 4;
  const errors: string[] = [];
  const sync = (): void => {
    designs.forEach((d, i) => {
      const render = dots.get(d, asset(i), zoom);
      if (render) shown.set(d.id, render.key);
    });
  };
  const dots: SheetDots = new SheetDots(
    () => sync(),
    (name) => errors.push(name),
    () => shown.values(),
    bytes,
  );
  return {
    dots,
    errors,
    sync,
    zoomTo(next: number) {
      zoom = next;
      sync();
    },
  };
}

/** Runs the timers and the renders they start until nothing is left to do. */
async function settle(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    await vi.runAllTimersAsync();
    if (vi.getTimerCount() === 0) return;
  }
  throw new Error('The renders never settled');
}

// One 20 mm render at 4 px per mm: 80 × 80 × 4 bytes.
const RENDER_BYTES = 80 * 80 * 4;

describe('sheet dots', () => {
  beforeEach(() => {
    drawn.decodes = 0;
    drawn.blank = false;
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: fakeCanvas });
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ close: () => undefined }));
    vi.stubGlobal(
      'ImageData',
      class {
        constructor(
          readonly data: Uint8ClampedArray,
          readonly width: number,
          readonly height: number,
        ) {}
      },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('thirty designs on show settle with one render each, even past the budget', async () => {
    const designs = Array.from({ length: 30 }, (_, i) => design(i));
    const sheet = sheetOf(designs, RENDER_BYTES * 3);
    sheet.sync();
    await settle();
    expect(drawn.decodes).toBe(30);
    expect(sheet.dots.keys()).toHaveLength(30);
    expect(sheet.errors).toEqual([]);
  });

  it('renders no longer on show go, oldest first, until the rest fit the budget', async () => {
    const designs = Array.from({ length: 4 }, (_, i) => design(i));
    const sheet = sheetOf(designs, RENDER_BYTES * 6);
    sheet.sync();
    await settle();
    // Zoomed in, every design asks for a render at 8 px per mm (4 times the bytes).
    sheet.zoomTo(8);
    await settle();
    const keys = sheet.dots.keys();
    expect(keys.filter((k) => k.includes('|160|'))).toHaveLength(4);
    expect(keys.filter((k) => k.includes('|80|'))).toEqual([]);
    expect(drawn.decodes).toBe(8);
  });

  it('a blank draw is a failure, reported once and never retried', async () => {
    drawn.blank = true;
    const sheet = sheetOf([design(0)], RENDER_BYTES * 3);
    sheet.sync();
    await settle();
    sheet.sync();
    await settle();
    expect(sheet.errors).toEqual(['Art 0']);
    expect(sheet.dots.keys()).toEqual([]);
    expect(drawn.decodes).toBe(1);
  });
});
