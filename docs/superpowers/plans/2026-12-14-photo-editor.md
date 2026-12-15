# Photo Editor: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.
>
> - **Delivery:** build phase by phase. Each phase is tested, CTO-reviewed and released on its
>   own: commit on `build/v1`, then a `git commit-tree` release commit on `release`, pushed as a
>   branch, a pull request, CI green, squash merge.
> - **Phase 1 order:** 1.1, then 1.2 and 1.3, then 1.7, then 1.4 and 1.8, then 1.5 and 1.6.
>   Saved data comes before Done, so Done's browser tests run against real persistence.
> - **TDD:** each step starts with the failing test.
> - **Detail:** Phase 1 is written to step level. Each later phase is written to task level
>   (files, interfaces, test names and assertions), and its steps are written when the phase
>   before it has shipped. Its interfaces may move with what Phase 1 teaches.

**Revision 2 (2026-12-14).**
- **CTO plan review:** v1 scored 84 (NO-GO, no blocker). Revision 2 scored **92, GO**.
- **Findings:** every finding from both reviews is taken. The list is at the end.

**Goal:** a Photo Editor screen for one design's image. It is premium and simple, opens
already doing the likely fix, and offers control when wanted. Every step stays editable or
removable forever, and halftone prints cleanly on DTF with any printer.

**Architecture:**
- **Original plus recipe.** An edited image is its root original plus an ordered list of steps
  (the recipe).
- **Where the work runs.** The worker holds the original once and replays the pixel steps: on a
  small copy for the live preview, and at full size on Done.
- **Done.**
  - The result goes through the import pipeline: faint pixels cleared, the image trimmed,
    transparency set, the ink mask rebuilt.
  - It is stored as a new image carrying `edit: { originalId, steps }`.
  - The design or designs move onto it in one sheet commit, so one undo reverts the whole edit.
- **Halftone is not a pixel step.**
  - It is settings on the design (`Design.halftone`), never baked into a bitmap.
  - On screen it is drawn at the placed size, in the design's own frame.
  - In every export it is drawn inside the export worker, in the final pixel grid, and never
    resampled afterwards.
- **The shell** is one screen: a stage with zoom and compare, one tool open at a time, a
  History list, and a session that autosaves.

**Tech stack:**
- TypeScript and a Vite single-file build. Fabric 7 for the sheet only; the editor stage is a
  plain canvas.
- Pixel work is pure functions on `Uint8ClampedArray`. It runs in an **inline classic worker**:
  module workers failed from `file://` (`src/export/worker.ts:4`).
- No new dependency.

**Spec:**
- `docs/superpowers/plans/2026-11-18-roadmap.md` item 6.
- The owner's answers of 2026-12-14:
  - **Edit history:** keep the original and an edit history.
  - **Halftone looks:** four of them, Clean fades (the default), Soft feel, Vintage and Fine
    detail. Dot size and the rest go under More options.
  - **Additions:** all five, Fix for print, tap to erase one colour area, the print-size view,
    the test strip on the sheet, and preflight before export.
  - **Recolour:** as proposed, the whole design in one colour, plus invert. There is no from/to
    colour replace.
  - **Printers:** no tuning to one shop. PrintSheet works with any printer or print company and
    stays flexible through options.
- Research:
  - `docs/superpowers/research/2026-12-13-dtf-halftone-tools.md`
  - `docs/superpowers/research/2026-12-13-photo-editor-ux.md`

**Order.** The roadmap keeps item 4 (quantity per design) and item 5 (size presets, recent
sheets) first. This plan starts when they have shipped, unless the owner moves it up. Inside
this plan, halftone comes right after the shell: it is the owner's main concern and the highest
technical risk.

## Decisions this plan fixes

1. **Where the recipe lives.**
   - **The edited image.** History snapshots hold only the `Sheet`; images sit in the asset
     map. An edited image is a normal `ImageAsset` with
     `edit?: { originalId: string; steps: EditStep[]; fromVector?: string }`.
   - **Undo.** Undo brings back the old `assetId`, and that image is still in the map with its
     older recipe, so Undo and History agree.
   - **`originalId`** always points at the **root** original, never at another edited image.
     Re-editing replays the recipe from the root.
   - **Image ids.** The id of an edited image hashes its pixels **and** its recipe.
   - **Back to original then Done** puts the design back on the root original's id. It creates
     no new image.
   - **Validation:**
     - `originalId` must exist.
     - It must not be the image itself.
     - It must not point at an edited image.
     - `fromVector` must exist and must be a vector image.
     - The step list has at most 500 steps.
   - **Missing original.** A file whose original is missing drops `edit`, keeps the edited
     image, and says so once.
2. **Copies.** Done asks once, "Change all 4 copies / Only this one", whenever other designs
   use the same image. All copies is the default. Halftone follows the same choice.
3. **Halftone render keys.**
   - **On screen** the halftone is drawn in the design's own frame, and Fabric rotates it.
     - The key is `assetId | widthMm | heightMm | settings | pxPerMm`.
     - Copies of the same size share one render.
     - The cache is bounded (LRU, 24 renders).
   - **In export** it is drawn in the final grid (see the export section). Two copies at
     different sizes always get two renders, each with its dots in mm.
4. **Geometry on Done.**
   - **The step result.** `StepResult` reports the result's **centre in original pixels** and
     its scale (pixels per original pixel), not a top-left offset, so quarter turns compose.
   - **The trim.** Done folds in the trim offset from the import pipeline.
   - **The frame.** For a design that is already edited, mm per pixel and the centre are
     measured from the **old result's** frame, worked out by replaying the old recipe's geometry
     steps. "Crop, Done, reopen, remove the crop, Done" therefore never makes the design jump.
   - **Printed scale.** The art keeps its printed scale and place, and Upscale 2x keeps the cm
     size.
   - **Refused results.** A fully erased result is refused: "Nothing left to print. Undo the
     last step."
5. **Vector designs.**
   - **Halftone** works on a vector design without changing it: the export worker screens the
     print-size drawing that `renderVectorsForExport` already makes.
   - **A pixel tool** asks first: *"Edit as an image? It will no longer stay sharp at any
     size."*
   - **Converting.** The vector is drawn **once**, at its largest placed size × 300 DPI, capped
     by the limits. That raster becomes the root original, so crop rects and masks have a fixed
     frame.
   - **Getting the vector back.** `edit.fromVector` holds the vector image's id, and Back to
     original restores it.
6. **Saved data.**
   - **`usedAssetIds(sheet, assets)`** is one function returning the images designs use plus
     each one's `edit.originalId` and `edit.fromVector`. The autosave loop, `serializeProject`
     and `parseProject` all use it, and `referencedAssetIds()` applies it across history.
     Recent sheets (`src/store/recent.ts`) list their keys through `sheetImageKeys` in
     `src/store/stored-asset.ts`, which must build on `usedAssetIds` and add the `mask:` keys.
     Recent headers already accept any listed key, and their sweep deletes only `asset:` and
     `source:` keys, so the sweep must learn `mask:` in the same change.
   - **Stored images.** `StoredAsset` gains `edit`.
   - **Brush masks** are stored under a `mask:` key prefix, once per hash. They are cleaned up
     with images and included in `checkNoOverlap`. Masks used by the open editor session count
     as kept, so resuming a session never loses strokes.
   - **Versions.** `PROJECT_VERSION` becomes 4. `formatVersion` returns 4 only when an image has
     an `edit` or a design has a `halftone`. Versions 1 to 3 open as now, and a version 4 file in
     an old build shows the existing "newer version" message.
   - **The editor session** is saved under its own IndexedDB key, `photo-session`.
7. **No shop tuning, prints the same everywhere.**
   - **`HalftoneSettings`** holds the resolved `minDotMm` and the `shirt` colour, written on the
     design at Done. A project therefore prints the same on any device.
   - **The "smallest dot my printer holds" preference** only sets the default, and drives the
     preflight row.
   - **Options:** LPI, the smallest gap and the angle are defaults under More options.
   - **Preflight** warns and never blocks.
   - **Coverage:** halftone holds in PDF and PNG, RGB and CMYK, mirrored or not.
8. **Geometry tools stay simple.**
   - Crop, quarter turns and flips, and Upscale 2x are exact pixel maps.
   - Masks are stored in the root original's coordinates and mapped through them, so removing a
     crop never moves a later stroke.
   - Free-angle rotation stays on the sheet.
9. **The phone canvas limit is on the main path.**
   - **Decoding** an original uses tiles of at most 4096 px a side, so no single canvas holds a
     36 MP image. The blob is decoded **once** into an `ImageBitmap`, and each tile is cut from
     that bitmap. Spike 1 times this against decoding each tile from the blob.
   - **Done's PNG** is encoded in the worker with `encodePng` from `src/export/png-stream.ts`.
     No canvas `toBlob` is used.

## Export: halftone without resampling

Today every export resamples:
- **PNG** (`src/export/png.ts` around lines 92 to 128) draws each image with smoothing at its
  placed size and angle.
- **PDF** decodes at the DPI cap with `resizeQuality: 'high'` (`src/export/worker.ts` `pixels`,
  `src/export/pdf.ts` `embedSize`), and the RIP scales it again.

Any resample after halftoning brings back semi-transparent pixels and changes the dot size.
Halftoned designs therefore take their own path **inside the export worker**, on raw buffers:
- **PNG:** while compositing each strip, a halftoned design is drawn into the strip's grid at
  the export DPI, with smoothing, then screened in that grid. The strip carries a halo of 0.6 mm
  plus one cell, so dots and thin-part tests are right across strip edges. The design is then
  composited with a binary alpha.
- **PDF:** the design is drawn rotated and flipped into an axis-aligned bitmap at the export DPI
  (300, or 600 when the cap is "original"). It is screened, then embedded at angle 0 at exactly
  that bitmap's size, skipping its DPI cap. `hasTransparency` is forced true, so it gets a soft
  mask.
- **Grid anchor:** the dot lattice and the cell-drop hash are anchored to the design: its
  centre, at the design angle plus the screen angle. They are never anchored to strip or sheet
  pixels, so PNG and PDF give the same dots and strip seams never show.
- **Size limit:** before the export starts, a design whose screened bitmap would pass the
  measured limit is refused, naming the largest size that fits at that DPI. The limit comes
  from the peak memory Spike 5 measures, with a lower limit on phones, never above
  `MAX_IMPORT_AREA`.
- **Checks:** alpha is exactly 0 or 255, and the tests assert this **on exported pixels**.

## Spike (before Phase 1, throwaway branch, real single-file build)

1. **Pixel path.**
   - The original is decoded on the main thread in tiles, transferred once to an inline classic
     worker, and then only steps are sent to it.
   - Measure in Chromium, iPhone Safari and Playwright WebKit on Windows (which has no
     OffscreenCanvas).
   - Test 36 MP and 100 MP originals.
   - Force the main-thread fallback once and time it.
2. **Replay time.**
   - **Preview:** five steps on a 6000×6000 image, with a 1600 px preview. Target under 100 ms
     per slider change on a mid phone.
   - **Done:** under 5 s, PNG encode in the worker included.
