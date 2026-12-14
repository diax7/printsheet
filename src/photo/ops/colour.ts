/**
 * Colour maps: Recolour and the colour filters. Each changes a pixel's RGB from that pixel alone
 * and keeps its alpha exactly, like Adjust, so Restore can replay them on the pixels it brings
 * back (see `plainPixels` in the recipe).
 */
import { parseHex } from '@/photo/colour';
import { applyAdjust, type AdjustStep } from '@/photo/ops/adjust';
import type { EditStep, Rgba } from '@/photo/types';

export interface RecolourSettings {
  /** `colour`: every inked pixel takes `colour`. `invert`: RGB inverts. */
  mode: 'colour' | 'invert';
  colour: string;
}

export const FILTER_NAMES = ['grayscale', 'posterize', 'threshold', 'duotone'] as const;
export type FilterName = (typeof FILTER_NAMES)[number];

/** The names the Filters tool and History show. */
export const FILTER_LABELS: Record<FilterName, string> = {
  grayscale: 'Grayscale',
  posterize: 'Posterize',
  threshold: 'Threshold',
  duotone: 'Duotone',
};

export interface FilterSettings {
  filter: FilterName;
  /** How far from the original to the filtered colour, 0 to 100. */
  strength: number;
  /** Posterize: levels per channel, 2 to 8. Threshold: the luma cut, 1 to 254. */
  level: number;
  /** Duotone: the colour of black and of white; the rest runs between them by luma. */
  dark: string;
  light: string;
}

export const FILTER_DEFAULTS: FilterSettings = {
  filter: 'grayscale',
  strength: 80,
  level: 4,
  dark: '#000000',
  light: '#ffffff',
};

/** Rec. 709 luma, 0 to 255. */
const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** In place: each pixel's RGB through `map`, alpha kept; clear pixels are left alone. */
function mapPixels(img: Rgba, map: (r: number, g: number, b: number) => readonly number[]): void {
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const out = map(data[i] as number, data[i + 1] as number, data[i + 2] as number);
    data[i] = out[0] as number;
    data[i + 1] = out[1] as number;
    data[i + 2] = out[2] as number;
  }
}

export function applyRecolour(img: Rgba, s: RecolourSettings): void {
  if (s.mode === 'invert') {
    mapPixels(img, (r, g, b) => [255 - r, 255 - g, 255 - b]);
    return;
  }
  const colour = parseHex(s.colour);
  mapPixels(img, () => colour);
}

/** The filtered colour of one pixel, before strength. */
function filtered(s: FilterSettings): (r: number, g: number, b: number) => readonly number[] {
  if (s.filter === 'grayscale') {
    return (r, g, b) => {
      const y = luma(r, g, b);
      return [y, y, y];
    };
  }
  if (s.filter === 'posterize') {
    const step = 255 / (s.level - 1);
    const snap = (v: number): number => Math.round(v / step) * step;
    return (r, g, b) => [snap(r), snap(g), snap(b)];
  }
  if (s.filter === 'threshold') {
    return (r, g, b) => (luma(r, g, b) >= s.level ? [255, 255, 255] : [0, 0, 0]);
  }
  const dark = parseHex(s.dark);
  const light = parseHex(s.light);
  return (r, g, b) => {
    const t = luma(r, g, b) / 255;
    return dark.map((d, c) => d + ((light[c] as number) - d) * t);
  };
}

export function applyFilter(img: Rgba, s: FilterSettings): void {
  const map = filtered(s);
  const k = s.strength / 100;
  mapPixels(img, (r, g, b) => {
    const f = map(r, g, b);
    return [
      r + ((f[0] as number) - r) * k,
      g + ((f[1] as number) - g) * k,
      b + ((f[2] as number) - b) * k,
    ];
  });
}

/** The steps that map each pixel's colour on its own: Adjust, Recolour and the colour filters. */
export type ColourMapStep = AdjustStep | Extract<EditStep, { tool: 'recolour' | 'filter' }>;

export const isColourMap = (step: EditStep): step is ColourMapStep =>
  step.tool === 'adjust' || step.tool === 'recolour' || step.tool === 'filter';

/** Applies colour maps that follow each other in order; Adjust steps in a row share a pass. */
export function applyColourMaps(img: Rgba, run: readonly ColourMapStep[]): void {
  let i = 0;
  while (i < run.length) {
    const step = run[i] as ColourMapStep;
    if (step.tool === 'adjust') {
      const adjusts: AdjustStep[] = [];
      while (run[i]?.tool === 'adjust') adjusts.push(run[i++] as AdjustStep);
      applyAdjust(img, adjusts);
      continue;
    }
    if (step.tool === 'recolour') applyRecolour(img, step);
    else applyFilter(img, step);
    i++;
  }
}
