import type { BackgroundSettings } from '@/photo/ops/background';
import type { AreaSettings, BrushSettings } from '@/photo/ops/brush';
import type { FilterSettings, RecolourSettings } from '@/photo/ops/colour';
import type { GrungeSettings } from '@/photo/ops/grunge';
import type { OutlineSettings } from '@/photo/ops/outline';
import type { SpecksSettings } from '@/photo/ops/specks';
import type { EdgeSettings } from '@/photo/ops/edges';
import type { KnockoutSettings } from '@/photo/ops/knockout';
import type { TransparencySettings } from '@/photo/ops/transparency';

/**
 * The Photo Editor's data: an edited image is its root original plus an ordered list of steps
 * (the recipe), replayed from the root whenever it is shown, re-edited or saved.
 */

/** Straight (not premultiplied) RGBA pixels, row by row. */
export interface Rgba {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A rectangle in the root original's pixels, so removing an earlier step never moves it. */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type EditStep =
  | { id: string; tool: 'crop'; rect: PixelRect }
  /** Quarter turns clockwise, then mirrors, relative to the image as the step before left it. */
  | { id: string; tool: 'turn'; quarter: 0 | 1 | 2 | 3; flipX: boolean; flipY: boolean }
  /** Each from -100 to 100; 0 changes nothing. */
  | { id: string; tool: 'adjust'; brightness: number; contrast: number; saturation: number }
  | ({ id: string; tool: 'background' } & BackgroundSettings)
  | ({ id: string; tool: 'edges' } & EdgeSettings)
  | ({ id: string; tool: 'knockout' } & KnockoutSettings)
  | ({ id: string; tool: 'transparency' } & TransparencySettings)
  | ({ id: string; tool: 'brush' } & BrushSettings)
  | ({ id: string; tool: 'area' } & AreaSettings)
  | ({ id: string; tool: 'specks' } & SpecksSettings)
  | ({ id: string; tool: 'recolour' } & RecolourSettings)
  | ({ id: string; tool: 'filter' } & FilterSettings)
  | ({ id: string; tool: 'grunge' } & GrungeSettings)
  /** Grows the image by `width` on every side, so it is a geometry step like crop. */
  | ({ id: string; tool: 'outline' } & OutlineSettings);

export type EditTool = EditStep['tool'];

export const EDIT_TOOLS: readonly EditTool[] = [
  'crop',
  'turn',
  'adjust',
  'background',
  'edges',
  'knockout',
  'transparency',
  'brush',
  'area',
  'specks',
  'recolour',
  'filter',
  'grunge',
  'outline',
];

/** The tools that change pixels in place and keep the image's size and place. */
export const PIXEL_TOOLS = [
  'background',
  'edges',
  'knockout',
  'transparency',
  'brush',
  'area',
  'specks',
  'grunge',
] as const satisfies readonly EditTool[];

export type PixelStep = Extract<EditStep, { tool: (typeof PIXEL_TOOLS)[number] }>;

/** A recipe longer than this is refused: no real edit needs it, and replay time grows with it. */
export const MAX_EDIT_STEPS = 500;

/** A replayed recipe: its pixels, and where they sit in the root original. */
export interface StepResult {
  image: Rgba;
  /** The result's centre, in root-original pixels. */
  centre: { x: number; y: number };
  /** Result pixels per root-original pixel. */
  scale: number;
}
