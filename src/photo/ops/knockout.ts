/**
 * Knockout: takes black (or white) out of the art so the shirt shows through, the usual way to
 * print dark art on a black shirt without a black ink layer. Colours within the tolerance go
 * completely; colours just past it fade (read as the art over that colour, keeping only the
 * art, so a near-black red becomes a see-through red that looks the same on the black shirt);
 * every colour past the fade range stays solid, so the print gets no soft pixels it can avoid.
 */
import type { Rgba } from '@/photo/types';

export interface KnockoutSettings {
  colour: 'black' | 'white';
  /** 0 to 50: how near the colour still goes completely. */
  tolerance: number;
  /** 0 to 100: how far past the tolerance colours fade before they stay solid. */
  fade: number;
}

/** How much of the pixel at `i` is art rather than the colour, 0 to 1. */
function artOf(data: Uint8ClampedArray, i: number, black: boolean): number {
  let art = 0;
  for (let c = 0; c < 3; c++) {
    const v = data[i + c] as number;
    art = Math.max(art, black ? v / 255 : (255 - v) / 255);
  }
  return art;
}

/** How much of the art stays, 0 to 1: none within the tolerance, all past the fade range. */
function keptShare(art: number, tolerance: number, fade: number): number {
  const past = art - tolerance;
  if (fade <= 0) return past > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, past / fade));
}

/** The pixel at `i` as its art alone at `alpha` of its own alpha: over `bg` it looks the same. */
function keepArt(data: Uint8ClampedArray, i: number, bg: readonly number[], alpha: number): void {
  if (alpha === 0) {
    data.fill(0, i, i + 4);
    return;
  }
  for (let c = 0; c < 3; c++) {
    const b = bg[c] as number;
    data[i + c] = b + ((data[i + c] as number) - b) / alpha;
  }
  data[i + 3] = (data[i + 3] as number) * alpha;
}

/** Knocks the colour out in place. */
export function applyKnockout(img: Rgba, s: KnockoutSettings): void {
  const black = s.colour === 'black';
  const bg = black ? [0, 0, 0] : [255, 255, 255];
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const art = artOf(data, i, black);
    const k = keptShare(art, s.tolerance / 100, s.fade / 100);
    if (k >= 1) continue;
    // Within the tolerance it goes; past it, never less than the art's own share, so the colour
    // over the shirt still matches.
    keepArt(data, i, bg, k > 0 ? Math.max(k, art) : 0);
  }
}
