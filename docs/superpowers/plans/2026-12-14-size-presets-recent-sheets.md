# Size Presets and Recent Sheets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tap gives a design a common print size (adult front, pocket, sleeve and the rest,
plus the user's own). Past sheets stay in the browser, so a reorder is a tap away.

**Architecture:**
- **Print sizes.** A print size is a width in mm with an optional height cap (`PrintSize`). It is
  applied through a pure `printSizeOf` function, so every design keeps its proportions. The sizes
  show as one strip of chips in the right panel, for one design, a whole row, or several designs.
  Built-in sizes are constants; the user's own live in prefs.
- **Recent sheets.** They live in their own IndexedDB database, `printsheet-recent`, apart from the
  autosave (`printsheet`). Each sheet has a header record and a sheet record, and the database
  keeps its own copy of each image, stored once however many sheets use it. The autosave's load
  and clean-up never see this database, and older builds still open in another tab cannot touch
  it. Every write and delete in it runs inside one exclusive Web Lock. The open sheet has a
  stable id; leaving it (New, Open project, opening another recent sheet) files or updates its
  entry. Opening an entry never deletes it.

**Tech Stack:** TypeScript, idb-keyval (already a dependency), vitest, Playwright.

**Spec:** roadmap item 5 in `docs/superpowers/plans/2026-11-18-roadmap.md`: "One-tap print sizes
(adult front, pocket, kids, sleeve, own presets) and a list of past sheets in the browser to
reopen for reorders." Research: `docs/superpowers/research/2026-12-14-gang-sheet-builders.md`.
Owner rule, 2026-12-14: works with any printer or print company, kept flexible through options.

## Decisions

1. **Built-in print sizes** (width; the hat also has a height cap). They come from the size charts
   that agree, in the research:

   | Preset | Width | Height cap |
   | --- | --- | --- |
   | Adult front | 28 cm | |
   | Adult back | 30 cm | |
   | Youth | 22 cm | |
   | Toddler | 14 cm | |
   | Left chest | 9 cm | |
   | Sleeve | 7.5 cm | |
   | Hat | 11 cm | 6 cm |
   | Neck label | 6 cm | |

2. **Applying a print size** sets the width and keeps the proportions. If the height cap is
   passed, the design is scaled down to the cap instead. The result goes through the same bounds
   check as a typed size and is refused with the same toast when it falls outside. Each design
   keeps its top-left corner (the same rule as typing a width), and the user presses Arrange
   afterwards. One tap is one undo step.
   - **One design, or a whole row:** the chips are disabled whenever the size fields are disabled
     (a locked copy in the row: "Unlock all to change the size"), so a row never splits.
   - **A mixed selection:** each unlocked design gets the size at its own proportions, so ten
     different logos become ten 28 cm fronts in one tap. Locked designs are left alone and the
     toast says how many were kept.
3. **The chip strip** sits under the width and height fields for one design or a whole row. A
   mixed selection gets its own "Print size" section in the many-designs view. Chips read "Adult
   front 28". A chip is highlighted when the design's size equals `printSizeOf(d, size)` to 0.5 mm;
   with several designs, only when every one matches. Typing a size just moves the highlight. The
   strip is one line that scrolls sideways inside itself, with the highlighted chip scrolled into
   view; the page itself never scrolls sideways. Chips are 44 px tall on a touch screen.
4. **Own sizes.** "+ Save size" (one design or a whole row only) stores the current width, and an
   optional height cap, under a name. "Manage sizes" lists the own sizes with Delete, and every
   built-in with a Hide switch, so a shop that never prints hats can hide Hat. Kept in prefs
   (`printSizes`, `hiddenPrintSizes`), validated on load like the width presets.
5. **The open sheet's id.** The autosave record becomes `{ version, sheet, recentId? }`; `load()`
   returns `recentId`. A new sheet gets a fresh id. An empty sheet is never filed.
6. **Filing.** Leaving a sheet with at least one design files it under its id: a new entry, or an
   update of its entry, moved to the top. This happens on:
   - **New:** no confirm any more. The sheet is filed, the new one starts, and a toast says "Moved
     to Recent sheets" with "Open it again".
   - **Open project:** the confirm becomes "The current sheet moves to Recent sheets." with "Open
     project".
   - **Opening another recent sheet.**

   **Filing fails** (storage full, or any error): the current sheet stays as it is, and an error
   says "Could not keep this sheet: the browser is out of space. Delete old recent sheets or use
   Save." For New, the error toast carries "Start new anyway", which starts without filing.
