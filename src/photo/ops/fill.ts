/**
 * Scanline flood fill, shared by Background (from the border) and Tap area (from one pixel).
 * It fills whole runs of a row at a time and keeps one seed per run on the rows beside it, so
 * its stack stays small even on a large uniform area.
 */

/** Pushes one seed for each run of fillable pixels in the row starting at `row`, `l` to `r`. */
function seedRow(
  stack: number[],
  fillable: (k: number) => boolean,
  row: number,
  l: number,
  r: number,
): void {
  let inRun = false;
  for (let x = l; x <= r; x++) {
    const open = fillable(row + x);
    if (open && !inRun) stack.push(row + x);
    inRun = open;
  }
}

/** The run of fillable pixels in a row around column `x`, as its first and last column. */
function runAround(
  fillable: (k: number) => boolean,
  row: number,
  x: number,
  w: number,
): [number, number] {
  let l = x;
  let r = x;
  while (l > 0 && fillable(row + l - 1)) l--;
  while (r < w - 1 && fillable(row + r + 1)) r++;
  return [l, r];
}

/**
 * The pixels reached from `seeds` (4-connected) through pixels where `near` is true, as a mask
 * of 1s. Seeds where `near` is false are skipped.
 */
export function scanFill(
  seeds: readonly number[],
  near: (k: number) => boolean,
  w: number,
  h: number,
): Uint8Array {
  const out = new Uint8Array(w * h);
  const fillable = (k: number): boolean => out[k] === 0 && near(k);
  const stack = seeds.filter(fillable);
  while (stack.length) {
    const k = stack.pop() as number;
    if (out[k]) continue;
    const y = Math.floor(k / w);
    const row = y * w;
    const [l, r] = runAround(fillable, row, k - row, w);
    out.fill(1, row + l, row + r + 1);
    if (y > 0) seedRow(stack, fillable, row - w, l, r);
    if (y < h - 1) seedRow(stack, fillable, row + w, l, r);
  }
  return out;
}
