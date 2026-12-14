import { describe, expect, it } from 'vitest';
import { decode } from 'fast-png';
import { openSession } from '@/photo/client';
import { halftone, isBinaryAlpha, lookSettings } from '@/photo/halftone';
import { replay } from '@/photo/recipe';
import { softCount } from '@/photo/ops/transparency';
import type { EditStep, Rgba } from '@/photo/types';

function pattern(width: number, height: number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([i % 256, (i * 7) % 256, 90, 200], i * 4);
  return { width, height, data };
}

const brighter = (n: number): EditStep => ({
  id: `b${n}`,
  tool: 'adjust',
  brightness: n,
  contrast: 0,
  saturation: 0,
});

/** Hard-edged stripes 13 px wide, wider than the preview: shrunk, their edges blend. */
function stripes(width: number, height: number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++)
      if (x % 26 < 13) data.set([20, 90, 200, 255], (y * width + x) * 4);
  }
  return { width, height, data };
}

describe('the editor engine client', () => {
  it('answers Fix for print on the main thread, fresh when the facts change', async () => {
    const img: Rgba = { width: 60, height: 60, data: new Uint8ClampedArray(60 * 60 * 4) };
    for (let y = 20; y < 40; y++)
      for (let x = 20; x < 40; x++) img.data.set([0, 0, 0, 255], (y * 60 + x) * 4);
    for (let d = 0; d < 9; d++)
      img.data.set([0, 0, 0, 30], ((2 + Math.floor(d / 3)) * 60 + 2 + (d % 3)) * 4);
    const session = await openSession(img);
    expect(session.onMainThread).toBe(true);
    // A 3 × 3 speck is 9 pixels: within 2 mm² at 3 px per mm (18 px), past it at 2 (8 px).
    const big = await session.fixes([], { pxPerMm: 3, halftone: false });
    expect(big.map((f) => f.id)).toEqual(['specks']);
    expect(big[0]?.steps[0]).toMatchObject({ maxArea: 18 });
    expect(await session.fixes([], { pxPerMm: 2, halftone: false })).toEqual([]);
    session.close();
  });

  it('counts soft pixels at full size, where a hard edge has none', async () => {
    const session = await openSession(stripes(4000, 40));
    const preview = await session.still([]);
    expect(preview.scale).toBeLessThan(1);
    expect(softCount(preview.image).soft).toBeGreaterThan(0);
    const inked = softCount(stripes(4000, 40)).inked;
    expect(await session.softCount([])).toEqual({ soft: 0, wide: 0, inked });
    session.close();
  });

  it('runs on the main thread when there is no worker', async () => {
    const session = await openSession(pattern(8, 8));
    expect(session.onMainThread).toBe(true);
    session.close();
  });

  it('latest preview wins and older ones resolve null', async () => {
    const root = pattern(40, 30);
    const copy = { ...root, data: root.data.slice() };
    const session = await openSession(root);
    const results = await Promise.all([
      session.preview([brighter(10)]),
      session.preview([brighter(20)]),
      session.preview([brighter(30)]),
    ]);
    expect(results[0]).toBeNull();
    expect(results[1]).toBeNull();
    expect(results[2]?.image.data).toEqual(replay(copy, [brighter(30)], { scale: 1 }).image.data);
    // Once nothing is waiting, a single request is answered.
    expect(await session.preview([brighter(5)])).not.toBeNull();
  });

  it('a failed preview rejects only when it is the newest', async () => {
    const session = await openSession(pattern(10, 10));
    const outside: EditStep[] = [
      { id: 'a', tool: 'crop', rect: { x: 0, y: 0, w: 2, h: 2 } },
      { id: 'b', tool: 'crop', rect: { x: 5, y: 5, w: 2, h: 2 } },
    ];
    await expect(session.preview(outside)).rejects.toThrow(/leaves nothing/);
    // In flight and failing, but no longer the newest: it resolves null.
    const failing = session.preview(outside);
    const newer = session.preview([brighter(2)]);
    expect(await failing).toBeNull();
    expect(await newer).not.toBeNull();
    // Waiting and replaced before it ran: it resolves null too.
    const first = session.preview([brighter(1)]);
    const replaced = session.preview(outside);
    const last = session.preview([brighter(3)]);
    expect(await replaced).toBeNull();
    expect(await first).toBeNull();
    expect(await last).not.toBeNull();
  });

  it('a preview with dots is screened at the printed pitch; still() and later previews are not', async () => {
    const root = pattern(400, 300);
    const session = await openSession(root);
    // 400 px printed 100 mm wide: 4 px per mm, the same at preview scale 1.
    const dots = { settings: lookSettings('clean-fades', '#141414', 0.45), mmPerRootPx: 0.25 };
    const screened = await session.preview([], 'rest', dots);
    expect(screened && isBinaryAlpha(screened.image)).toBe(true);
    expect(screened?.image.data).toEqual(halftone(pattern(400, 300), dots.settings, 4).data);
    const plain = await session.still([]);
    expect(plain.image.data).toEqual(pattern(400, 300).data);
    expect((await session.preview([]))?.image.data).toEqual(pattern(400, 300).data);
    session.close();
  });

  it('finish() returns the replayed pixels as a PNG, trimmed and masked', async () => {
    const root = pattern(300, 200);
    // A clear border 10 px wide on the left: the turn takes it to the top and the mirror to the bottom.
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < 30; x++) root.data[(y * 300 + x) * 4 + 3] = 0;
    }
    const copy = { ...root, data: root.data.slice() };
    const steps: EditStep[] = [
      { id: 'c', tool: 'crop', rect: { x: 20, y: 10, w: 250, h: 150 } },
      { id: 't', tool: 'turn', quarter: 1, flipX: false, flipY: true },
      brighter(15),
    ];
    const session = await openSession(root);
    const out = await session.finish(steps);
    const full = replay(copy, steps, { scale: 1 }).image;
    expect(out.trim).toEqual({ x: 0, y: 0, w: 150, h: 240 });
    expect([out.widthPx, out.heightPx, out.hasTransparency]).toEqual([150, 240, true]);
    const png = decode(new Uint8Array(await out.png.arrayBuffer()));
    expect([png.width, png.height]).toEqual([150, 240]);
    expect(Uint8ClampedArray.from(png.data)).toEqual(full.data.slice(0, 150 * 240 * 4));
    expect(out.mask.cells.every((c) => c === 1)).toBe(true);
    expect(out.hash).toMatch(/^[0-9a-f]{24}$/);
  });

  it('finish() with upscale 2 doubles the art; its trim is in the whole upscaled result', async () => {
    // Off-centre art with uneven margins: a red block at x 10..39, y 50..69 of 100 × 80.
    const root: Rgba = { width: 100, height: 80, data: new Uint8ClampedArray(100 * 80 * 4) };
    for (let y = 50; y < 70; y++)
      for (let x = 10; x < 40; x++) root.data.set([255, 0, 0, 255], (y * 100 + x) * 4);
    const session = await openSession(root);
    const out = await session.finish([], 2);
    const { trim } = out;
    // About twice the block (the kernel adds at most a pixel of soft edge on each side).
    expect(trim.w).toBeGreaterThanOrEqual(60);
    expect(trim.w).toBeLessThanOrEqual(62);
    expect(trim.h).toBeGreaterThanOrEqual(40);
    expect(trim.h).toBeLessThanOrEqual(42);
    // Its centre is the block's centre, doubled: the art keeps its place.
    expect(trim.x + trim.w / 2).toBeCloseTo(2 * 25, 5);
    expect(trim.y + trim.h / 2).toBeCloseTo(2 * 60, 5);
    expect([out.widthPx, out.heightPx]).toEqual([trim.w, trim.h]);
    const png = decode(new Uint8Array(await out.png.arrayBuffer()));
    expect([png.width, png.height]).toEqual([trim.w, trim.h]);
    for (let i = 0; i < png.data.length; i += 4) {
      if (png.data[i + 3]) expect(Array.from(png.data.subarray(i, i + 3))).toEqual([255, 0, 0]);
    }
    // Art at the image's edge: the first crop is clamped there, so the trim starts at 0.
    const corner: Rgba = { width: 50, height: 50, data: new Uint8ClampedArray(50 * 50 * 4) };
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 10; x++) corner.data.set([0, 0, 255, 255], (y * 50 + x) * 4);
    const edge = await (await openSession(corner)).finish([], 2);
    expect(edge.trim).toMatchObject({ x: 0, y: 0 });
    expect(edge.trim.w).toBeGreaterThanOrEqual(20);
  });

  it('finish() refuses a result with nothing left to print', async () => {
    const root = pattern(20, 20);
    for (let i = 3; i < root.data.length; i += 4) root.data[i] = 5;
    const session = await openSession(root);
    await expect(session.finish([])).rejects.toThrow('Nothing left to print');
  });
});