7. **Opening a recent sheet** files the current one, then loads the entry and takes its id. The
   entry stays in the list, marked "Open now", and its Open button is disabled. Each later
   leave updates it, so opening the same reorder again and again never duplicates it. "Open a
   copy" loads the same content with a fresh id, which leaves the original as it was.
8. **The list.** File menu → "Recent sheets…" opens a dialog, and the empty-sheet screen shows the
   latest three with "All recent sheets". Each entry is a card:
   - a thumbnail, a name and the date ("14 Dec 2026, 3:40 PM");
   - "1.42 m · 3 designs, 32 prints".

   A tap on the card opens it. A More menu on the card holds Open a copy, Rename and Delete. The
   default name is the first two distinct design names (row tops) plus "+N", for example "Club
   logo, Pocket +1". Newest first, up to 100 entries. When a filing passes 100, the oldest goes,
   and the toast says so. The dialog's foot line reads "Kept in this browser only, which can clear
   them. Save keeps a project file. Using 120 MB." (from `navigator.storage.estimate()`; the
   figure is left out when it is not available). A damaged entry is listed as "Damaged sheet"
   with Delete only, and never breaks the dialog.
9. **Storage** (database `printsheet-recent`, store `keyval`):
   - `head:<id>`: `{ id, name, savedAt, version, summary: { lengthMm, designs, prints }, thumb:
     Blob, keys: string[] }`. `keys` lists the image and source keys the sheet uses in this
     database (`asset:<id>`, `source:<id>`). They come from one shared function,
     `sheetImageKeys(sheet, assets)`, which the Photo Editor will extend for masks.
   - `sheet:<id>`: `{ version, sheet }`.
   - `asset:<id>` and `source:<id>`: the same records as the autosave's, through `toStored` and
     `fromStored`, which move out of `persist.ts` into `src/store/stored-asset.ts`.
   - Filing writes the missing images first, then `head` and `sheet` in one `setMany`.
   - Delete and trim remove the entry's two records, then every image key that no remaining
     header lists. If any header cannot be read, no image is deleted that time (fail closed).
   - Every write and delete runs in `navigator.locks.request('printsheet-recent', ...)`
     (exclusive), so two tabs take turns.
   - The list reads only the headers (`getMany`). Opening reads one sheet and its images.
   - A newer `version` is refused. Missing images drop the designs that need them, counted as in
     a damaged autosave (`validateSheetLenient`).
   - The autosave's quota message adds "or delete old recent sheets".
10. **Thumbnail:** 240 px wide, drawn from the preview canvases while they are still in memory
    (before `evictPreviews`), stored as a PNG blob. A sheet taller than 2.5 times its width shows
    its top part at that ratio, so a 10 m roll never becomes a sliver. Object URLs are revoked
    when the dialog closes.

**What this adds beyond the roadmap line:** the Hide switch for built-ins, own sizes with a cap,
Rename, Open a copy, thumbnails, the start-screen block, New without a confirm.

## Global Constraints

- No network, no new dependency, CSP unchanged (`img-src blob:` is already allowed). The project
  file format is unchanged.
- Absolute imports `@/`, oxlint `--deny-warnings`, oxfmt, `tsc --noEmit` clean.
- Phone first: every new control works at 390 px with 44 px targets; no sideways page scroll.
- Plain copy, no em dashes, no explainer lines (the storage foot line is a warning).
- The autosave keeps its rules: several tabs, only the lock holder deletes, a newer version is
  refused untouched. Its clean-up and `load()` are not changed, apart from `recentId`.

## Review Focus

1. **Two tabs filing at once, or one filing while the other deletes:** the lock makes them take
   turns, and no filed image is lost (e2e with two pages).
2. **Storage full while filing:** the current sheet stays, the error names the fix, and "Start new
   anyway" works (e2e with quota injection, as in `persistence.spec`).
3. **Boot with many recent sheets:** start-up loads only the open sheet's images (e2e: file two
   sheets, reload, `assets.size` equals the open sheet's image count).
4. **Leave, reload, reopen:** New, edit, wait for Saved, reload, open the recent sheet, export,
   compare pixels with an export taken before.
5. **Deleting a recent sheet that shares images with another:** the other still opens whole.

---

### Task 1: Print size maths and prefs

**Files:**
- Create: `src/model/print-sizes.ts`
- Modify: `src/prefs.ts` (`printSizes`, `hiddenPrintSizes`)
- Test: `tests/unit/print-sizes.test.ts`

