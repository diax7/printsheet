# Rounded corners in the Edges tool

**Asked by the owner (2026-12-16):** "In Edges I also want rounded corners, controlled in
pixels, from hard corners a little more rounded until it is a circle." His pick on what the
far end is for a photo that is not square: **a pill from the slider, plus a Circle button**
that cuts the biggest circle from the middle in one tap.

## Decisions

1. **The setting lives on the Edges step.** `EdgeSettings` gains an optional `round`, the
   corner radius in root-original pixels (absent or 0 = hard corners, as in every older
   file). One tool, one step, one History row, as the owner asked for it "inside" Edges. No
   new step kind.
2. **The op.** `applyEdges` runs shrink, then fringe, then rounding, so the curve keeps its
   anti-aliased edge (a shrink after it would cut that edge back to hard pixels). Rounding:
   `r = min(round × scale, w / 2, h / 2)`. In each corner's r × r box, a pixel whose centre
   lies outside the corner circle keeps `alpha × clamp(r − d + 0.5, 0, 1)`, where `d` is its
   distance to the circle's centre. That is O(r²) per corner and never touches the middle. At
   `r = w / 2 = h / 2` it is a circle; on a rectangle at the largest r it is a pill. It counts
   the changed pixels like the rest of `applyEdges`. As built: the circles are measured from
   the box less the shrink (`inset = shrink × scale`); a curve from the full box met the ring a
   shrink clears on a photo in a flat spot on every side (CTO code review, Minor 1).
3. **The slider.** The Edges panel gets "Round corners (px)" from 0 to `ceil(min(w, h) / 2)`
   of the frame before the step (`frameAt(ctx.before, ctx.before.length, ctx.rootSize)`, at
   least 1). It
   defaults to 0, so Edges does what it did before until the slider moves. The step is null
   only when shrink is 0, fringe is off and round is 0. Shrink 1 and Remove fringe stay the
   tool's defaults: on an opaque photo they take a 1 px ring off and recolour the border, which
   is harmless (CTO plan review, Minor 1: stated, not changed). The top is rounded up, so an
   odd side still reaches a full circle (the op stops at half).
   The curve's soft band is about 1 px, under the wide-soft rule, so Fix for print and the
   export check stay quiet.
4. **Circle.** A button under the slider, shown only for a new step (not when editing a step
   from History). `ctx.commit` adds the panel's pending step first, so Circle first marks the
   panel as committed (its `apply()` then returns null) and commits exactly
   `[crop, edges]` as **one undo named "Circle"**, with two History rows (CTO plan review, M1).
   The crop is the biggest whole-pixel square inside the frame region, in root-original
   pixels: the region's edges rounded inwards, the side the shorter of the two, the left-over
   half pixel to the left or top (floor). It is left out when the frame is already that
   square. The Edges step keeps the panel's shrink and fringe, with
   `round = ceil(side / 2)`. If the recipe refuses the steps, the flag is cleared and the
   panel still applies.
5. **Files.** `validate.ts` keeps `round` absent when a file has none (older files and
   sessions) and refuses a value below 0 or above 8192 (half the 16384 px side limit). Project format
   **version 9** marks an Edges step with `round > 0`: a version 8 build reads Edges field by
   field, so it would drop the rounding silently. `fix-for-print.ts` writes no `round`, and
   the panel leaves it out for hard corners.
6. **Upscale and outline.** Upscale runs on the finished recipe, so rounding scales with it.
   An Outline after it follows the rounded shape, like any alpha.

## Tests

- **Unit, `clean-up-ops.test.ts`:**
  - round 0 changes nothing;
  - a corner pixel clears and the middle stays;
  - edge pixels on the curve are partly clear;
  - round past half the shorter side clamps (a pill: the middle of the long side is untouched,
    and the short sides' corners clear);
  - a square at r = side / 2 keeps the middle and clears all four corners;
  - `scale` 0.5 halves the radius.
- **Unit, project-file:** a file with no `round` reads back with none; −1, 8193 and a word
  refuse the edit.
- **Unit, project-file:** version 9 with `round > 0`, still 6 with `round: 0`.
- **e2e, `photo-editor.spec.ts`, both sizes:**
  - Edges, slider to 40 px, Apply, Done: the new asset's corner pixel is clear and its middle
    is solid, and the edit survives a reload.
  - Editing that Edges step from History shows its round and keeps it on Apply.
  - Circle on a non-square opaque image: the recipe is exactly Crop then Edges with
    `round = ceil(side / 2)`, the asset is square, its corners clear and its middle solid;
    one Undo removes both.
