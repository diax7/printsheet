import { describe, expect, it } from 'vitest';
import { applySpecks } from '@/photo/ops/specks';
import type { Rgba } from '@/photo/types';

const SETTINGS = { maxAlpha: 40, maxArea: 20 };

function blank(w: number, h: number): Rgba {
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
}

function ink(img: Rgba, x: number, y: number, alpha: number): void {
  img.data.set([200, 30, 30, alpha], (y * img.width + x) * 4);
}

const alphaAt = (img: Rgba, x: number, y: number): number =>
  img.data[(y * img.width + x) * 4 + 3] as number;

describe('specks', () => {
  it('clears a faint isolated group and keeps faint pixels touching the art', () => {
    const img = blank(30, 30);
    for (let x = 2; x < 5; x++) ink(img, x, 2, 30);
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) ink(img, x, y, 255);
    ink(img, 20, 20, 25);
    ink(img, 9, 15, 35);
    expect(applySpecks(img, SETTINGS)).toBe(1);
    expect(alphaAt(img, 3, 2)).toBe(0);
    expect(img.data[(2 * 30 + 3) * 4]).toBe(0);
    expect(alphaAt(img, 20, 20)).toBe(25);
    expect(alphaAt(img, 9, 15)).toBe(35);
    expect(alphaAt(img, 15, 15)).toBe(255);
  });

  it('joins diagonal neighbours into one group', () => {
    const img = blank(20, 20);
    for (let i = 0; i < 8; i++) ink(img, 2 + i, 2 + i, 30);
    expect(applySpecks(img, { maxAlpha: 40, maxArea: 7 })).toBe(0);
    expect(alphaAt(img, 5, 5)).toBe(30);
    expect(applySpecks(img, { maxAlpha: 40, maxArea: 8 })).toBe(1);
    expect(alphaAt(img, 5, 5)).toBe(0);
  });

  it('keeps a 2 px strong dot and a group with one pixel past the limit', () => {
    const img = blank(20, 20);
    ink(img, 3, 3, 255);
    ink(img, 4, 3, 255);
    ink(img, 10, 10, 30);
    ink(img, 11, 10, 41);
    expect(applySpecks(img, SETTINGS)).toBe(0);
    expect(alphaAt(img, 3, 3)).toBe(255);
    expect(alphaAt(img, 10, 10)).toBe(30);
  });

  it('pre-screened art (a grid of 3 px dots) is kept', () => {
    const img = blank(40, 40);
    for (let y = 1; y < 40; y += 5) {
      for (let x = 1; x < 40; x += 5) {
        for (let d = 0; d < 9; d++) ink(img, x + (d % 3), y + Math.floor(d / 3), 255);
      }
    }
    const before = img.data.slice();
    expect(applySpecks(img, SETTINGS)).toBe(0);
    expect(img.data).toEqual(before);
  });

  it('clears groups Done would clear anyway but does not count them', () => {
    const img = blank(20, 20);
    ink(img, 2, 2, 8);
    ink(img, 10, 10, 30);
    expect(applySpecks(img, SETTINGS)).toBe(1);
    expect(alphaAt(img, 2, 2)).toBe(0);
    expect(alphaAt(img, 10, 10)).toBe(0);
  });

  it('leaves the preview alone', () => {
    const img = blank(20, 20);
    ink(img, 10, 10, 30);
    expect(applySpecks(img, SETTINGS, 0.5)).toBe(0);
    expect(alphaAt(img, 10, 10)).toBe(30);
  });

  it('handles a faint haze over the whole image as one group', () => {
    const img = blank(300, 200);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 20;
    expect(applySpecks(img, { maxAlpha: 40, maxArea: 100 })).toBe(0);
    expect(applySpecks(img, { maxAlpha: 40, maxArea: 60_000 })).toBe(1);
    expect(alphaAt(img, 150, 100)).toBe(0);
  });
});