**Interfaces:**
- Produces:
  - `interface PrintSize { id: string; name: string; widthMm: number; maxHeightMm?: number; builtIn: boolean }`
  - `BUILT_IN_PRINT_SIZES` (Decision 1)
  - `printSizeOf(d: Design, size: PrintSize): { widthMm: number; heightMm: number }`
  - `applyPrintSize(sheet, ids, size): { sheet: Sheet; changed: number; kept: number; refused: boolean }`
    (skips locked; `refused` when a result is out of bounds, then nothing changes)
  - `matchesPrintSize(designs: readonly Design[], size): boolean`

- [ ] **Step 1: Failing tests:**
  - `printSizeOf keeps proportions at the width`
  - `the hat cap scales a tall design by its height`
  - `applyPrintSize changes unlocked designs and counts the locked ones`
  - `an out-of-bounds result refuses and changes nothing` (hairline-thin design)
  - `matchesPrintSize to 0.5 mm, and only when every design matches`
  - `a banner 6 cm tall does not match Hat`
  - `loadPrefs drops malformed print sizes and keeps valid ones`
- [ ] **Step 2:** Implement with `resizeEachKeepingCorner` style, one pass.
- [ ] **Step 3:** Tests pass. Commit `Add print sizes`.

### Task 2: The chip strip

**Files:**
- Create: `src/editor/print-size-chips.ts` (`printSizeChips(ctx, ids, disabled)`, save and manage
  dialogs)
- Modify: `src/editor/inspector.ts` (`sizeFields`, row view, a "Print size" section in
  `renderMany`), `index.html` (one dialog), `src/styles.css`
- Test: `tests/e2e/print-sizes.spec.ts`

- [ ] **Step 1: Failing e2e:**
  - `Adult front makes the design 28 cm wide and highlights the chip`
  - `Hat on a tall logo stops at 6 cm high and the DPI badge updates`
  - `a print size on three different designs is one undo step, and a locked one is kept`
  - `a whole row with a locked copy has the chips disabled`
  - `Save size adds an own size; Delete removes it`
  - `Hide removes a built-in chip, and it stays hidden after reload`
  - `phone: the strip scrolls inside itself, chips are 44 px, the page has no sideways scroll`
- [ ] **Step 2:** Implement. The spec passes. Commit `Choose a print size in one tap`.

### Task 3: Recent sheet storage

**Files:**
- Create: `src/store/recent.ts`, `src/store/stored-asset.ts` (`toStored`, `fromStored`,
  `sheetImageKeys`)
- Modify: `src/store/persist.ts` (import the moved functions; `recentId` in the record; quota
  message)
- Test: `tests/unit/recent.test.ts`. `recent.ts` works on a small `KeyValue` interface (`get`,
  `getMany`, `setMany`, `delMany`, `keys`) plus a `withLock(fn)`; the app adapts idb-keyval and
  `navigator.locks`, and unit tests use a Map and a plain call.

**Interfaces:**
- Produces:
  - `fileSheet(id, sheet, assets, thumb): Promise<{ dropped: number }>` (`dropped` = oldest
    entries removed by the cap)
  - `listRecent(): Promise<Array<RecentHeader | { id: string; damaged: true }>>`
  - `openRecent(id): Promise<{ sheet; assets; dropped: number }>`
  - `renameRecent(id, name)`, `deleteRecent(id)`
  - `newSheetId(): string`

- [ ] **Step 1: Failing tests:**
  - `filing then listing returns the newest first with its summary`
  - `filing the same id again updates it and moves it to the top`
  - `the 101st filing drops the oldest and reports it`
  - `two sheets share one stored image`
  - `deleting one keeps the images the other uses, and removes the rest`
  - `an unreadable header deletes no image`
  - `a damaged header is listed as damaged`
  - `a newer version is refused`
  - `an entry whose image is gone opens with that design dropped and counted`
  - `a failing write leaves the list as it was`
- [ ] **Step 2:** Implement. Tests pass. Commit `Keep past sheets in the browser`.

### Task 4: Filing, the dialog and the start screen

**Files:**
- Create: `src/editor/recent-dialog.ts`, `src/image/sheet-thumb.ts`
- Modify: `index.html` (File menu item, dialog, start-screen block), `src/main.ts` (New, Open
  project, the id), `src/styles.css`, `README.md`
- Test: `tests/e2e/recent.spec.ts`; update `persistence.spec.ts` for the New flow

- [ ] **Step 1: Failing e2e:**
  - `New files the sheet without a confirm; Open it again brings it back`
  - `Recent sheets lists it with its thumbnail and summary`
  - `opening a recent sheet files the current one and marks itself Open now`
  - `Open a copy leaves the original entry unchanged`
  - `Rename and Delete`
  - the five Review Focus tests
  - `phone: the dialog fits 390 px and the cards are 44 px targets`
