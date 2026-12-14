import { describe, expect, it } from 'vitest';
import { halftone, isBinaryAlpha, lookSettings, type HalftoneSettings } from '@/photo/halftone';
import type { Rgba } from '@/photo/types';

/** 300 DPI. */
const PX_PER_MM = 300 / 25.4;

function image(w: number, h: number, paint: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

const alphaAt = (img: Rgba, x: number, y: number): number =>
  img.data[(y * img.width + x) * 4 + 3] ?? 0;

/** A solid orange disc of radius 40 px with a soft glow fading to nothing at radius 110. */
const glow = image(240, 240, (x, y) => {
  const r = Math.hypot(x - 120, y - 120);
  const a = r <= 40 ? 255 : Math.max(0, Math.round(200 * (1 - (r - 40) / 70)));
  return [255, 140, 0, a];
});

/**
 * What a browser canvas gives back for one channel: it keeps colour premultiplied, so a pixel at
 * alpha 3 can only hold a few colours, and this orange reads back as (255, 85, 0) or worse.
 */
const rounded = (c: number, a: number): number =>
  a === 0 ? 0 : Math.min(255, Math.round((Math.round((c * a) / 255) * 255) / a));

const clean = lookSettings('clean-fades', '#000000', 0.45);

/** Sizes of the 4-connected groups of inked pixels inside `region`. */
function components(img: Rgba, region: (x: number, y: number) => boolean): number[] {
  const { width: w, height: h } = img;
  const seen = new Uint8Array(w * h);
  const sizes: number[] = [];
  for (let start = 0; start < w * h; start++) {
    const sx = start % w;
    const sy = Math.floor(start / w);
    if (seen[start] || alphaAt(img, sx, sy) === 0 || !region(sx, sy)) continue;
    let size = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const k = stack.pop() as number;
      size++;
      const x = k % w;
      const y = Math.floor(k / w);
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (seen[n] || alphaAt(img, nx, ny) === 0) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    sizes.push(size);
  }
  return sizes;
}

describe('halftone', () => {
  it('output alpha is only 0 or 255', () => {
    expect(isBinaryAlpha(glow)).toBe(false);
    for (const look of ['clean-fades', 'soft-feel', 'vintage', 'fine-detail'] as const) {
      expect(isBinaryAlpha(halftone(glow, lookSettings(look, '#ffffff', 0.45), PX_PER_MM))).toBe(
        true,
      );
    }
  });

  it('a solid logo is untouched in soft mode', () => {
    const logo = image(100, 60, (x, y) =>
      x > 10 && x < 90 && y > 10 && y < 50 ? [20, 60, 200, 255] : [0, 0, 0, 0],
    );
    expect(halftone(logo, clean, PX_PER_MM).data).toEqual(logo.data);
  });

  it('no ink pixel lies more than 1 px outside an anti-aliased logo 50% outline', () => {
    // A disc with a 3 px anti-aliased rim.
    const disc = image(120, 120, (x, y) => {
      const r = Math.hypot(x + 0.5 - 60, y + 0.5 - 60);
      return [200, 0, 0, Math.round(255 * Math.min(1, Math.max(0, (42 - r) / 3)))];
    });
    const out = halftone(disc, clean, PX_PER_MM);
    for (let y = 0; y < 120; y++) {
      for (let x = 0; x < 120; x++) {
        if (alphaAt(out, x, y) === 0) continue;
        expect(Math.hypot(x + 0.5 - 60, y + 0.5 - 60)).toBeLessThanOrEqual(40.5 + 1);
      }
    }
  });

  it('small text stays solid, even when the whole design is screened', () => {
    // Three 3 px strokes (0.25 mm): thinner than a dot can draw.
    const text = image(80, 40, (x, y) =>
      y >= 10 && y < 30 && x % 20 < 3 ? [10, 10, 10, 255] : [0, 0, 0, 0],
    );
    const out = halftone(text, lookSettings('soft-feel', '#ffffff', 0.45), PX_PER_MM);
    expect(out.data).toEqual(text.data);
  });

  it('no dot is smaller than the smallest dot that holds', () => {
    const minArea = Math.PI * ((0.45 * PX_PER_MM) / 2) ** 2;
    const out = halftone(glow, clean, PX_PER_MM);
    // Dots well inside the glow, away from the solid disc and the outer cut.
    const sizes = components(out, (x, y) => {
      const r = Math.hypot(x - 120, y - 120);
      return r > 60 && r < 100;
    });
    expect(sizes.length).toBeGreaterThan(10);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(minArea * 0.6);
  });

  it('dots are in the source colour, not darkened', () => {
    const out = halftone(glow, clean, PX_PER_MM);
    let inked = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 0) continue;
      inked++;
      expect([out.data[i], out.data[i + 1], out.data[i + 2]]).toEqual([255, 140, 0]);
    }
    expect(inked).toBeGreaterThan(5000);
  });

  it('a dot in a faint glow takes the glow colour, not the colour lost to 8-bit rounding', () => {
    const decoded = image(240, 240, (x, y) => {
      const [r, g, b, a] = glow.data.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 4);
      return [rounded(r ?? 0, a ?? 0), rounded(g ?? 0, a ?? 0), rounded(b ?? 0, a ?? 0), a ?? 0];
    });
    const out = halftone(decoded, clean, PX_PER_MM);
    let faint = 0;
    for (let y = 0; y < 240; y++) {
      for (let x = 0; x < 240; x++) {
        const k = (y * 240 + x) * 4;
        if (out.data[k + 3] === 0) continue;
        if ((decoded.data[k + 3] as number) < 64) faint++;
        expect(Math.abs((out.data[k + 1] as number) - 140)).toBeLessThan(12);
      }
    }
    expect(faint).toBeGreaterThan(50);
  });

  it('vintage on a black shirt leaves black ink areas clear', () => {
    const block = image(120, 120, (x) => (x < 60 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const out = halftone(block, lookSettings('vintage', '#000000', 0.45), PX_PER_MM);
    for (let y = 0; y < 120; y += 7) {
      for (let x = 0; x < 50; x += 7) expect(alphaAt(out, x, y)).toBe(0);
    }
    expect(alphaAt(out, 90, 60) + alphaAt(out, 100, 60) + alphaAt(out, 95, 64)).toBeGreaterThan(0);
  });

  it('a ramp from the shirt colour to the ink colour gives steadily growing dots', () => {
    const ramp = image(400, 80, (x) => {
      const t = x / 399;
      return [255, Math.round(255 * (1 - t)), Math.round(255 * (1 - t)), 255];
    });
    const s: HalftoneSettings = {
      ...lookSettings('soft-feel', '#ffffff', 0.3),
      level: 1,
      fadeReach: 120,
    };
    const out = halftone(ramp, s, PX_PER_MM);
    const ink = [0, 1, 2, 3, 4].map((band) => {
      let n = 0;
      for (let y = 0; y < 80; y++)
        for (let x = band * 80; x < band * 80 + 80; x++) n += alphaAt(out, x, y) ? 1 : 0;
      return n;
    });
    // Dots grow band by band until they merge into solid ink.
    const full = 80 * 80;
    expect(ink[0]).toBeLessThan(full / 4);
    for (let i = 1; i < ink.length; i++) {
      if ((ink[i - 1] as number) < full) expect(ink[i]).toBeGreaterThan(ink[i - 1] as number);
      else expect(ink[i]).toBe(full);
    }
  });

  it('same input and settings give the same bytes', () => {
    const lattice = { cx: 33.3, cy: 71.2, angleRad: 0.7 };
    expect(halftone(glow, clean, PX_PER_MM, lattice).data).toEqual(
      halftone(glow, clean, PX_PER_MM, lattice).data,
    );
  });

  it('mid tones print as dots or holes, close to their coverage; only near-solid tones go solid', () => {
    for (const alpha of [64, 128, 170]) {
      const flat = image(300, 300, () => [30, 90, 200, alpha]);
      const out = halftone(flat, { ...clean, mode: 'whole', level: 1, fadeReach: 10 }, PX_PER_MM);
      let inked = 0;
      // The middle, away from the edge rules.
      for (let y = 50; y < 250; y++)
        for (let x = 50; x < 250; x++) inked += alphaAt(out, x, y) ? 1 : 0;
      const share = inked / (200 * 200);
      expect(Math.abs(share - alpha / 255)).toBeLessThan(0.08);
    }
    const dark = image(300, 300, () => [30, 90, 200, 245]);
    const solid = halftone(dark, { ...clean, mode: 'whole', level: 1, fadeReach: 10 }, PX_PER_MM);
    for (let y = 50; y < 250; y += 9)
      for (let x = 50; x < 250; x += 9) expect(alphaAt(solid, x, y)).toBe(255);
  });

  it('no hole in a dark tone is narrower than the smallest gap', () => {
    const minHole = Math.PI * ((0.4 * PX_PER_MM) / 2) ** 2;
    const flat = image(300, 300, () => [30, 90, 200, 200]);
    const out = halftone(flat, { ...clean, mode: 'whole', level: 1, fadeReach: 10 }, PX_PER_MM);
    // Clear pixels inside the flat area, as their own components.
    const holes = image(300, 300, (x, y) =>
      x > 30 && x < 270 && y > 30 && y < 270 && alphaAt(out, x, y) === 0
        ? [0, 0, 0, 255]
        : [0, 0, 0, 0],
    );
    const sizes = components(holes, (x, y) => x > 40 && x < 260 && y > 40 && y < 260);
    expect(sizes.length).toBeGreaterThan(10);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(minHole * 0.6);
  });
});