3. **iPhone limits.** The largest Upscale 2x, and the largest screen halftone render, an iPhone
   draws without coming back blank. Refusal messages name the largest size that fits.
4. **Halftone on the Fabric sheet.** At 2048 px preview and a 30 cm design (about 6.8 px per
   mm), check that 28 LPI dots read as dots at fit zoom and at 400%. Measure the redraw after a
   resize (debounced, target under 300 ms).
5. **Rotated halftone export.**
   - Designs at 17° and 90°, in PNG 300 and PDF 600, RGB and CMYK, mirrored.
   - Alpha must be in {0, 255} on every exported pixel of the design.
   - Add a 40×50 cm design at 600 DPI and measure its peak memory in the worker.

Each result is written into this plan, as the vector plan did, before Phase 1 starts.

### Spike results (2026-12-14)

Run in the real single-file build, served with the security policy, on this PC: Chromium
(served project) and Playwright WebKit on Windows. A mid phone was approximated with Chromium's
4x CPU throttle, which slows the main thread only, so phone figures come from the main-thread
fallback. The test image was photo-like (noise added), 12.5 MB as PNG at 36 MP. The spike code
is not in the repo (`.gitignore` keeps `spike/` out).

| Check | Chromium | WebKit | 4x throttle (phone proxy) | Target |
| --- | --- | --- | --- | --- |
| Decode 36 MP, one bitmap cut into 4096 tiles | 349 ms | 726 ms | 880 ms | - |
| Decode 36 MP, each tile decoded from the blob | 1156 ms | 2251 ms | - | - |
| Transfer 36 MP to the worker and build the 1600 px preview | 148 ms | 109 ms | - | - |
| Decode 100 MP (one bitmap) | 924 ms | 2000 ms | - | - |
| Preview: five steps at 1600 px, round trip | 29 ms | 32 ms | 134 ms | 100 ms |
| Done 36 MP: replay 465 ms + PNG encode in the worker | 3.2 s | 1.0 s (\*) | about 2 s replay + encode | 5 s |
| Screen halftone, 2048 px, 30 cm, 28 LPI | 71 ms | 80 ms | 327 ms | 300 ms |
| Export 30×30 cm at 600 DPI, 17°, mirrored, drawn and screened | 3.3 s | 3.5 s | - | - |
| Export 40×50 cm at 600 DPI (111.6 MP, peak 920 MB in three buffers) | 6.6 s, no crash | 6.7 s, no crash | - | - |

(\*) The WebKit run used the smooth test image, which compresses far better; read the Chromium
figure.

**Findings.**
1. **Pixel path works everywhere, without OffscreenCanvas.** Decoding on the main thread into
   tiles and transferring the buffer once works in WebKit, which has no OffscreenCanvas. The
   worker does pure array maths, and `encodePng` (CompressionStream) runs there too.
2. **Decode once, then cut tiles.** It is 2.5 to 3 times faster than decoding each tile from
   the blob. If the whole bitmap fails (an iPhone memory limit), fall back to per-tile decoding.
3. **Binary alpha is not proven yet.** The screen leaves no soft pixel at 17° and 90°,
   mirrored, at 300 and 600 DPI, but that is true by construction: the check read the screen's
   own output. The real PNG strip compositing, the PDF embed and CMYK were not in the path.
   Task 2.4's tests on exported pixels are the proof.
   - **Colour was not tested either.** The spike drew in straight RGBA with one flat colour. On
     real art an edge pixel would take the RGB of its transparent neighbours and then get alpha
     255: the stray-dot ring of Review focus 3. Tasks 2.1 and 2.4 therefore interpolate
     premultiplied, and test art with black RGB under alpha 0.
4. **On-screen dots.** At 2048 px a 30 cm design has 6.8 px per mm, so a 28 LPI cell is 6.2 px.
   At fit zoom the screen reads as a tint, and at 400% the dots are visible but blocky.
5. **Phone speed is just over target** for the live preview (134 ms) and the halftone redraw
   (327 ms).
6. **Memory.** 111.6 MP with three full buffers (920 MB) ran in both engines on this PC.

**Changes to the plan.**
1. **Task 1.3:** decode once into an `ImageBitmap` and cut 4096 px tiles. Per-tile decoding is
   only the fallback when that bitmap fails.
2. **Task 1.3 and the preview:** the preview is 1200 px while a slider moves and 1600 px when it
   rests. Adjacent Adjust steps fold into one lookup-table pass.
3. **Task 1.5 (Done):** a progress line with stages ("Applying steps", "Saving the image"). Done
   on a phone may take 5 to 10 s, and the editor stays responsive throughout.
4. **Task 2.3 (halftone on screen):**
   - The render runs in the worker, never on the main thread.
   - It is debounced 150 ms after a resize or zoom.
   - Its px per mm follows the zoom, at least the preview's and at most a 4096 px side
     (16.7 MP). At 200% zoom and above, dots are drawn at screen resolution. `pxPerMm` is
     already part of the render key.
5. **Task 2.4 (export limit):**
   - **Computers:** a screened bitmap may reach `MAX_IMPORT_AREA` (100 MP).
   - **Phones (coarse pointer):** at most 16.7 MP.
   - **The refusal** names the largest size that fits at that DPI with the design's
     proportions. For example, a 40×50 cm design at 600 DPI is refused on a computer with
     "largest at 600 DPI: 37.9 × 47.3 cm".
   - **Memory:** screening runs in place on the drawn bitmap, so peak memory is two buffers,
     not three.
6. **Still to measure, by the owner on an iPhone** (Spike 3): the largest Upscale 2x, the
   largest screen render, and the largest screened export bitmap.
   - **The 16.7 MP phone limit is provisional.** It is the iOS canvas limit, applied here to
     typed arrays in a worker, where the real question is worker memory.
   - **It is too tight for the commonest large print:** a 30×40 cm design at 300 DPI is
     16.74 MP, so it would be refused as soon as it is rotated.
   - **Timing:** the iPhone test page (the spike code, kept outside the repo in
     `printsheet-spikes/photo-2026-12-14/`) goes to the owner before Phase 2 ships. The export
     limit is set from its result.

## Global constraints

- **Security policy unchanged.** No network, no `unsafe-eval`, no wasm, one HTML file. Workers
  stay inline blob workers (`worker-src blob:`).
- **No new dependency.** Every pixel op is written here and unit-tested.
- **Limits.**
  - Every image made stays within `MAX_IMPORT_SIDE` 16384 and `MAX_IMPORT_AREA` 100 MP.
  - Every main-thread draw reuses the blank-pixel check.
  - A refusal names the largest size that fits.
- **Copy.**
  - No em dashes and no explainer text.
  - Errors are short and say what to do.
  - The editor shows px and cm, and no DPI verdict (not chosen on 2026-12-13). The one
    exception is the preflight row "Halftone needs 300 DPI or more" for a 150 DPI PNG.
- **Code.**
  - Absolute `@/` imports.
  - oxfmt (`npm run format`), oxlint `--deny-warnings`, `tsc --noEmit`.
  - Functions of 100 lines or less.
  - Unit tests in `tests/unit/`, browser tests in `tests/e2e/`.
- **Screens.** Every tool is reachable at 390×844 and at 1440×900. Options never pass the
  half-screen sheet (`bottom-sheet.ts`, `max-height: 50dvh`).
- **The 8 principles (UX research § 13) are acceptance criteria for every tool:**
  1. Same X / Apply / Reset frame.
  2. It opens already doing the likely fix.
  3. Live preview on the checkerboard or the shirt colour.
  4. Everything can be taken back.
  5. Compare is one press away.
  6. The photo stays big.
  7. No hidden-only actions.
  8. Never lose work, never freeze.
