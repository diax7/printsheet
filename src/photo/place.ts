/**
 * Where an image's pixels sit in its root original, and how a design is moved onto a new image
 * of the same root so that the art keeps its printed size and place: a crop shrinks the design
 * around the part that stays, a quarter turn turns the design, and removing an earlier crop
 * grows it back exactly where it was.
 */
import type { Design, ImageAsset } from '@/model/types';
import {
  apply,
  invert,
  multiply,
  resultFrame,
  type Orientation,
  type Point,
  type Size,
} from '@/photo/frame';

/** An image's pixel p, measured from the image's centre, is root pixel `centre + matrix · p`. */
export interface Placement {
  centre: Point;
  matrix: Orientation;
}

const MIRROR_X: Orientation = [-1, 0, 0, 1];
const TURNS: readonly Orientation[] = [
  [1, 0, 0, 1],
  [0, -1, 1, 0],
  [-1, 0, 0, -1],
  [0, 1, -1, 0],
];

/** The placement of the root original itself, or of an image made from it by an edit. */
export function placementOf(asset: ImageAsset, root: Size): Placement {
  if (!asset.edit)
    return { centre: { x: root.w / 2, y: root.h / 2 }, matrix: TURNS[0] as Orientation };
  const frame = resultFrame(asset.edit.steps, root);
  const { trim } = asset.edit;
  const matrix = invert(frame.orientation);
  const offset = apply(matrix, {
    x: trim.x + trim.w / 2 - frame.size.w / 2,
    y: trim.y + trim.h / 2 - frame.size.h / 2,
  });
  return { centre: { x: frame.centre.x + offset.x, y: frame.centre.y + offset.y }, matrix };
}

/** Quarter turns clockwise in a rotation matrix (0 to 3). */
function turnsOf(m: Orientation): number {
  return TURNS.findIndex((t) => t.every((v, i) => v === m[i]));
}

export interface Placed {
  placement: Placement;
  widthPx: number;
  heightPx: number;
}

/**
 * `design`, moved from image `from` to image `to` (both of one root) so every root pixel both
 * images show prints where it printed before. The design's own mirror flags are kept, except
 * that a mirror in the edit toggles flipX; the rest becomes quarter turns of the angle.
 */
export function placeDesign(design: Design, from: Placed, to: Placed): Design {
  const sx = design.widthMm / from.widthPx;
  const sy = design.heightMm / from.heightPx;
  // `change` maps the new image's pixel axes to the old image's.
  const change = multiply(invert(from.placement.matrix), to.placement.matrix);
  const mirrored = change[0] * change[3] - change[1] * change[2] < 0;
  const quarters = turnsOf(mirrored ? multiply(change, MIRROR_X) : change);
  // A mirrored design turns the other way on the sheet.
  const sign = design.flipX !== design.flipY ? -1 : 1;
  const swap = change[0] === 0;
  // The old image's pixel at the new image's centre, then that point on the sheet.
  const d = apply(invert(from.placement.matrix), {
    x: to.placement.centre.x - from.placement.centre.x,
    y: to.placement.centre.y - from.placement.centre.y,
  });
  const local = { x: d.x * sx * (design.flipX ? -1 : 1), y: d.y * sy * (design.flipY ? -1 : 1) };
  const rad = (design.angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    ...design,
    xMm: design.xMm + local.x * cos - local.y * sin,
    yMm: design.yMm + local.x * sin + local.y * cos,
    widthMm: to.widthPx * (swap ? sy : sx),
    heightMm: to.heightPx * (swap ? sx : sy),
    angleDeg: (((design.angleDeg + sign * quarters * 90) % 360) + 360) % 360,
    flipX: mirrored ? !design.flipX : design.flipX,
  };
}
