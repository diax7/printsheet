# DTF Sheet Designer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser tool, shipped as one double-clickable HTML file, for laying out transparent
designs on a 58 cm wide DTF sheet with exact cm sizes, and exporting a print-ready PDF (RGB or
CMYK) or transparent 300 DPI PNG.

**Architecture:** A pure model in millimetres (designs, assets, settings) is the source of truth;
Fabric.js is only the view, with 1 canvas unit = 1 mm and zoom via the viewport transform.
Exports read the model, never the screen: PDF places each original image once with a transform;
PNG renders in horizontal strips through a streaming PNG encoder.

**Tech Stack:** TypeScript, Vite + vite-plugin-singlefile, Fabric.js 7, pdf-lib, jsColorEngine
(CMYK via ICC), idb-keyval (autosave), Vitest, fast-png (tests only), oxlint.

**Spec:** `docs/superpowers/specs/2026-11-16-dtf-sheet-designer-design.md`

## Global Constraints

- Geometry stored in mm. 1 in = 25.4 mm; 1 pt = 25.4/72 mm.
- Defaults: sheet width 58 cm (setting), cutting gap 5 mm (setting).
- DPI levels: >= 300 good, 150 to 299 ok, < 150 low.
- Sheet length = lowest footprint edge, rounded up to the next 10 mm. Max 5000 mm per sheet.
- New image lands at its 300 DPI size, scaled down to fit the sheet width if wider.
- Exports: PDF (RGB or CMYK, mirror option off by default); PNG (RGB, 300 DPI, pHYs written,
  mirror option). No blank space added. No pricing anywhere.
- Images never leave the machine: no network calls at runtime; all assets bundled.
- UI language English. Deliverable: `dist/index.html`, opens from `file://` in Chrome/Edge.
- Dependencies: latest stable versions published at least 1 day ago (`npm view <pkg> time`).
- Formatter width 100, no relative `..` imports (use the `@/` alias for `src/`).

## Review Focus

1. A fully transparent PNG: import must refuse it with a clear error, not add a 0 × 0 design.
2. A design rotated (e.g. 45°) near an edge: edge, gap and length checks use the rotated
   footprint, not the unrotated box.
3. A very large source image (e.g. 8000 × 8000 px): import stays responsive and the PDF embeds
   it at full resolution once, however many copies are placed.
4. Export with an empty sheet, or a sheet longer than 5000 mm: export is blocked with a message.
5. Autosave failing (storage quota exceeded): the user sees an error; work is not silently lost.

---