- **Gestures per mode (UX research § 10).**
  - One finger pans, except in Brush, Eyedropper and Crop modes.
  - Two fingers always zoom.
  - Holding on the photo shows the original, except in those modes.
  - On PC, `\` compares and Space+drag pans.
  - There are no long-press menus in the editor.

## Review focus

1. **Copies at two sizes with halftone.** Each prints with dots of the same mm pitch. Owned by
   Task 2.4.
2. **A free-angle halftoned design in PDF or PNG, mirrored, CMYK.** Every exported pixel has
   alpha 0 or 255. Owned by Task 2.4.
3. **A logo with anti-aliased edges in Clean fades.** It shows no ring of stray dots around the
   solid outline. Owned by Task 2.1.
4. **A reload, crash or phone call mid-edit.** The editor offers to continue at the same step,
   with History intact. After Done, reloading and reopening still shows History. Owned by Tasks
   1.6 and 1.7.
5. **A 36 MP original on an iPhone, or a 16384 px image upscaled.** The first opens (tiled
   decode). The second is refused before work starts, with the largest size that fits. Never a
   blank image. Owned by Tasks 1.3 and 5.4.

## Coverage: every requirement, one task

| Requirement | Task |
| --- | --- |
| Editor screen opened from any design (action bar, inspector, phone bar) | 1.4 |
| Done is one sheet undo; copies question; geometry kept; import pipeline on the result | 1.5 |
| Original and recipe, History (edit and remove any step), Back to original | 1.2, 1.4, 1.5 |
| Zoom (Fit/100%/200%, pinch, wheel), pan, hold to compare, `\` | 1.4 |
| Autosaved session | 1.6 |
| Saved data version 4 (autosave and project file), originals and masks kept | 1.7 |
| Crop, rotate (quarter turns), flip; Adjust | 1.8 |
| Halftone engine, no edge halo, shirt colour | 2.1 |
| Four looks, More options | 2.2 |
| Halftone on screen; On shirt and White ink views | 2.3 |
| Halftone in every export with no resample | 2.4 |
| One look for selected or all designs | 2.5 |
| Test strip on the sheet and the smallest-dot preference (addition) | 2.6 |
| Background colour removal (eyedropper, tolerance, from edges or everywhere) | 3.1, 3.2 |
| Eyedropper with loupe | 3.2 |
| Erase / Restore brush; tap to erase one colour area (addition) | 3.3 |
| Edge cleanup; Knockout black or white | 3.4 |
| Transparency fixer, with "Use halftone instead" for large soft areas | 3.5 |
| Batch removal after upload; "Open it in the Photo Editor?" (replaces the toast) | 3.6 |
| Fix for print with "What we did" switches (addition) | 4.1 |
| Recolour (one colour, invert); Filters; Outline; Upscale 2x | 5.1 to 5.4 |
| Preflight before export (addition) | 6.1 |
| Print-size view with a one-time screen calibration (addition) | 6.2 |

## File structure

```
src/photo/
  types.ts          Rgba, EditStep union, StepResult, HalftoneSettings
  recipe.ts         replay(original, steps, opts) -> StepResult; mask coordinate mapping
  frame.ts          resultFrame(steps, original) -> centre and scale of a recipe's result
  ops/geometry.ts   crop, turn, flip, upscale2x
  ops/adjust.ts     brightness, contrast, saturation
  ops/background.ts border colour detection, colour removal (edges / everywhere), soft edge
  ops/brush.ts      erase/restore masks, tap-area flood mask
  ops/edges.ts      shrink, defringe
  ops/knockout.ts   black / white knockout
  ops/transparency.ts  find, make solid, remove
  ops/colour.ts     recolour, invert, filters
  ops/outline.ts    outline by mm
  halftone.ts       halftone(rgba, settings, pxPerMm) -> rgba; looks; checks
  decode.ts         tiled decode of an image into Rgba (main thread)
  worker.ts         holds the original; replay; PNG encode of the result
  client.ts         promise API over the worker, latest-wins previews, main-thread fallback
  session.ts        editor session in IndexedDB
  done.ts           result -> new asset, remapped designs, kept geometry
  ui/screen.ts      shell: top bar, stage, tool strip / rail, options sheet / panel
  ui/stage.ts       canvas view: zoom, pan, compare, checkerboard / shirt, loupe, print size
  ui/history.ts     History list
  ui/tools/*.ts     one file per tool, each exporting a Tool
src/store/used-assets.ts   usedAssetIds(sheet, assets)
src/export/halftone-pass.ts  screening inside the export worker (PNG strips, PDF bitmaps)
src/export/test-strip.ts
```

Modified: `src/model/types.ts`, `src/model/validate.ts`, `src/store/store.ts`,
`src/store/persist.ts`, `src/store/project-file.ts`, `src/editor/action-bar.ts`,
`src/editor/inspector.ts`, `src/editor/phone-bar.ts`, `src/editor/canvas.ts`,
`src/export/png.ts`, `src/export/pdf.ts`, `src/export/worker.ts`,
`src/editor/export-dialog.ts`, `src/model/checks.ts`, `src/main.ts`, `src/prefs.ts`,
`src/styles.css`.

---

## Phase 1: engine, shell, Crop and Adjust, end to end

### Task 1.1: model types and validation

**Files:**
- Modify `src/model/types.ts`, `src/model/validate.ts`.
- Create `src/photo/types.ts`.
- Test `tests/unit/photo-types.test.ts`.

**Interfaces (produces):**
```ts
// src/photo/types.ts
export interface Rgba { data: Uint8ClampedArray; width: number; height: number }
export type EditStep =
  | { id: string; tool: 'crop'; rect: { x: number; y: number; w: number; h: number } } // root px
  | { id: string; tool: 'turn'; quarter: 0 | 1 | 2 | 3; flipX: boolean; flipY: boolean }
  | { id: string; tool: 'adjust'; brightness: number; contrast: number; saturation: number } // -100..100
// Phase 3+ add: background, brush, edges, knockout, transparency; Phase 5: recolour, filter,
// outline, upscale
export interface StepResult {
  image: Rgba;
  centre: { x: number; y: number }; // the result's centre, in root-original px
  scale: number;                    // result px per root-original px
}
// src/model/types.ts
export interface ImageEdit { originalId: string; steps: EditStep[]; fromVector?: string }
// ImageAsset gains: edit?: ImageEdit
// Design gains (Phase 2): halftone?: HalftoneSettings
```

- [ ] **Step 1:** Write failing tests:
  - `validate keeps an edit and refuses a broken one`: a known recipe validates unchanged. An
    unknown `tool`, a crop outside the root image, brightness 101, or 501 steps are each
    refused with a message naming the step.
  - `originalId must exist, must not be itself, must not be an edited image`
  - `a missing original drops edit and keeps the image`, through `validateSheetLenient`
- [ ] **Step 2:** Run `npx vitest run tests/unit/photo-types.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Add the types and `validateEditStep(step, root): string | null`.
- [ ] **Step 4:** Run it again, then `npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit `Add the photo edit recipe to the model`.

### Task 1.2: replay engine, frame, geometry and adjust ops

**Files:**
- Create `src/photo/recipe.ts`, `src/photo/frame.ts`, `src/photo/ops/geometry.ts`,
  `src/photo/ops/adjust.ts`.
- Test `tests/unit/photo-recipe.test.ts`.

**Interfaces (produces):**
- `replay(original: Rgba, steps: readonly EditStep[], opts: { scale: number }): StepResult`
- `resultFrame(steps, rootSize: { w: number; h: number }): { centre; scale; size }`, which
  works out geometry without touching pixels.
- `mapToRoot(steps, upTo: number, point): Point`
- `mapFromRoot(steps, upTo: number, point): Point`

`opts.scale` below 1 replays on a downscaled root for the preview. Crop rects scale with it.

- [ ] **Step 1:** Write failing tests:
  - `crop then turn gives the expected pixels and centre`: a 4×3 image with a known pattern;
    crop {1,0,2,3} then quarter 1 gives 3×2 pixels rotated, with centre {2, 1.5}.
  - `resultFrame agrees with replay for 50 seeded geometry recipes`
  - `an empty recipe returns the root untouched`
  - `adjust at 0,0,0 is the identity`
  - `saturation -100 gives gray with alpha unchanged`
  - `adjust never changes alpha`, on a seeded 64×64 image
  - `mapFromRoot(mapToRoot(p)) == p` for crop, turn and flip, at 20 seeded points
  - `preview replay at 0.25 matches full replay downscaled within 2 levels per channel`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement it:
  - Ops use no canvas. `replay` copies the root once and owns that copy. Ops that keep the
    size (adjust, flip, half turn) change it in place. Ops that change the size (crop, quarter
    turn) allocate the smaller or turned buffer. At 36 MP each extra copy costs 144 MB, and the
    spike timings assume this.
  - Adjust works in straight RGB. Contrast pivots at 128. Saturation is a lerp to Rec. 709
    luma.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `Replay photo edit steps: crop, turn, adjust`.

### Task 1.3: tiled decode, worker and client

**Files:**
- Create `src/photo/decode.ts`, `src/photo/worker.ts`, `src/photo/client.ts`.
- Test `tests/unit/photo-client.test.ts` and the first case of `tests/e2e/photo-editor.spec.ts`.

**Interfaces (produces):**
- `decodeTiled(blob: Blob, width: number, height: number): Promise<Rgba>`, with tiles of at
  most 4096 px a side and the blank-tile check.
- `openSession(original: Rgba): Promise<EditorWorker>`, which transfers the buffer once.
- `EditorWorker.preview(steps, scale): Promise<StepResult>` (latest wins: older requests
  resolve with `null`).
- `EditorWorker.full(steps): Promise<StepResult & { png: Blob }>`, encoded with
  `encodePng` from `@/export/png-stream`.
- `EditorWorker.close()`.
- Fallback: when `Worker` is unavailable, or creating it throws, the same API runs on the main
  thread.

- [ ] **Step 1:** Write failing tests:
  - unit `latest preview wins and older ones resolve null`, against the main-thread fallback
  - unit `full() returns a PNG that decodes to the replayed pixels`
  - e2e `editor preview updates under the CSP`: on the served-with-CSP project, move
    Brightness, the stage pixels change, and there is no console error
  - e2e `a 6000 x 6000 original opens through tiles`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement it. The worker is an inline classic blob worker, bundled like
  `src/export/worker.ts`.
- [ ] **Step 4:** The unit tests pass. The e2e cases pass after Task 1.4.

### Task 1.4: shell, stage, History and the entry points

**Files:**
- Create `src/photo/ui/screen.ts`, `src/photo/ui/stage.ts`, `src/photo/ui/history.ts`.
- Modify `src/editor/action-bar.ts`, `src/editor/inspector.ts`, `src/editor/phone-bar.ts`,
  `src/styles.css`.
- Test `tests/e2e/photo-editor.spec.ts`.

**Interfaces (produces):**
- `openPhotoEditor(deps: { store: Store; designId: string }): Promise<void>`
- `Tool { id; label; group; open(ctx): ToolPanel }`
- `ToolPanel { controls: HTMLElement; preview(): EditStep | null; apply(): EditStep | null; reset(): void }`
- `ctx` gives the preview image, the shirt colour and `requestPreview()`.

**Layout and behaviour:**
- **Phone:** a top bar with X, Undo, Redo, History, Compare and Done, a sideways tool strip,
  and options in the existing bottom sheet.
- **PC:** a left rail, a right options panel with History below it, and the same top bar.
- **Zoom:** a chip with Fit / 100% / 200%. Pinch and wheel zoom around the cursor or the pinch
  point. Pan per the gesture table.
- **Compare:** the button, a hold on the photo, and `\` on PC.
- **Undo:** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y step the recipe, with a short notice ("Undid:
  Adjust").
- **History:**
  - Steps are listed newest first. Tapping a step previews the image at that step.
  - Each step has Edit (reopens its tool with its settings) and Remove.
  - "Back to original" sits at the bottom and is undoable.
- **Cancel:** with no changes the editor closes. With changes it asks "Discard 3 changes?",
  with Discard and Keep editing.

- [ ] **Step 1:** Write failing e2e cases, each at 390×844 and 1440×900:
  - `opens from the action bar and the phone bar`
  - `every tool control is reachable` (an inventory walk)
  - `hold to compare shows the original`
  - `History remove brings the image back to its earlier pixels`
  - `Cancel with changes asks, Discard closes without touching the sheet`
  - `no sideways overflow at 390 px`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement it. The stage draws the preview `Rgba` once into an offscreen
  canvas, then scales it to the view. Smoothing is off at 100% and above.
- [ ] **Step 4:** Run them. Expected: PASS, along with the Task 1.3 e2e cases.
- [ ] **Step 5:** Commit `Add the Photo Editor screen, stage and History`.

**Built (2026-12-14).** Entry points: Edit photo is first in the PC action bar, a button under the
preview in the inspector (so also in the phone's Size sheet), and first in the phone bar's More
menu (the phone bar already holds seven buttons at 390 px). It is hidden for vector designs in
Phase 1 and disabled on a locked design. On a phone the tool strip gives way to the open tool's
options, so a second tool opens after Apply or X; on a computer picking another tool applies the
open one. The stage paints the photo on a checkerboard, a white shirt or a black shirt.

### Task 1.5: Done: import pipeline, copies and geometry

**Files:**
- Create `src/photo/done.ts`.
- Modify `src/store/store.ts`.
- Test `tests/unit/photo-done.test.ts` and e2e cases.

**Interfaces:**
- **Consumes:** `clearFaintPixels`, `trimBounds` and `hasTransparentPixelsIn` from
  `@/image/trim`, the mask builder, and `resultFrame`.
- **Produces:**
  - `finishEdit(input: { state: AppState; designIds: readonly string[]; root: ImageAsset; oldAsset: ImageAsset; steps: EditStep[]; result: StepResult }): Promise<{ asset: ImageAsset | null; sheet: Sheet }>`
  - It runs the pipeline on the result's pixels in the worker.
  - The trim offset is folded into the centre.
  - It returns `asset: null` with the root's id when the recipe is empty (Back to original).
  - It throws `NothingLeft` when trimming finds no ink.

- [ ] **Step 1:** Write failing unit tests:
  - `crop keeps printed scale and position`: a 1000×500 px design at 100×50 mm, centre
    (200,100), angle 0. Crop {500,0,500,500} gives 50×50 mm, centre (225,100).
  - `crop on a rotated, flipped design moves the centre along the rotated axes`: angle 90°,
    flipX, with the expected centre given.
  - `re-edit removing an earlier crop restores the uncropped size and place` (no jump)
  - `upscale keeps the cm size`
  - `background removal on a JPEG sets hasTransparency and trims the new margin`
  - `back to original returns the root id and creates no asset`
  - `a fully erased result throws NothingLeft`
  - `only this one leaves the copies on the old image`, and
    `all copies move every design with that assetId`
- [ ] **Step 2:** Write failing e2e cases:
  - `Done then one sheet undo restores the old image`
  - `reopening after undo shows the older recipe`
  - `the PDF of an edited JPEG has a soft mask`
- [ ] **Step 3:** Implement it, with the copies question in the screen when more than one
  design uses the image.
- [ ] **Step 4:** Run the unit and e2e tests. Expected: PASS.
- [ ] **Step 5:** Commit `Put an edited image on the sheet in one undo`.

**Built (2026-12-14).** `src/photo/place.ts` holds the placement maths: an image's pixels map
to its root by a centre and a D4 matrix, and a design moves onto a new image of the same root by
composing that change with its own rotation, mirrors and per-axis scale (its mirror flags are
kept; a mirror in the edit toggles `flipX`; the rest becomes quarter turns of the angle).
`ImageEdit` gained `trim` (where the trimmed image sits in the recipe's result), so the frame of an
edited image is exact. The worker's `finish` runs the import pipeline on raw pixels and returns
the PNG, its hash, the mask and the trim. Upscale and background removal belong to Phases 3 and 4,
so their unit cases and the soft-mask PDF case move there: no Phase 1 step adds transparency.

### Task 1.6: autosaved session

**Files:**
- Create `src/photo/session.ts`.
- Modify `src/main.ts`.
- Test e2e.

**Interfaces (produces):**
- `saveSession(s: { designIds; originalId; steps; tool: string | null })`
- `loadSession()`
- `clearSession()`

The session is saved under key `photo-session` in the `persist.ts` store, debounced 500 ms. A
session whose original is gone is dropped silently.

- [ ] **Step 1:** Write a failing e2e case `reload mid-edit offers to continue at the same
  step`: make 2 steps, reload, and the toast "Continue editing \"logo\"?" with Continue restores
  2 History steps.
- [ ] **Step 2:** Implement it, then run it. Expected: PASS.
- [ ] **Step 3:** Commit `Autosave the Photo Editor session`.

**Built (2026-12-14).** The session is offered once after a reload with the toast's Continue
button and cleared at once; going on saves it again. Undo in the resumed editor goes back to the
image as it was before the session.

### Task 1.7: saved data version 4

**Files:**
- Create `src/store/used-assets.ts`.
- Modify:
  - `src/store/stored-asset.ts`: `toStored` and `fromStored` carry `edit`, and
    `sheetImageKeys` builds on `usedAssetIds`.
  - `src/store/persist.ts`: the save loop and a `mask:` prefix.
  - `src/store/recent.ts`: the sweep also deletes unused `mask:` keys.
  - `src/store/project-file.ts`: serialise, parse, `checkNoOverlap`.
  - `src/store/store.ts`: `referencedAssetIds` uses `usedAssetIds`.
- Test `tests/unit/project-file.test.ts`, `tests/unit/used-assets.test.ts`,
  `tests/unit/recent.test.ts`, `tests/e2e/persistence.spec.ts`, `tests/e2e/recent.spec.ts`.

**Interfaces (produces):** `usedAssetIds(sheet: Sheet, assets: ReadonlyMap<string, ImageAsset>): Set<string>`

- [ ] **Step 1:** Write failing tests:
  - `usedAssetIds includes originalId and fromVector`
  - `a sheet with an edit writes version 4 and reads back the original and steps`
  - `a sheet without edits still writes version 1, 2 or 3 as before`
  - `versions 1 to 3 fixtures still open`
  - `autosave writes an original no design uses directly`
  - `masks travel once per hash and are in checkNoOverlap`
  - `a crafted file with a self or missing originalId opens without the edit`
  - `the recent sweep keeps a root original no design uses`, and deletes a `mask:` key no
    entry lists
  - e2e `Done, reload, reopen shows History intact`
  - e2e `Done, then the sheet goes to Recent and opens again with History intact`
- [ ] **Step 2:** Implement it.
- [ ] **Step 3:** Run them. Expected: PASS.
- [ ] **Step 4:** Commit `Save photo edits and their originals`.

**Built (2026-12-14).** Masks moved to Task 3.3: no step makes one before the brush, so the
`mask:` prefix, its sweep and its `checkNoOverlap` entry ship with it. An edit dropped on load is
reported once: the autosave stores that image again without it.

### Task 1.8: the first two tools, Crop and Adjust

**Files:**
- Create `src/photo/ui/tools/crop.ts`, `src/photo/ui/tools/adjust.ts`.
- Test e2e.

**Tools:**
- **Crop:**
  - Opens with the frame on the whole image, free ratio.
  - "Trim to design" snaps the frame to the ink box.
  - Rotate 90 and Flip are included.
  - Handles are 44 px on phone.
- **Adjust:** three sliders. Double tapping a slider resets it, and every value can be typed.

- [ ] **Step 1:** Write failing e2e cases:
  - `crop, Apply, Done shrinks the design on the sheet with no jump`
  - `adjust slider double-tap resets to 0`
  - `Trim to design matches the ink box`
- [ ] **Step 2:** Implement the tools.
- [ ] **Step 3:** Run `npm run format && npm run lint && npm run typecheck && npm test && npm run e2e`.
  Expected: all green.
- [ ] **Step 4:** Commit, get the CTO review, then release Phase 1.

---

## Phase 2: halftone (task level)

### Task 2.1: halftone engine

**Files:**
- `src/photo/halftone.ts`
- Test `tests/unit/halftone.test.ts`.

**Interface:**
```ts
export interface HalftoneSettings {
  look: 'clean-fades' | 'soft-feel' | 'vintage' | 'fine-detail';
  mode: 'soft' | 'whole';  // soft: only soft parts become dots; whole: everything
  shirt: string;           // hex; whole mode fades coverage as ink nears the shirt colour
  fadeReach: number;       // Lab distance where whole-mode coverage reaches full, default 60
  lpi: number;             // 15..45
  angleDeg: number;        // 0..90
  shape: 'round' | 'ellipse' | 'line';
  minDotMm: number;        // resolved at Done from the preference (default 0.45)
  minGapMm: number;        // 0.4
  level: number;           // whole mode, 0.5..1
}
export function halftone(img: Rgba, s: HalftoneSettings, pxPerMm: number): Rgba
export function halftoneChecks(out: Rgba, s: HalftoneSettings, pxPerMm: number):
  { binaryAlpha: boolean; smallestDotMm: number }
```

**Algorithm** (from the proposal demo, with the evidence in the research note):
- Solid is alpha of 230 or more.
- **Edge ring rule:** a soft area narrower than one cell, or within 1 px of solid, is
  thresholded at 50% instead of screened. This removes the anti-alias halo.
- Thin parts (the solid area minus its opening at 0.6 mm radius) stay solid.
- **Soft mode:** coverage is alpha^gamma (gamma 1.0).
- **Whole mode:** coverage is tonal: alpha × level × ramp(Lab distance to `shirt`). The ramp
  runs from 0 at the shirt colour to 1 at `fadeReach` (default a Lab distance of 60). "Fade
  reach" sits under More options, so mid-tones of a photo keep their shading.
- Below the smallest-dot coverage, the dot stays at `minDotMm` and cells drop by a per-cell
  hash.
- Above the largest coverage (a gap under `minGapMm`) the area prints solid.
- Dots take the pixel's straight colour at alpha 255.

**Tests:**
- `output alpha is only 0 or 255`
- `a solid logo is untouched in soft mode`
- `no ink pixel lies more than 1 px outside an anti-aliased logo's 50% outline`
- `small text stays solid`
- `no dot is smaller than minDotMm` (connected components measured)
- `dots are in the source colour, not darkened`
- `vintage on a black shirt leaves black ink areas clear`
- `a ramp from the shirt colour to the ink colour gives steadily growing dots`
- `same input and settings give the same bytes`

### Task 2.2: halftone tool and the four looks

**Files:** `ui/tools/halftone.ts`.

**Controls:** shirt colour chips, four look thumbnails rendered from the image, and a dot size
slider. The rest goes under More options.

| Look | mode | lpi | angle | shape | level |
| --- | --- | --- | --- | --- | --- |
| Clean fades (default) | soft | 28 | 22.5 | round | n/a |
| Soft feel | whole | 28 | 22.5 | round | 0.8 |
| Vintage | whole | 20 | 45 | ellipse | 0.7 |
| Fine detail | soft | 36 | 22.5 | round | n/a |

- **Fine detail** carries the short note "Print the test strip first."
- **Done** writes `Design.halftone`, with `minDotMm` and `shirt` resolved, in the same commit
  as any pixel steps.
- **Test:** `look thumbnails render from the image and Clean fades is chosen on open`.

### Task 2.3: halftone on screen

**Files:** `src/editor/canvas.ts`, `src/photo/client.ts`.
- **Render:** the element of a halftoned design is its halftone render, in its own frame at
  preview resolution, with the true mm pitch. Renders are keyed as in Decision 3 and redrawn,
  debounced, after a resize.
- **Views:**
  - On shirt: the dots over the shirt colour.
  - White ink: a white silhouette of the fully opaque pixels, on dark gray.
- **Past the measured canvas limit:** the un-screened preview shows, with the badge "Halftone
  shows at export".
- **Tests:**
  - `resizing a halftoned design redraws its dots at the same mm pitch`
  - `copies of the same size share one render`
  - `White ink view shows only opaque pixels`

### Task 2.4: halftone in every export with no resample

**Files:**
- Create `src/export/halftone-pass.ts`.
- Modify `src/export/png.ts`, `src/export/pdf.ts`, `src/export/worker.ts`,
  `src/model/checks.ts` (the size refusal in `exportBlocker`).

**Behaviour:** see the export section. Vectors reach the worker already drawn by
`renderVectorsForExport`.

**Tests (exported pixels):**
- `halftoned design at 17 degrees in PNG 300 has alpha only 0 or 255`
- the same for PDF 600 CMYK compact, and mirrored
- `dots across a PNG strip boundary match a single-strip render`
- `the same design gives the same dots in PNG and PDF at the same DPI`
- `two copies at different sizes have the same dot pitch in mm`
- `a halftoned vector design prints dots`
- `a design too large to screen is refused with the largest size that fits`

### Task 2.5: one look for many designs

**Files:** `src/editor/action-bar.ts` (`manyButtons`: Halftone…), `src/editor/inspector.ts`.
- One action applies a look to the selected designs, or to all, in one undo.
- "Remove halftone" reverses it.
- **Test:** `apply Clean fades to 3 selected designs in one undo`.

### Task 2.6: test strip and the smallest-dot preference

**Files:**
- `src/export/test-strip.ts`
- `src/editor/export-dialog.ts` (the "Add a test strip" switch, off by default)
- `src/prefs.ts` (`smallestDotMm`, default 0.45)

**The strip:**
- Patches of 0.3, 0.4, 0.5 and 0.6 mm, labelled with their sizes and the export DPI.
- It goes through the same no-resample halftone pass.
- It is a 60×12 mm rectangle placed only in free space, found with Arrange's packer, and it
  **never moves a design**. When no free space fits it, it goes past the last design, and the
  dialog says the sheet grows by 15 mm.

**Calibration:** after printing, the user picks the smallest patch that held, under halftone
More options ("My printer holds dots down to 0.4 mm").

**Tests:**
- `strip never overlaps a design or the gap`
- `adding the strip leaves every design position unchanged`
- `strip dots are binary and at their labelled sizes at 300 and 600 DPI`

---

## Phase 3: clean-up tools and the upload flow (task level)

### Task 3.1: background removal op

**Files:** `ops/background.ts`.

**Interface:**
- `detectBorderColour(img): { colour; share } | null`
- Step `{ tool: 'background'; colour; tolerance: 0..100; mode: 'edges' | 'everywhere'; soft: boolean }`

**Method:** Lab distance. Edges mode flood-fills from the border.

**Tests:**
- `white border share above 0.9 is detected`
- `a gradient border returns null`
- `edges mode keeps an enclosed white eye; everywhere clears it`
- `soft edge leaves no fringe of the removed colour`

### Task 3.2: Background tool and the eyedropper

**Files:** `ui/tools/background.ts`, `ui/eyedropper.ts`.

**Defaults:** it opens with the corner colour picked, From edges, and tolerance 20.

**Colour choices:** Auto, eyedropper, White, Black, and a hex code under More.

**Eyedropper:** a loupe of 9×9 px at 8x, above the finger, and lifting the finger picks.

**Tests:**
- `eyedropper picks the pixel under the loupe centre`
- `no background shows "No background colour at the edges"`

### Task 3.3: Erase / Restore brush and tap to erase an area

**Files:** `ops/brush.ts`, `ui/tools/erase.ts`.

**Step:** `{ tool: 'brush'; maskId }`. Masks are at root size, where 0 means keep, 255 means
erase and 128 means restore.

**Painting:**
- Each stroke is one step while the tool is open.
- Tap area flood-selects contiguous pixels within tolerance into a mask.
- A second finger landing early cancels the stroke.

**Tests:**
- `restore brings back pixels a background step removed`
- `a stroke after a crop stays in place when the crop is removed`
- `tap area erases only the connected region`

**Revised (2026-12-14, decided while the owner is away): strokes, not mask images.** A stroke is
saved as its geometry in root pixels, not as a root-size mask image. This keeps the recipe plain
JSON: no `mask:` storage prefix, no sweep, no project-file entries and no `checkNoOverlap` change,
and it replays at any preview scale. A stroke stays in place when an earlier crop or turn is
removed, because its points are in root pixels and are mapped through the frame at replay.

**Steps (both PIXEL tools, so they keep size and place; project files with them are version 7,
and `CLEAN_UP_TOOLS` stays pinned to the four version 6 tools):**
- `{ tool: 'brush'; mode: 'erase' | 'restore'; radius: number; points: number[] }`
  - `radius` in root pixels, 0.7 to 2000. `points` is flat `x, y` pairs in whole root pixels, 1
    to 4000 points, each within the radius of the root.
  - Rasterising rule at every scale: a pixel is covered when its centre lies within the radius
    of a segment (radius never under half a pixel's diagonal, so a dot always covers a pixel).
  - Hard-edged: covered pixels are fully erased or fully restored, so the brush adds no soft
    pixels. A soft Background rim next to a stroke keeps its own soft pixels; that is expected.
  - **Restore** copies the pixels as they are with only Crop, Turn and Adjust applied up to this
    step: what earlier clean-up steps and strokes removed comes back, in its adjusted colour. It
    is computed from the root for the covered pixels only: replay keeps a map from the image's
    pixels to the root copy's (crop and turn are exact pixel moves) and the list of Adjust runs so
    far, so no second full-size copy is held.
- `{ tool: 'area'; x: number; y: number; colour: string; tolerance: number; reach: number }`
  - Tap to erase: pixels connected (4-connected) to the seed whose colour is within the Lab
    tolerance (0 to 100) of `colour` become transparent. `colour` is the tapped preview pixel's,
    stored so the preview and full size fill from the same reference. `reach` is the tapped
    preview pixel's footprint in root pixels (`ceil(1 / previewScale)`, 1 to 64). At replay the
    seed is the nearest pixel within `max(1, ceil(reach * scale))` of (x, y) that is within the
    tolerance; none, nothing. So full size searches the whole footprint the preview pixel covered.
  - A drag in Tap area mode does nothing.
  - A tap on a clear preview pixel commits nothing.
  - Residual: a 1 px gap in an outline can be closed on the downscaled preview and open at full
    size, so the full-size fill escapes through it (the same class as Background From edges). A
    region narrower than about 2 preview pixels has no pure preview pixel, so its stored colour
    is a blend: outside the guarantee, like the brush's precision.

**Preview and full size:** the preview is at most 1600 px, so at a stroke's start the radius is
raised to at least half a preview pixel's diagonal (`Math.SQRT1_2 / previewScale` root pixels). Erase precision is
therefore the preview's: about 3.7 root px on a 6000 px photo, 0.3 mm at 300 DPI. A full-size
render of the zoomed-in view is a later option.

**Tool (`ui/tools/erase.ts`, label Erase, key X, `pans: false`):**
- Mode: Erase, Restore, Tap area. Size slider in screen pixels (converted to root pixels when a
  stroke starts, so zooming in gives a finer stroke). Tolerance slider for Tap area.
- On a computer a circle of the brush size follows the pointer and shows while the slider moves.
- Event flow: the tool listens on `stage.element` and never stops propagation, so the stage sees
  every pointer. `setGestures` gains `doubleTap`, which the tool turns off (two quick taps in Tap
  area are two taps, not a zoom). With `pans: false` one finger neither pans nor compares; the
  mouse wheel and trackpad still pan and zoom on a computer, on purpose.
- While dragging, the stroke draws on the stage overlay; lifting commits it with `ctx.commit` as
  one undoable step. Any second finger cancels the stroke in progress (nothing is committed) and
  the stage pinches. Mode, size and tolerance live at module level, so they survive the reopen
  after each commit.
- Points are kept when at least a quarter of the radius from the last kept one, rounded to whole
  root pixels, and simplified (Ramer-Douglas-Peucker at 0.5 px) on commit. A stroke stops growing
  at 4000 points: the drawn line visibly stops there, and lifting commits what was drawn.
- The recipe cap (500 steps) is checked when a step is added: past it the editor says "An edit
  holds at most 500 steps. Remove some in History." (today it is only checked on load, which
  would drop the edit).

**Tests:**
- unit `an erase stroke clears a capsule and nothing outside it`, `never leaves a soft pixel`
- unit `restore brings back pixels a background step removed, in their adjusted colour`
- unit `restore after a turn and an adjust brings back the adjusted colour in place`
- unit `a stroke after a crop stays in place when the crop is removed`, the same for a turn
- unit `tap area erases only the connected region`, `a tap off the photo changes nothing`
- unit `the preview at scale 0.25 matches the downscaled full-size result within 1 preview px`,
  for the brush and the area fill, including a tap one preview pixel inside a region's edge
- unit validate: radius and point bounds, odd point count refused, area colour; project file:
  brush or area writes 7, clean-up only still writes 6, a newer version is refused
- unit tool keys are unique; History labels Erase, Restore, Erase area
- e2e: one drag adds one Erase step; Restore after Background brings back the centre; Tap area on
  the ring's white inside clears only that; two quick taps add two steps and keep the zoom; mode
  and size survive the reopen; phone: a second finger cancels the stroke.

### Task 3.4: Edges and Knockout

**Files:** `ops/edges.ts`, `ops/knockout.ts`, and their tools.

**Edges:** shrink 0, 1 or 2 px, and remove fringe on or off.

**Knockout:** Black or White, strength, and tolerance under More.

**Tests:**
- `shrink 1 px removes exactly the outer ring`
- `knockout black at 100 on pure black gives alpha 0 and leaves pure red at 255`

### Task 3.5: Transparency fixer

**Files:** `ops/transparency.ts`, `ui/tools/transparency.ts`.

**Behaviour:**
- It finds pixels with 0 < alpha < 255 and highlights them in magenta.
- Make solid uses a threshold (default 128). Remove clears every soft pixel.
- For a large soft area it shows "Use halftone instead", which opens Halftone.

**Tests:**
- `found count matches`
- `after Make solid no pixel has 0 < alpha < 255`

### Task 3.6: batch removal after upload and the editor warning

**Files:** `src/main.ts` (replaces the "no transparent background" toast), `src/photo/batch.ts`.

**When it runs:** after an upload, images with no transparency are tested with
`detectBorderColour`.

**The notice:** "3 images have a background. Remove it?", with Remove and Not now. It shows
"Removing 2 of 3" while it runs.

**What Remove does:**
- Each image gets one background step (from edges, soft edge), so it stays editable.
- All of them go in **one** undo.
- The originals are saved by `usedAssetIds`.

**Images it can't fix:** pictures and gradients are listed as "Not removed", each with "Open in
the Photo Editor".

**Tests:**
- `three white-border images become transparent in one undo`
- `their originals survive a reload`
- `a photo background is listed as not removed with an editor link`

---

## Phase 4: Fix for print (task level)

### Task 4.1: Fix for print

**Files:** `src/photo/fix-for-print.ts`, `ui/tools/fix-for-print.ts`. It is first in the strip
and rail.

**Interface:** `planFixes(img, design): Fix[]`, where `Fix = { id; label; steps: EditStep[] | 'halftone' }`.

**Rules, in order, each only when it applies:**
1. A background colour at the edges, when the image has no transparency of its own.
2. Remove fringe, after rule 1.
3. Scattered faint pixels (alpha 1 to 40, small areas): remove them.
4. A large soft area: halftone Clean fades.

**Result:** a "What we did" list with a switch per fix. "Nothing to fix" shows when the list is
empty.

**Revised (2026-12-14, decided while the owner is away):**
- **Release:** Phase 3b (Erase) and Phase 4 ship in one release, so project files stay at
  version 7 for both (one CI run, one deploy).
- **Tool:** id `fix`, label "Fix for print", key F, first in the rail. It opens by analysing the
  photo before it (`ctx.plain()` for the pixels, `ctx.softCount()` for the full-size soft share)
  and lists the fixes that apply, each with a switch, all on. The preview shows `before` plus the
  steps of the fixes that are on (and the dots when the halftone fix is on). Apply adds them in
  one undoable change, named "Fix for print". Each added step is an ordinary step afterwards: it
  can be opened from History and changed like one added by hand.
- **Panel interface:** `ToolPanel.preview()` and `apply()` may return a list of steps; the
  screen appends them all. A panel with `halftone()` and steps applies both in one change.
- **Rules** (`planFixes(img, facts): Fix[]` in `src/photo/fix-for-print.ts`, `facts` =
  `{ soft: SoftCount, pxPerMm, halftone }`; `Fix = { id; label; steps: EditStep[]; halftone? }`):
  1. **Background:** the image has no clear pixel and `detectBorderColour` finds one colour:
     a Background step with that colour and `BACKGROUND_DEFAULTS`. Label "Remove the <hex>
     background".
  2. **Fringe:** only with rule 1: Edges `{ shrink: 0, fringe: true }`. Label "Clean the edge".
  3. **Specks:** a new pixel step `{ tool: 'specks'; maxAlpha: 1..254; maxArea: 1..100000 }`
     (root pixels). It clears each 8-connected group of inked pixels whose pixels all have alpha
     at most `maxAlpha` and whose size is at most `maxArea` (scaled by scale² on the preview, at
     least 1). Faint pixels touching stronger ink are part of its group and stay, so
     anti-aliased edges are untouched. The fix uses `maxAlpha` 40 and 2 mm² of area, and is
     listed when the step changes the analysed image. Label "Remove N faint specks".
  4. **Halftone:** the full-size soft share is at least `HALFTONE_SHARE` and the design has no
     halftone: Clean fades on `DEFAULT_SHIRT` with the smallest-dot preference. Label "Print the
     soft parts as halftone dots".
- **Empty:** "Nothing to fix" shows, and Apply adds nothing.

**Revised after the CTO plan review (84, no blocker):**
- **Facts at full size (M1).** The preview averages alpha, so it invents soft pixels and hides
  clear ones. The engine's soft-count request becomes `analyse(steps, specks?)`, run on the full
  image and cached by its steps like `softCount`. It returns `{ clear, soft, inked, specks,
  changed }`: the clear pixel count, the soft and inked counts, the number of specks groups the
  given specks settings would clear, and whether the last step changed any pixel. The panel shows
  "Checking…" until two passes answer:
  1. `before`: rule 1 needs `clear === 0`.
  2. `before` plus the steps of rules 1 to 3: rule 2 is listed only if Edges changed pixels,
     rule 3 only if `specks > 0` (N is that count), and rule 4 reads the soft share of this pass,
     so a faint haze removed by rule 3 no longer turns on halftone.
- **Specks does nothing on the preview (M2).** A small strong dot averages to a low alpha on a
  downscaled preview and would show as removed while Done keeps it. So a specks step replayed at
  scale < 1 leaves the pixels alone; the label carries the full-size count, and Done removes
  exactly what full size decides. The preview may show a faint speck that goes at Done, never the
  reverse.
- **History:** `specks` has no panel, so like brush and area it can be deleted from History but
  not opened. Label "Remove faint specks".
- **Panel list form:** a list from `preview()` or `apply()` is only for new steps (the panel was
  not opened from History). `applyTool` gets one path for a panel that returns steps and a
  halftone: it appends the steps and sets the halftone in one `change`, so one undo removes both.
- **Halftone on by default** on purpose: a soft share this high prints badly without dots.
  Clean fades is `mode: 'soft'`, so `DEFAULT_SHIRT` only paints the preview background; no shirt
  picker here.
- **Labels:** "Remove the white background" and "Remove the black background" for those two
  colours, the hex for any other.
- **Specks area** is in root pixels, worked out from the design's current size; copies at another
  size share the step, which is fine.

**Revised after the second CTO plan review (87, no blocker):**
- **Wide soft areas only (M3).** A removed background leaves a soft edge, and anti-aliasing a
  soft ring, so the raw soft share of a thin logo is 20 to 80%. Rule 4 compares `wide / inked`
  with `HALFTONE_WIDE_SHARE` (0.1, in `src/photo/halftone.ts`): `SoftCount.wide` counts the soft
  pixels with no clear or solid pixel within 2 px (the soft mask eroded by 2, Chebyshev). A glow
  keeps most of its pixels; an edge band 4 px wide or less keeps none. The Transparency tool's
  "Use halftone instead" button uses the same measure; its readout keeps the raw share.
- **How it runs.** One worker request replays `before` at full size and tries the fixes on that
  image in order (Background, Edges and specks have no coordinates, so this is exact).
  `applyEdges` returns how many pixels it changed, so no copy of the image is needed.
- **The specks count** leaves out groups whose pixels are all at alpha 10 or less: Done clears
  those anyway, so N is the specks the fix really removes.
- **Found while building:** "Clean the edge" follows the background removal (`Fix.needs`), so
  switching the background fix off switches it off and disables it. Opening the Photo Editor
  dismisses the sheet's action toasts ("1 image has a background. Remove it?"): on a phone the
  toast covered the editor's controls for 15 seconds, and its action would change the sheet under
  an open edit. A glow flattened onto white gets only the background fix: removing the background
  leaves the glow opaque apart from a 2 px soft rim, so it has no wide soft area to screen.
- **"Checking…"** disables Apply until the answer comes. The answer is cached by the steps, so
  reopening is instant. A check that is running cannot be cancelled yet; previews wait behind it
  (known limitation).

**Tests:**
- `white-border JPEG gets background and fringe fixes`
- `a glow gets Clean fades`
- `a clean PNG gets "Nothing to fix"`
- `switching a fix off restores its pixels`
- `the fixes with halftone go in one undo`
- unit `specks clears a faint isolated group and keeps faint pixels touching the art`
- unit `a 2 px strong dot is kept at full size and on the preview`
- unit `specks leaves the preview alone`
- unit `pre-screened art (a grid of 3 px dots) gets no specks fix`
- unit `an image with a few clear pixels gets no background fix` (full-size facts)
- unit `no halftone fix when the specks fix brings the soft share under the threshold`
- unit `fringe is listed only when it changes pixels`
- unit `white-border JPEG of thin text gets no halftone fix`; `softCount` counts a glow as wide and
  an edge ring as not
- unit validate specks bounds; project file: specks writes 7; History cannot open specks; key F
  is unique

---

## Phase 5: colour and shape tools (task level)

### Task 5.1: Recolour

**Files:** `ops/colour.ts`, `ui/tools/recolour.ts`.
- **Whole design in one colour:** RGB takes the picked colour and alpha is kept.
- **Invert:** RGB inverts and alpha is kept.
- **Tests:**
  - `recolour keeps alpha exactly`
  - `invert twice is the identity`

### Task 5.2: Filters

**Files:** `ops/colour.ts`, `ui/tools/filters.ts`.
- **The five filters:**
  - grayscale
  - posterize (2 to 8 levels)
  - threshold
  - duotone (two colours from luma)
  - grunge (seeded value noise eating into alpha)
- **Strength** defaults to 80.
- **Thumbnails** are rendered from the image at 96 px.
- **Tests:**
  - `posterize 2 leaves only 0 or 255 per channel`
  - `grunge is the same for the same seed`
  - `filters never raise alpha`

### Task 5.3: Outline

**Files:** `ops/outline.ts`, `ui/tools/outline.ts`.
- **Width** is in mm, through the design's mm per px. Thin, medium and thick are 1, 2 and 4 mm.
  White is the default colour.
- **The image grows** by the width on every side, and Done keeps the art in place.
- **Tests:**
  - `a 2 mm outline on a 300 DPI design adds 24 px each side`
  - `outline pixels are opaque`

### Task 5.4: Upscale 2x

**Files:** `ops/geometry.ts` (`upscale2x`: bicubic in straight RGB, alpha separately),
`ui/tools/upscale.ts`.
- It shows the size now and after, in px and cm.
- It refuses before starting when the result would pass the limits or the measured iPhone
  limit, naming the largest size that fits.
- **Tests:**
  - `upscale doubles px and keeps cm`
  - `16384 px image is refused with the limit message`

**Revised (2026-12-15, decided while the owner is away, before the CTO plan review):**
- **Release and format.** Phase 5 ships alone, after 3b and 4. Project files become version 8
  when an edit holds a recolour, filter or outline step, or an upscale.
- **Recolour** is a pixel step `{ tool: 'recolour'; mode: 'colour' | 'invert'; colour }`. One
  colour: every inked pixel takes the colour, alpha kept exactly (a soft edge stays soft). Invert:
  RGB inverts, alpha kept. Colour row as in Background: White, Black, the eyedropper and a hex
  field. History name "Recolour" / "Invert".
- **Filters** is a pixel step `{ tool: 'filter'; filter; strength 0..100; level; colours?; seed? }`:
  - `grayscale` (luma, Rec. 709); `posterize` (`level` 2..8 per channel); `threshold` (`level`
    1..254: luma at or above it white, below black); `duotone` (two colours, dark to light by
    luma); `grunge` (seeded value noise, `seed` a whole number, `level` 1..100 how much it eats).
  - Strength blends RGB from the original to the filtered (default 80). Only grunge touches alpha
    and only ever lowers it; a speck of eaten alpha prints as a hole, which is the look.
  - Grunge noise is computed in root pixels (the noise cell is 8 root px), so the preview shows
    the pattern Done prints, only finer; a property test checks grunge never raises alpha.
  - The panel shows the five filters as 96 px thumbnails of the photo (like the Halftone looks),
    then the controls of the chosen one.
- **Outline** is a step `{ tool: 'outline'; width: root px 1..`MAX_OUTLINE_PX` (500); colour }`
  that grows the frame: `stepFrame` widens the region by `width` on every side (in root pixels,
  so it is the same under turns), and replay pads the image by `width × scale` and paints the
  outline under the art.
  - The shape is every pixel with alpha above `FAINT_ALPHA_MAX` (haze does not bloat it). An
    exact Euclidean distance transform (two 1-D passes) gives each pixel its distance to the
    shape; within `width` it is the outline colour at alpha 255, hard-edged (DTF prints a pixel
    or not). The art is drawn over it with "source over", so its soft edge becomes opaque on the
    outline colour.
  - Width in the panel is mm (Thin 1, Medium 2, Thick 4, or a typed value), turned into root px
    with the design's mm per root px. Colour row: White (default), Black, eyedropper, hex.
  - The region may now reach outside the root: `plainPixels` (Restore) returns clear for a pixel
    outside the root; a crop rect may start up to the recipe's total outline width outside the
    root (validation computes that total first); Tap area and brush points get the same margin.
  - Memory: the distance pass is one Float32 per pixel of the padded image; outline refuses past
    `MAX_IMPORT_AREA` like Upscale.
- **Upscale 2x is a setting of the edit, not a step** (`ImageEdit.upscale?: 2`, like halftone is
  beside the recipe). Done replays the recipe at the root's resolution, then upscales the result
  (bicubic in straight RGB, alpha separately, clamped), then clears the faint haze and trims.
  - Why not a step: steps after a 2x step would replay at twice the size (four times the memory
    and time on a phone), and Restore after it could only bring back nearest-neighbour root
    pixels. As a final setting every step stays at root resolution and Restore stays exact.
  - Placement: `resultFrame` reports `scale` 2; `placementOf` divides the trim by it; `Placed`
    gains `scale`, and `placeDesign` works in mm per root pixel, so the cm size and place stay.
  - The tool shows now and after: px, cm and DPI at the design's size. It refuses before Done
    when the result passes 16384 px a side or 100 MP ("Upscale 2x would make W × H px; the
    largest this can make is …"), and on a phone at the measured iPhone limit once the owner
    measures it (until then the same limits).
  - The preview does not show the upscale (it would only show at 100% zoom); History shows
    "Upscale 2x" with Remove, like the halftone row. Undo entries hold steps, halftone and
    upscale.
- **Tests** (added to the task lists above):
  - unit `recolour keeps alpha exactly`, `invert twice is the identity`
  - unit `posterize 2 leaves only 0 or 255 per channel`, `grunge is the same for the same seed`,
    `filters never raise alpha`, `strength 0 changes nothing`
  - unit `a 2 mm outline on a 300 DPI design adds 24 px each side`, `outline pixels are opaque`,
    `a soft edge becomes opaque on the outline`, `haze does not grow the outline`, `outline then
    turn then crop keeps the frame and the pixels in step`, `restore inside the outline margin is
    clear`
  - unit `upscale doubles px and keeps cm` (placement through Done), `16384 px image is refused
    with the limit message`, `upscale is the same at any step order` (setting, not step)
  - validate bounds for each new step and for `upscale`; project file version 8
  - e2e both sizes: Outline 2 mm white on a logo, Done keeps the art in place and grows the
    design by 2 mm each side; Upscale 2x doubles px and keeps cm; a filter thumbnail applies.

**Revised after the CTO plan review (83, no blocker):**
- **Upscale reaches every place halftone does (M1).** The edit's state is `{ steps, halftone,
  upscale }` everywhere the screen keeps one:
  - `Entry` (undo and redo), `isStart`, `changeCount` and the discard prompt, the resume session
    (`saveSession` and the `resume` constructor path), `ToolPanel.upscale?()` beside
    `halftone?()`, `pending()`, `applyTool` and `appliedLabel`, the History row with Remove.
  - Done: a change of upscale is a pixel change. `done()` no longer returns early when only the
    upscale changed; `finishPixels` runs when the steps or the upscale changed; an empty recipe
    with an upscale is not "back to original"; `editedAsset` puts `upscale` in the `edit`, so
    the image id hashes it.
  - `mmPerRootPx` is worked out from the root, not the edited asset:
    `design.widthMm / (asset.widthPx / scale)` where `scale` is the asset's upscale (1 or 2).
    Fix for print's `pxPerMm`, the preview dot pitch, Outline's mm and the Upscale readout all
    read it.
  - `resultFrame(steps, root, upscale)` returns `scale` and a `size` multiplied by it.
    `parseTrim` checks the trim against that size; `parseImageEdit` reads `upscale` (only 2)
    and refuses an edit whose frame × 2 passes 16384 px a side or 100 MP.
  - Tests: `Upscale only, Done makes a 2x image`; `an upscale-only change asks before
    discarding`; `reopen an upscaled design: a 2 mm outline is still 24 px at 300 DPI and Fix
    for print reads the same px per mm`; `save and load an upscaled edit keeps it`; `resume
    restores upscale`.
- **Colour maps replay with Adjust for Restore (M2).** Recolour, invert, grayscale, posterize,
  threshold and duotone are per-pixel colour maps like Adjust. `Track.adjusts` becomes one ordered
  list of colour-map runs, replayed by `plainPixels`, so Restore brings a pixel back as the colour
  maps before it left it. Grunge (alpha holes) and Outline are not colour maps: Restore undoes
  them, which is what restoring means. Test: `restore after recolour gives the recoloured pixel`,
  and one for a filter.
- **Upscale interpolates premultiplied colour (M3).** Bicubic on alpha-weighted RGB, then divided
  back by alpha, clamped; RGB 0 where alpha is 0. Otherwise the cleared pixels' black pulls every
  new edge pixel grey. Done trims before upscaling (keeping a 2 px border for the kernel), then
  upscales, clears the faint haze and trims again, so clear margins cost nothing. The first trim
  reads the image after `clearFaintPixels`; `edit.trim` is in the full upscaled frame (first
  offset × 2 plus the second), and the placement test uses off-centre art with uneven margins. Test: `upscale
  of a red square on clear black keeps edge RGB red`.
- **Grunge makes hard holes, its cell in mm (M4).** Noise above the threshold sets alpha to 0,
  else alpha is kept: no soft pixels, so Fix for print and Transparency stay quiet. The cell size
  is chosen in mm (1 mm default) and stored in root px at apply time; the noise is computed in
  root-pixel coordinates, so the preview and Done show one pattern and the printed grain is the
  same at any resolution. Tests: `grunge leaves only 0 or the original alpha`; `grunge cell is
  1 mm at two resolutions`.
- **Outline ignores stray islands (M5).** The outline shape is the pixels with alpha above 10,
  less 8-connected islands smaller than `minArea` root px² (0.05 mm² at apply time, stored in
  the step; a 0.5 mm round dot is 0.196 mm² and keeps its outline). On the preview the area is scaled by scale², so a stray opaque pixel is dropped on both
  sides and a real 0.5 mm dot keeps its outline on both. Test: `an isolated 1 px opaque pixel
  gets no outline at full size or at scale 0.2`; `a 0.5 mm round dot keeps its outline at full
  size and at scale 0.2`.
- **Limits (Minors 1 to 3).** `MAX_OUTLINE_PX` is 4000; the area limit bounds memory. Outline and
  Upscale check the grown frame (× 2 for upscale) against 16384 px and 100 MP in three places:
  `screen.valid()` before apply, the Upscale readout, and `parseImageEdit` on load; each refusal
  names the largest that fits. The crop, brush and tap margin (the recipe's total outline width)
  is a superset on purpose. A worker that dies at Done shows the error toast and keeps the saved
  resume session; one test proves the edit survives.
- **The iPhone measurement** is a Phase 6 task, owner Dhia: the fixtures script writes three test
  images (25, 50 and 100 MP); he opens each on his iPhone, applies Upscale 2x and Done, and
  reports which come back. The limit is set from that before Phase 6 ships.
- **Preview padding (Minor 4):** the pad is the integer `round(width × scale)` on every side and
  `toRoot` is built from that same integer.
- **As built (code review, 2026-12-15).** Three points differ from the text above, on purpose.
  - The crop, brush and tap margin in `validate.ts` is a fixed `REACH = MAX_IMPORT_SIDE`, not
    the recipe's outline width. With the outline width as the margin, removing an outline could
    make a saved recipe fail to load.
  - The island search is bounded: each search stops at `minArea` pixels or at a pixel already
    kept, so its memory is the area and not a queue the size of the image.
  - Upscale checks the whole image doubled. When only a margin a step cleared is in the way, the
    refusal adds "Crop the clear margin first."
- **Order of grunge and outline:** grunge then outline fills holes within the width with the
  outline colour; outline then grunge eats the outline too. Both are kept as they are.
- **Noted:** holes narrower than twice the width (letter counters) fill with the outline colour,
  the usual sticker look. Outline width and grunge cell are stored in root px, so resizing the
  design later changes them in print, as with specks. The grunge thumbnail shows a 96 px crop of
  the photo's middle at print scale, so its grain is visible.

---

## Phase 6: preflight and print size (detailed 2026-12-15)

**Goal:** before export, the dialog lists what will print badly and offers the one-click fix;
in the Photo Editor, a "Print size" zoom shows the design at its real size on a calibrated
screen.

**Global constraints:** no new dependency; bundle under +150 KB for the whole editor (measure);
the preflight never blocks export (blocking stays `exportBlocker` and `halftoneBlocker`); every
row is one short line plus its buttons, no explainer text; complexity 8 or less per new function;
files of saved projects do not change (no new stored field, so no version bump).

### Task 6.1: preflight rows in the export dialog

**Files:** new `src/editor/preflight.ts` (rows and their facts), `src/editor/export-dialog.ts`
(a `.preflight` list between the summary and the options), `tests/unit/preflight.test.ts`,
e2e in `tests/e2e/export.spec.ts` (or the photo spec, where the glow fixture lives).

**Interfaces:**
- `export type PreflightKind = 'soft' | 'no-transparency' | 'small-dots' | 'halftone-dpi' | 'sharpness' | 'too-close'`
- `export interface PreflightRow { kind: PreflightKind; text: string; ids: string[] }`
- `export function preflightRows(input: PreflightInput): PreflightRow[]` (pure). Input: the
  sheet, assets, masks, the export options, `smallestDotMm` from prefs, and
  `softAssets: ReadonlySet<string>` (asset ids found soft).
- `export function findSoftAssets(assets: ImageAsset[], check: SoftCheck, signal: AbortSignal): Promise<Set<string>>`,
  cached by asset id in a module `Map` (an asset's pixels never change). `SoftCheck` is
  `{ screen(asset): Promise<boolean>; confirm(asset): Promise<boolean> }`, injected so unit tests
  run without a browser; the real one reads the screen preview, then the full image.

**Rows, in this order, each only when found (designs counted, copies of one image counted once
per design):**
1. `soft`: raster designs with no halftone whose image has wide soft areas: "N designs have
   soft parts that print as haze." Buttons: **Halftone…** (closes the export dialog and opens
   the sheet's Halftone dialog on those designs: one look, one undo) and, for one design,
   **Edit photo** (closes the dialog and opens the Photo Editor on it). The plan's "Make solid"
   is not a sheet action (it is a pixel step); Edit photo reaches it.
   - *Fact, in two passes (CTO M1).* The rule is Fix for print's: faint haze cleared, then
     `softCount`, `wide / inked ≥ HALFTONE_WIDE_SHARE`.
     1. **Screen:** the asset's 2048 px screen preview. When the preview is the full image
        (scale 1) its answer is final.
     2. **Confirm:** an asset the screen flags at a smaller scale is checked at full size
        (`decodeTiled` → `openSession` → `softCount([])` → `close`, the batch background path),
        one asset at a time, in the worker.
     - Why both: resampling turns fine hard texture (pre-screened dots, grunge) into wide partial
       alpha. A false row would offer Halftone on art that is already screened, which makes
       moiré.
     - Vectors are skipped (no raster of their soft parts).
   - *Cost and stop (CTO Minor 1).* One asset per task, with a `setTimeout(0)` between them. The
     list refreshes as results arrive. The run takes the `AbortSignal` that `wireCancel` already
     aborts when the dialog closes. It checks the signal between assets and before each
     refresh, and closes any open session.
2. `no-transparency`: "N designs have no transparent background." Button: **Edit photo** for one
   design (Background tool is there). Same fact as the sheet's `no-transparency` issue.

   **Edit photo** (rows 1 and 2) goes to the first design in the row that the sheet's own Edit
   photo would open: not locked, and `canEditPhoto` (not a vector). When there is none, the
   button is not shown (CTO Minor 2).

   **Halftone…** closes the export dialog and opens the Halftone dialog. When that closes
   (Apply or Cancel), the export dialog opens again with the same options (CTO Minor 3).
3. `small-dots`: designs whose `halftone.minDotMm` is below `prefs.smallestDotMm`: "N halftone
   designs have dots smaller than your printer's smallest dot." Button: **Use X mm** (sets
   `minDotMm` to the preference on those designs, one undo, list refreshes in place).
4. `halftone-dpi`: PNG at 150 DPI with any halftone design: "Halftone needs 300 DPI or more."
   Button: **Use 300 DPI** (sets the PNG DPI option, as the DPI row does, and runs the same
   refresh). At 300 DPI a large halftone design may pass the screen-area limit, and the blocker
   then shows. That is correct (CTO Minor 5), and one unit test pins it.
5. `sharpness` and `too-close`: the existing sheet issues (`low-dpi`, `too-close`) as one row
   each with their count; no button (the sheet shows which). `outside`, `off-sheet` and
   `past-length` are not rows: they block or are already notes.

The summary's "N with warnings." stays as it is.

**Tests (unit, pure `preflightRows`):**
- `a soft raster design without halftone is a soft row; with halftone it is not`
- `a vector design is never a soft row`
- `two copies of one soft image count as two designs`
- `a halftone with minDotMm below the preference is a small-dots row; at it, no row`
- `PNG 150 DPI with a halftone design is a halftone-dpi row; 300 DPI or PDF, none`
- `no rows on a clean sheet`
- `findSoftAssets checks each asset once` (cache, counted through the injected check)
- `a flag from the screen is not soft when the full-size check says no` (confirm decides)
- `closing the dialog stops the check` (abort after the first asset; the check is not called
  again)
- `a 3 px dot grid shrunk 3x is flagged by softCount but not at full size`. This one is real
  pixels: `softCount` runs on the grid and on a 3x box-shrink of it, through the same function
  the screen uses.
- `Edit photo picks the first unlocked raster design, and none when all are locked`
- `blockerFor after Use 300 DPI blocks a halftone design past the screen area`

**Tests (e2e, both sizes):**
- `a design with a glow shows the soft row, and Halftone… applies a look in one undo`: add
  `glow.png`, open Export, see the row, Halftone…, pick Clean fades, Apply; the design has a
  halftone; one Undo takes it off; Export again shows no soft row.
- `Use 300 DPI fixes the halftone DPI row`.
- The glow test goes on through Halftone…: after Apply the export dialog is open again and
  shows no soft row.

### Task 6.2: print-size view and calibration

**Files:** `src/photo/ui/stage.ts` (`setScale(pxPerImagePx)`), `src/photo/ui/screen.ts` and
`layout.ts` (the zoom value becomes a menu button: Fit, 100%, Print size, Calibrate…),
`src/prefs.ts` (`screenPxPerMm: number | null`, validated 1 to 20), new
`src/photo/ui/calibrate.ts` (the calibration dialog), tests.

**Behaviour:**
- **Print size** sets the stage scale to `screenPxPerMm × mmPerRootPx` screen px per root px, so
  the design shows at its printed size; the zoom label reads "Print size". Pinch, wheel or
  +/- leave it (label returns to %). Key Ctrl+2.
- **First use** with no saved `screenPxPerMm` opens the calibration first.
- **Calibration (CTO M2: upright):** a bank card outline drawn upright, 53.98 mm wide and
  85.6 mm tall, with rounded corners.
  - At an iPhone's real scale (about 6.1 CSS px per mm), a card drawn lying down would be about
    522 px wide, past a 390 px screen. Upright it is about 330 px.
  - The width is set by a slider and −/+ buttons in 0.5 px steps, starting at the CSS default
    (96 / 25.4 px per mm).
  - Prompt: "Hold a bank card to the screen and match the outline."
  - Save stores `width / 53.98` in prefs. Cancel keeps the old value.
  - **Calibrate…** in the zoom menu redoes it.
- **The scale is not clamped (CTO Nit 6).** `setScale` skips `zoomAround`'s lower clamp, so a
  tiny print of a huge image still shows at its real size.
- CSS px are used throughout; a browser zoom other than 100% changes CSS px and needs a new
  calibration (the dialog says nothing about it; it is rare).

**Tests:**
- unit: `prefs keep a screenPxPerMm in 1 to 20 and drop anything else`
- e2e: `at a saved 4 px per mm a 50 mm design shows 200 CSS px wide` (set the pref through
  localStorage before load; the design's printed width set to 50 mm; measure the stage image's
  CSS box within 1 px).
- e2e: `Print size with no calibration asks first; Save keeps it; Calibrate… shows the saved
  width`.
- e2e at 390 px: `the card matched at 6.1 px per mm fits the width` (the slider set to 6.1 ×
  53.98 px; the card's box is inside the dialog with no sideways overflow).

### Task 6.3: the iPhone measurement fixtures

**Files:** `tests/fixtures/make-iphone-fixtures.ts`, `package.json` script `fixtures:iphone`
(not part of `npm run fixtures` or CI: the 100 MP file takes long to write). It writes
`tests/fixtures/out/iphone/{25,50,100}mp.png` (git-ignored), each a soft-edged blob on clear.

**Owner task (Dhia):** on his iPhone, open each in PrintSheet, Photo Editor, Upscale 2x where
allowed, Done, and report which come back. Until then the limits stay as they are (16384 px a
side, 100 MP; phones already get the lower halftone screen area). Phase 6 ships without waiting
(owner away rule). **Trigger for the follow-up:** the day Dhia reports the result, the phone
limit is set from it in its own small PR.

### As built (2026-12-15)
- **The calibration has its own storage key** (`printsheet:screen:v1`, through
  `loadScreenPxPerMm` and `saveScreenPxPerMm` in `prefs.ts`), not a `Prefs` field. The app
  writes its settings whole from the copy it loaded at start, so a field saved from the Photo
  Editor would be overwritten.
- **Every preflight button closes the export dialog first.** The ones that change the sheet or
  the options (Use X mm, Use 300 DPI, and Halftone… once its dialog closes) open it again with
  the same options and file name. The dialog never shows a sheet older than the store.
- **The soft check is never cut off mid-way.** The abort is checked between assets, and the
  asset in progress runs to its end, so every remembered answer is real.
- **A check in progress is shared (CTO code review M1).** A dialog reopened while an earlier
  run is still on an image waits for that check, so a phone never decodes the same image twice
  at once. A unit test pins one confirm call and at most one at a time.
- **A saved calibration is never lowered when Calibrate… opens.** The slider's max is at least
  the saved width, and the card area scrolls.
- **The dot-grid test shrinks 4x, not 3x.** A 3x box shrink of 5 px pitch dots keeps a solid
  pixel every 5 preview pixels, so nothing is wide. 4x, like a preview's uneven scale, mixes
  dots and gaps in every pixel.
- **The e2e fixtures over 2048 px are** `glow-3000.png` and `dots-8192.png` (8192 × 1024, a
  quarter-scale preview). Two mutations were checked: confirm returning false, and the screen
  trusted without confirm. Each fails the test.
- **The zoom value is now a menu button** (Fit, 100%, Print size, Calibrate…). It no longer
  toggles between Fit and 100%; Ctrl+0, Ctrl+1 and Ctrl+2 do those directly. While a menu is
  open, the editor ignores keys, so Escape closes the menu and not the editor.
- **The slider's ends are whole half pixels,** because a range input steps from its minimum.

### Review focus (Phase 6)
1. An export dialog opened on a sheet of 50 distinct large images: the soft check must not
   freeze the dialog (one asset per task) and must stop when the dialog closes.
2. Halftone… on designs that include a locked copy. Lock covers position and size only, so
   `setHalftone` changes every chosen design, locked ones included, and the row clears. Keep it
   that way (CTO Minor 4).
3. Print size on a design rotated or cropped in the editor: the scale uses `mmPerRootPx`, which
   already holds through crops and upscale.
4. A saved `screenPxPerMm` from a phone and a computer are separate (prefs are per browser).
5. Phones: the zoom menu must fit at 390 px. The upright card (53.98 mm, about 330 CSS px at a
   phone's real 6.1 px per mm) must fit the width.

---

## Releases

- **Each phase is released alone:**
  - `npm run format && npm run lint && npm run typecheck && npm test && npm run e2e`
  - CTO code review at GO (score of 90 or more, no blocker)
  - copy to `release`, push `release:main`, check the live site once
- **Bundle:** measured after each phase. Target: under +150 KB in total (no new dependency).
- **Live check per phase:** the phase's e2e file against https://printsheet.dhia.app with
  `--workers=1`.
- **The owner's check per phase:** on his iPhone, open, edit, Done and export one real design.
  His files stay local and are never committed.
- **Watch:** edited images kept by undo history add full-size PNGs to IndexedDB. Measure this
  after Phase 3.

**Measured 2026-12-15, after Phase 6:**

- **Bundle:** `dist/index.html` before Phase 1 (`1c3e10c`) 3,714,845 bytes (1,275,739 gzip);
  now 3,898,329 bytes (1,331,198 gzip). That is +183 KB raw, **over the +150 KB target** by
  about 33 KB, and +55 KB gzip. No new dependency. Kept as is by Claude while the owner was
  away, for him to confirm: the page is served compressed. Only the start and the end were
  measured, not each phase.
- **IndexedDB:** a 3000 px PNG (1.33 MB stored) grew by about 490 KB per Done with an outline,
  to 3.30 MB after four, because undo keeps every version. A reload and one change pruned it to
  1.82 MB (the original and the latest). Growth is bounded by the session's undo history (200
  steps, `History`'s default). The probe image is flat and compresses well, so a real photo
  grows far faster per Done: a 25 MP photo edited many times in one session can hold hundreds
  of MB until the next reload. Not changed now: capping edited versions in undo is a product
  choice for the owner.

## Revisions after the CTO plan review (v1 scored 84)

| # | Finding | Change |
| --- | --- | --- |
| M1 | Originals not written by autosave or the project file; `edit` dropped by `toStored` | Decision 6: `usedAssetIds`, `StoredAsset.edit`, `mask:` prefix, crafted-file validation; Task 1.7 tests |
| M2 | Done skipped the import pipeline; re-edit geometry jumped; offset broke under turns | Decisions 1 and 4: pipeline on the result, `centre` in root px, `resultFrame` from the old recipe, root-only `originalId`, `NothingLeft`; Task 1.5 tests |
| M3 | Vector original had no fixed pixel frame | Decision 5: raster once at the largest size × 300 DPI, `fromVector` |
| M4 | Halftone export on the main thread could need GBs | Export section: screening in the export worker, PNG per strip with a halo, size refusal; Spike 5 adds 40×50 cm at 600 DPI |
| M5 | Anti-aliased edge ring of stray dots | Task 2.1 edge ring rule and its outline test |
| M6 | No shirt colour in the settings | Task 2.1 `shirt` and shirtFactor in whole mode; test on a black shirt |
| M7 | iPhone canvas limit on decode and encode | Decision 9: tiled decode, worker `encodePng`; Spike 1 adds 36 and 100 MP |
| m | Module worker; screen key; `minDotMm` source; test strip path and steps; 150 DPI row; phase order; test gaps | Classic worker holding the original; key without angle and flips, shared and bounded; resolved on the design; strip through the halftone pass, 0.1 mm steps, placed by Arrange; preflight row; halftone moved to Phase 2; tests added in Tasks 1.3, 1.5, 1.7 and 2.4 |
| r2 | Whole-mode tone; grid anchor; PDF memory limit; tiled decode; session masks; strip never moves designs; `fromVector` check | Tonal ramp with "Fade reach"; lattice anchored to the design; limit from Spike 5, lower on phones; decode once, cut tiles; session masks kept; free-space-only strip; validation; tests added in Tasks 2.1, 2.4, 2.6 |
