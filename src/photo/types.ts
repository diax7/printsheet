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
  | { id: string; tool: 'adjust'; brightness: number; contrast: number; saturation: number };

export type EditTool = EditStep['tool'];

export const EDIT_TOOLS: readonly EditTool[] = ['crop', 'turn', 'adjust'];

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