### Task 1: Project scaffold and the model (units, geometry, checks)

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `.oxlintrc.json`
- Create: `src/model/types.ts`, `src/model/units.ts`, `src/model/geometry.ts`, `src/model/checks.ts`
- Test: `tests/model.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `ImageAsset { id: string; name: string; pngBlob: Blob; widthPx: number;
    heightPx: number; hasTransparency: boolean }`; `Design { id: string; assetId: string;
    xMm: number; yMm: number; widthMm: number; heightMm: number; angleDeg: number }` (x, y =
    centre of the design; array order = stacking order); `Settings { sheetWidthMm: number;
    gapMm: number }`; `Sheet { designs: Design[]; settings: Settings }`;
    `DEFAULT_SETTINGS = { sheetWidthMm: 580, gapMm: 5 }`; `MAX_SHEET_LENGTH_MM = 5000`.
  - `units.ts`: `mmToPt(mm)`, `mmToPx(mm, dpi)`, `pxToMm(px, dpi)`, `formatCm(mm): string`
    (one decimal, e.g. `"30.0"`), `formatM(mm): string` (two decimals, e.g. `"1.37 m"`).
  - `geometry.ts`: `corners(d: Design): Point[]` (rotated rectangle, clockwise);
    `footprint(d): { minX; minY; maxX; maxY }`; `sheetLengthMm(designs): number`;
    `effectiveDpi(d, asset): number` (min of the two axes); `dpiLevel(dpi): 'good'|'ok'|'low'`;
    `polygonDistance(a: Point[], b: Point[]): number` (0 when overlapping, via SAT for overlap
    else min point-to-segment distance); `initialSize(asset, sheetWidthMm): { widthMm; heightMm }`.
  - `checks.ts`: `Issue = { kind: 'low-dpi'|'ok-dpi'|'no-transparency'|'outside'|'too-close';
    otherId?: string }`; `findIssues(sheet, assets: Map<string, ImageAsset>): Map<string, Issue[]>`;
    `exportBlocker(sheet): string | null` (message for empty sheet or length > 5000 mm).

- [ ] **Step 1: Scaffold.** `npm init`, add deps; scripts `dev`, `build` (vite build with
  singlefile), `test` (vitest run), `lint` (oxlint), `typecheck` (tsc --noEmit). tsconfig strict
  + `noUncheckedIndexedAccess`, path alias `@/*` → `src/*` (mirrored in vite and vitest config).
- [ ] **Step 2: Write failing tests** in `tests/model.test.ts`:
  - `mmToPt(25.4) === 72`; `mmToPx(25.4, 300) === 300`; `formatCm(300) === '30.0'`;
    `formatM(1370) === '1.37 m'`.
  - `sheetLengthMm` of one 100 × 100 design centred at (50, 50) → 100; at y-centre 50.4 with
    height 100 → 110 (rounded up to 10 mm); empty → 0.
  - Rotating a 100 × 20 design by 90° gives a footprint 20 wide and 100 tall.
  - `effectiveDpi` of a 3000 × 1500 px asset placed at 254 × 127 mm → 300; `dpiLevel(300)
    === 'good'`, `dpiLevel(299) === 'ok'`, `dpiLevel(149) === 'low'`.
  - `initialSize` of 6000 × 3000 px (508 × 254 mm at 300 DPI) on a 580 mm sheet → unchanged;
    of 9000 × 3000 px → widthMm 580, heightMm ≈ 193.33.
  - `findIssues`: design whose footprint crosses x = 580 → `outside`; two designs 3 mm apart
    with gap 5 → both `too-close`; 6 mm apart → none; overlapping → `too-close`; 45°-rotated
    square whose corner crosses x = 0 → `outside`; asset with `hasTransparency: false` →
    `no-transparency`.
  - `exportBlocker` → message for no designs and for length 5010 mm; null for 4990 mm.
- [ ] **Step 3: Run** `npm test` → FAIL (modules missing).
- [ ] **Step 4: Implement** the four model files.
- [ ] **Step 5: Run** `npm test && npm run typecheck && npm run lint` → all pass, 0 warnings.
- [ ] **Step 6: Commit** `Add sheet model: units, geometry and checks`.

### Task 2: Image import with trimming

**Files:**
- Create: `src/image/trim.ts`, `src/image/import.ts`
- Test: `tests/trim.test.ts`

**Interfaces:**
- Produces: `trimBounds(rgba: Uint8ClampedArray, w: number, h: number): { x; y; w; h } | null`
  (bounds of pixels with alpha > 0; null when none); `hasTransparentPixels(rgba): boolean`;
  `importFile(file: File): Promise<ImageAsset>` (browser: `createImageBitmap` → OffscreenCanvas
  → trim → `convertToBlob({ type: 'image/png' })`; throws `Error('"<name>" is fully
  transparent')` or `Error('"<name>" is not an image')`).

- [ ] **Step 1: Failing tests:** 10 × 10 image with opaque pixels only in rows 2–4, cols 3–6 →
  `{ x: 3, y: 2, w: 4, h: 3 }`; all alpha 0 → null; all opaque → full bounds and
  `hasTransparentPixels` false.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Add image import with transparent border trimming`.

### Task 3: Editor canvas

**Files:**
- Create: `index.html`, `src/styles.css`, `src/main.ts`, `src/editor/canvas.ts`, `src/state.ts`

**Interfaces:**
- Produces: `state.ts`: a small store `{ sheet: Sheet; assets: Map<string, ImageAsset>;
  selectedId: string | null }` with `subscribe(fn)`, `update(mutator, { record: boolean })`.
  `canvas.ts`: `mountCanvas(el: HTMLElement, store): void`.
- Behaviour: 1 Fabric unit = 1 mm; sheet drawn as a white rectangle `sheetWidthMm` wide and
  `max(sheetLength + 200, 1000)` mm tall on a grey workspace; cm ruler along top and left;
  zoom buttons, Ctrl+wheel, "Fit width"; scroll for length. Images are `FabricImage` with
  `scaleX = widthMm / widthPx`, origin centre, `lockScalingFlip`, uniform scaling by default.
  On `object:moving` clamp the footprint inside 0..sheetWidthMm and y >= 0, and snap (6 screen
  px tolerance) to sheet edges and to other designs' edges offset by `gapMm`. While a design is
  selected or being resized, show a label `W × H cm` above it. Keys: arrows 1 mm, Shift 10 mm,
  Delete, Ctrl+D duplicate (placed right of, else below, the original at `gapMm`), Ctrl+Z /
  Ctrl+Shift+Z. Drop zone + "Add images" button call `importFile`; errors show as a toast.
- [ ] **Step 1: Implement.** **Step 2:** `npm run dev`, verify by hand in the browser: add a PNG,
  label shows the correct cm, drag cannot pass the edges, snapping works, zoom keeps sizes.
- [ ] **Step 3: Commit** `Add the editor canvas`.

### Task 4: Side panel, settings, history and saving

**Files:**
- Create: `src/editor/panel.ts`, `src/store/history.ts`, `src/store/persist.ts`
- Test: `tests/history.test.ts`, `tests/project-file.test.ts`

**Interfaces:**
- Produces: `History<T>` with `push(snapshot)`, `undo(): T | null`, `redo(): T | null`
  (cap 100); `serializeProject(sheet, assets): Promise<string>` (JSON, version 1, images as
  base64 PNG) and `parseProject(text): Promise<{ sheet; assets }>` (throws a clear error on a
  bad file); `autosave(sheet, assets)` / `loadAutosave()` via idb-keyval (debounced 500 ms;
  failures surface as a toast).
- Panel: total length `formatM` in large type; list of all designs (thumbnail, name,
  `W × H cm`, DPI badge green/amber/red, warning icons with text); clicking a row selects it;
  selected design gets W and H inputs in cm (one decimal, aspect lock toggle, default on),
  rotate ±90° buttons (free rotation stays on the canvas handle), Bring forward / Send back,
  Duplicate and Delete; settings for sheet width (cm) and cutting gap (mm); Save / Open project.
- [ ] **Step 1: Failing tests:** history undo/redo order and cap; project round-trip keeps
  every design field and image bytes; `parseProject('{}')` throws.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; manual check that a
  refresh restores the sheet.
- [ ] **Step 5: Commit** `Add design list, settings, undo and saving`.

### Task 5: PDF export (RGB, CMYK, mirror)

**Files:**
- Create: `src/export/pdf.ts`, `src/export/cmyk.ts`, `src/assets/cmyk-profile.icc`
- Test: `tests/pdf.test.ts`

**Interfaces:**
- Produces: `buildPdf(sheet, assets, opts: { color: 'rgb'|'cmyk'; mirror: boolean }):
  Promise<Uint8Array>`; `rgbaToCmyk(rgba, w, h): Promise<{ cmyk: Uint8Array; alpha: Uint8Array }>`.
- Page: `mmToPt(sheetWidthMm)` × `mmToPt(sheetLengthMm)`. Each asset embedded once (RGB:
  `embedPng`; CMYK: a Flate image XObject, `/DeviceCMYK`, 8 bpc, with a `/DeviceGray` `/SMask`
  from alpha, built via `pdfDoc.context`). Each design drawn with `q`, `cm` (translate to centre
  in PDF coords with y flipped, rotate by `-angleDeg`, scale to size, translate −0.5), `Do`, `Q`.
  Mirror: an outer `cm` of `[-1 0 0 1 pageWidth 0]`. CMYK uses jsColorEngine with a freely
  redistributable press profile (check its licence; record it in README); the export dialog
  shows: "CMYK here is a generic conversion. RGB lets the print shop's software use its own
  printer profile."
- [ ] **Step 1: Failing tests** (Node, PNGs made with fast-png): page size for 580 × 1000 mm is
  1644.09 × 2834.65 pt (±0.01); two designs from one asset → exactly one image XObject; the
  image placement matrix for a 100 × 50 mm design at centre (60, 40), unrotated, puts its
  lower-left at (10 mm, length − 65 mm) in pt; mirror moves it to (sheetWidth − 110 mm);
  CMYK export has a `/DeviceCMYK` image with an `/SMask`; opaque pure white RGB → CMYK 0,0,0,0.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Add PDF export with RGB, CMYK and mirror`.

### Task 6: PNG export (streamed in strips)

**Files:**
- Create: `src/export/png-stream.ts`, `src/export/png.ts`
- Test: `tests/png-stream.test.ts`

**Interfaces:**
- Produces: `encodePng({ width, height, dpi, rowsPerStrip, renderStrip(y0: number, rows:
  number): Promise<Uint8ClampedArray> }): Promise<Blob>`; `exportPng(sheet, assets,
  { mirror }): Promise<Blob>`.
- Encoder: signature, IHDR (8-bit RGBA), pHYs (`round(dpi / 0.0254)` px per metre), then for
  each strip prepend filter byte 0 to every row and write it into a `CompressionStream
  ('deflate')` (zlib format, what IDAT needs), emitting IDAT chunks with CRC32 as compressed
  data arrives, then IEND. Only one strip of raw pixels exists in memory at a time.
  `exportPng` renders each strip (512 rows) on an OffscreenCanvas by drawing every design whose
  footprint intersects the strip, from bitmaps decoded once.
- [ ] **Step 1: Failing tests:** encode a 300 × 1000 image in strips of 128 rows from a
  generator; decode with fast-png → same pixels, pHYs = 11811 px/m.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; manual export of a
  1 m sheet opens in an image viewer at 58 × 100 cm.
- [ ] **Step 5: Commit** `Add streamed transparent PNG export`.

### Task 7: Export dialog, single-file build, smoke test

**Files:**
- Create: `src/editor/export-dialog.ts`, `tests/e2e/smoke.spec.ts`, `playwright.config.ts`,
  `README.md`

- [ ] **Step 1:** Export dialog: format PDF / PNG, colour RGB / CMYK (CMYK disabled for PNG),
  mirror checkbox (off), blocked with `exportBlocker` message; download named
  `dtf-sheet-<length>m-<yyyy-mm-dd>.<ext>`; progress while exporting.
- [ ] **Step 2:** `npm run build` → one `dist/index.html` with no external requests.
- [ ] **Step 3:** Playwright smoke against `file://…/dist/index.html`: upload a fixture PNG, the
  list shows its size, the length shows, PDF export downloads a file starting with `%PDF`.
- [ ] **Step 4:** README: how to open, what each warning means, CMYK note, profile licence.
- [ ] **Step 5:** `npm test && npm run typecheck && npm run lint && npx playwright test` → pass.
- [ ] **Step 6: Commit** `Add export dialog and single-file build`.
