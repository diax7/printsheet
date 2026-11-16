# DTF Sheet Designer: design

Date: 2026-11-16. Owner: Dhia. Status: for approval.

## Intent

Dhia orders DTF prints from a local print shop. The shop prints on film up to 60 cm wide, as long
as needed, and charges by the meter. Dhia wants to hand the shop a file that is ready to print:
every design already placed, sized and checked, his logo included, so the shop just loads it and
prints. That saves work on both sides and lets Dhia control placement and know the film length,
and therefore the cost, before he orders.

Today Dhia lays out sheets in Canva, which shows no real print sizes and knows nothing about the
film width or the meters used.

Success: Dhia designs a sheet, reads off "1.37 m", exports, sends the file
to the shop, and the print comes out at exactly the sizes shown on screen and as sharp as the
source images allow.

## Users

Dhia (and his team), preparing files for the shop. Not customers. No accounts or ordering.

## Goals

1. A sheet of fixed width (setting, default 58 cm, the shop's printable width on its 60 cm film)
   whose length grows with the content, with a cm ruler.
2. Add images by upload (file picker and drag-and-drop), several at once. PNG with transparency
   is the expected input; JPG and WebP are accepted with a warning. Dhia's logo is just another
   image.
3. **Empty borders trimmed on import** (Dhia): fully transparent rows and columns around the
   design are cut off, so every measurement is the real ink size. Trimming happens once at
   import and the trimmed image is what is stored, measured and exported.
4. Move, resize (aspect ratio locked by default), rotate, duplicate, delete, and change the
   stacking order of designs, like Canva.
5. **Measurements everywhere** (Dhia):
   - The selected design shows its print size on the canvas, e.g. `30.0 × 50.0 cm`, updating
     live while resizing.
   - The selected design's width and height can be typed in cm (one decimal).
   - A side list shows **all** designs, each with its size in cm, its print sharpness, and any
     warning. Clicking a row selects the design.
   - The total film length is always visible in meters (e.g. `1.37 m`).
6. Export one file at print size:
   - **PDF** (main), page exactly sheet width × sheet length.
   - **Transparent PNG** at 300 DPI, with the DPI written into the file so it opens at the
     right size.
   - Colour option: **RGB** (default) or **CMYK** (PDF only).
   - **Mirror** option on export, off by default (the shop mirrors in its own software; Dhia
     wants the option anyway).
   - No blank space added at the start or end; the shop adds any it needs.
7. Warnings that protect the print and the order:
   - Sharpness: effective DPI of each design at its placed size. 300 or more good (green), 150
     to 299 acceptable (amber), under 150 too low (red).
   - No transparency: the image has no transparent pixels (a JPG, or a PNG with a solid
     background), which DTF prints as a solid rectangle.
   - Outside the sheet: the tool prevents dragging past the side edges; a warning covers
     rotation or typed sizes that would cross them.
   - **Too close to cut** (Dhia): two designs closer than the cutting gap (setting, default
     5 mm), including overlapping. Measured between the designs' trimmed, rotated boxes.
8. Runs fully in the browser on Dhia's PC. Images never leave the machine. No server.

## Settings (saved in the browser)

- Sheet width in cm (default 58, the shop's printable width).
- Cutting gap in mm (default 5).

The shop's own software, pricing and print setup are out of scope: the tool's job ends at a
correct, ready-to-print file.

## Non-goals (first version)

- Automatic arranging (nesting) to save film.
- Text tool, shapes, background removal, image editing.
- Several sheets in one project.
- Customers, ordering, accounts, hosting.
- Being part of the B7R app. This is a separate project.

## Anti-goals (failure even if it "works")

- The printed size differs from the size shown on screen.
- The export loses resolution, e.g. by flattening the sheet into one low-resolution image for
  the PDF.
- Images uploaded to any server or third party.
- A CMYK option presented as printer-accurate when it is a generic conversion.

## Constraints

- **Units and accuracy.** Geometry is stored in millimetres; the screen is only a view.
  1 inch = 25.4 mm, 1 pt = 25.4/72 mm.
- **PDF keeps originals.** Each (trimmed) image is embedded once at full pixel resolution and
  placed with a transform (position, scale, rotation). The sheet is never rasterised for the
  PDF. Duplicates reuse the same embedded image. Transparency is kept as a soft mask.
- **Sheet length.** Length = lowest edge of the lowest design, rounded up to the next
  centimetre. The shop has no length limit, but a standard PDF page cannot exceed 508 cm, so one
  sheet is capped at 5 m; past that the tool tells Dhia to start a second sheet.
- **PNG export memory.** A 60 cm × 1 m sheet at 300 DPI is 7087 × 11811 px (about 335 MB of
  raw RGBA). The PNG export must work up to the 5 m cap without crashing the tab, e.g. by
  rendering and encoding in horizontal strips; if a length cannot be exported as one PNG, the
  tool says so clearly and offers parts.
- **CMYK.** Converted with a standard, freely redistributable press profile (e.g. ISO Coated v2
  from ECI, or equivalent), keeping transparency (CMYK image plus soft mask). The export dialog
  says it is a generic conversion and that RGB lets the shop's software use its own printer
  profile.
- **Starting size.** A new image lands at its 300 DPI size, shrunk to fit the sheet width if it
  is wider.
- **How it runs.** Opened by double-clicking one HTML file in Chrome or Edge on Windows, with no
  install and no local server.
- **Saving work.** The current sheet (layout and images) autosaves in the browser, so a refresh
  or accidental close does not lose it. "Save project" / "Open project" writes and reads a
  single file, to move a sheet between PCs or keep it for a reorder.
- **Interface language.** English.

## Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| A. Web page that runs fully on the PC (one HTML file) | No install, no server, images stay local, can be put on a link later at no cost | **Picked by Dhia** |
| B. Installed desktop program (e.g. Electron) | Native feel, but heavy, harder to update, no gain for this job | Rejected |
| C. Hosted website with logins | One link, but hosting, accounts and upkeep; overkill for one person's tool | Rejected |

## Decided how

- By Dhia: web page on his PC; measurements on the selected design and in a list of all
  designs; PDF and PNG export; RGB and CMYK; sheet width 58 cm as a setting; trim empty
  borders; 5 mm cutting-gap warning; mirror option, off by default; no blank space added; no
  pricing in the tool.
- Claude's calls, open to correction: DPI thresholds; starting size at 300 DPI; length rounded
  up to the centimetre; 5 m cap per sheet (PDF limit); autosave plus a project file; English
  UI; gap measured on boxes, not on pixels.

## Done means

All of the above works, the unit and PDF tests pass, and one real sheet printed by the shop
matches the on-screen sizes (Dhia checks with a ruler).

## Interaction details

- Zoom (buttons, Ctrl + wheel, "fit width") and vertical scroll for long sheets.
- Arrow keys nudge 1 mm, Shift + arrow 10 mm. Delete removes. Ctrl+D duplicates. Ctrl+Z /
  Ctrl+Shift+Z undo and redo.
- Duplicate places the copy next to the original, keeping the cutting gap, when there is room.
- Rotate: 90° buttons plus free rotation by handle. The list shows the design's own
  width × height; the footprint on the sheet is used for length and gaps.
- Snap guides to the sheet edges and to other designs' edges at the cutting gap distance.

## Left to the builder

- Stack and libraries (expected: TypeScript, Vite with a single-file build, a canvas editing
  library such as Fabric.js, a PDF library such as pdf-lib, an ICC-capable colour engine for
  CMYK). Current stable versions.
- Project layout and tests: unit tests for unit conversion, trimming, DPI, length, gap
  detection, PDF geometry; a PDF round-trip test checking page size and image placement; one
  browser smoke test.
- Visual design of the editor, within "simple, like Canva".
- Snap tolerance; autosave storage (IndexedDB expected, since images are large).