- [ ] **Step 2:** Implement. Run everything (`npm test`, typecheck, lint, format:check, e2e).
- [ ] **Step 3:** Commit `Reopen past sheets for reorders`.

### Task 5: Check, review, release

A Docker Linux 2-core run of the new specs and `persistence.spec`, screenshots at 390 px and
1280 px, a CTO code review to GO, then release through a pull request and a live check.

## Revision 2 (CTO review 74, NO-GO)

| Finding | Change |
| --- | --- |
| B1 boot decodes every recent image | Own database; `load()` never sees it (Architecture, RF3) |
| M1 clean-up race, version skew, bad headers | Own database, one exclusive lock, fail closed (Decision 9) |
| M2 open deletes before the save | Stable id, upsert, open never deletes (Decisions 5 to 7, RF4) |
| M3 full storage dead end | Delete frees images; "Start new anyway"; quota message (Decisions 6, 9) |
| M4 headers are not cheap | `head:` and `sheet:` records, `getMany` (Decision 9) |
| M5 untested focus items | Review Focus 1 to 5 tests in Task 4; lock and fail-closed units in Task 3 |
| m1, m2 locked rows, mixed placement | Decision 2 and 3 |
| m3 highlight | `printSizeOf` within 0.5 mm, every design (Decision 3) |
| m4 bounds | Refused with the typed-size toast (Decision 2, Task 1) |
| m5 phone | One strip that scrolls inside itself (Decision 3) |
| m6 buttons | Tap the card; More menu (Decision 8) |
| m7 cap 30 | 100, toast on drop, storage used shown (Decision 8) |
| m8 Photo Editor | `sheetImageKeys` shared; `stored-asset.ts` (Decision 9) |
| m9 New confirm | Removed; toast with Open it again (Decision 6) |
| m10 wording | "which can clear them" (Decision 8) |
| m11 source leak | Not applicable: the autosave clean-up is unchanged |
| m12 header validation | Damaged entries listed with Delete (Decision 8) |
| Nits | `print-sizes.ts`/`PrintSize`, own cap, distinct names, thumb before evict, additions listed, README |

## Revision 3 (CTO re-review 92, GO)

| Finding | Change |
| --- | --- |
| m1 two tabs on one sheet overwrite a filed version | The autosave record also keeps `recentSavedAt`, the `savedAt` this tab last filed or opened. Inside the lock, a header whose `savedAt` differs is not overwritten: the sheet is filed under a fresh id. Covered by the two-page e2e with divergent edits. |
| m2 failed filing leaves orphan images | Images, `head` and `sheet` go in one `setMany` (one transaction). Unit: after a failing write, the image keys are as they were. |
| m3 edits during filing are lost | Filing shows `#busy` ("Keeping this sheet…"), which blocks input, and the snapshot is taken after it shows. Same for Open project and opening a recent sheet. |
| Delete on the open sheet's card | Disabled, as Open is. |
| Open reads outside the lock | `openRecent` reads the sheet and its images inside the lock. |
| Save size range | The dialog refuses widths and caps outside 0.1 to 160 cm, the range `parsePrintSizes` keeps. |
| Old autosave records | A record without `recentId` gets a fresh id at boot (unit case). |
| "Start new anyway" | Danger style. |

## Revision 4 (built; CTO code review 91, GO)

Decided while building:
- **Edits during filing** are kept by filing again when the sheet changed while it was being kept
  (up to three rounds), instead of blocking input. Opening a recent sheet or a project reads the
  target and draws its previews first, then keeps the open sheet, then swaps with no wait between.
- **The autosave link** is captured when a save is scheduled, with its sheet.
- **"Start new anyway"** is a toast action; the toast has no danger style.
- **Print size chips** wrap with a mouse and scroll sideways in one line with a finger.
- **Thumbnails** frame the designs (not the empty film), 240 x 600 px at most, never narrower than
  96 px; one that cannot be drawn is stored empty and shown as a blank box.
- **The File menu** folds New, Open, Recent and Save below 1340 px (was 1100 px), as the Recent
  button made the bar overflow at 1261 px.
- **Headers accept any listed key** (the Photo Editor's `mask:` keys); the sweep only ever deletes
  unlisted `asset:` and `source:` keys.

Backlog, found while testing (not changed here): after a typed size the panel re-renders and
ticks "Keep proportions" again.
