# Copy and paste designs, and a sheet switcher

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Designs copy out of PrintSheet and paste into PrintSheet in any other browser (or the
same one) with everything that makes them print the same; and several sheets are kept side by
side with a switcher in the top bar.

**Architecture:** A copy is the existing `.printsheet` project format (the copied designs, their
images, edit originals and vector sources), base64-encoded inside a marked `text/plain` block on
the system clipboard, beside an `image/png` of the picture for other apps. Paste recognises the
block, opens it with the existing `parseProject` (all its checks), and places the designs as a
group in free space. The switcher is a top-bar button showing the open sheet's name; its menu
lists the sheets already kept by `recent.ts` and starts new ones; nothing new is stored.

**Tech stack:** TypeScript, Fabric 7, idb-keyval, Async Clipboard API, vitest, Playwright.

**Spec:** Dhia's request of 2026-12-16 and his two answers: copy carries the whole design (print
size, rotation, copies, Photo Editor edits, original vector file); switching is a sheet switcher
in the top bar (name at the top, one click switches, New sheet in the list, rename in place).

## Global constraints

- Client only, one HTML file, strict CSP (no `fetch` of `data:` URLs, no `eval`).
- oxfmt, oxlint `--deny-warnings`, `tsc`; functions ≤ 100 lines, complexity ≤ 8.
- No explainer text in the UI; errors short and actionable. No em dashes. Never swallow errors.
- Every copy that pastes must also save and reopen: paste goes through `parseProject` and
  `MAX_DESIGNS`, never around them.

## Why `text/plain` and not hidden HTML

`text/plain` is the one clipboard type no browser rewrites. Safari strips hidden HTML
(comments, `display:none`, data attributes) when the paste crosses to another browser, and
Chromium sanitises HTML read through the async API. The plain-text block can be long; the
`image/png` beside it is what chat apps, Photoshop and Word take.

## Clipboard format (`src/store/clipboard.ts`)

```
PrintSheet designs (N). Paste them into PrintSheet.\n
PSHEET-CLIP1:<base64 of serializeProject(miniSheet, assets)>
```

`miniSheet` is the copied designs in their original order with the source sheet's settings.
Reading finds the line that starts with `PSHEET-CLIP1:` (a `\r\n` from the Windows clipboard
is fine: base64 decoding skips whitespace); anything else is not ours. Encoding uses
`FileReader.readAsDataURL` (async, works on every browser); decoding uses `Uint8Array.fromBase64`
where present, else chunked `atob`. Copies over `MAX_CLIP_BYTES = 64 MiB` (provisional until Dhia runs the device matrix in
Measurements; it is unrelated to the 64 MiB header limit) of project bytes are refused: "These designs are too large to copy (over 64 MB). Use Save, then Open the file in the
other browser."

### Task 1: clipboard payload (pure, unit tested)

**Files:** create `src/store/clipboard.ts`; test `tests/unit/clipboard.test.ts`.

**Interfaces (produces):**
- `encodeDesigns(sheet: Sheet, assets: ReadonlyMap<string, ImageAsset>, ids: readonly string[]): Promise<{ text: string; count: number } | { tooLarge: true }>`
- `isDesignClip(text: string): boolean` (cheap: looks for the marker in the first 200 chars)
- `decodeDesigns(text: string): Promise<{ sheet: Sheet; assets: Map<string, ImageAsset>; dropped: number; editsDropped: number }>`; throws `ProjectFileError` with a user message for anything damaged or newer.

- [ ] Tests: round trip of two designs (one edited with a root original, one vector with a
  shared source) keeps sizes, angle, flips, halftone, edit steps and the source bytes;
  `isDesignClip` false for ordinary text, an empty string, and the marker after line 2; a
  truncated base64 body and a newer version both throw `ProjectFileError`; the 64 MiB cap
  returns `tooLarge` (test passes a smaller cap through an optional `limit` parameter); a clip
  whose line breaks became `\r\n` still opens.
- [ ] Run them failing, implement, run them passing.

### Task 2: placing pasted designs (pure, unit tested)

**Files:** create `src/model/place.ts` (`placeNewDesigns` moves there from `main.ts`, unchanged;
`Packer`, `bandsFor`, `fallbackTop`, `footprint` already live in `model/`); test
`tests/unit/place.test.ts`.

**Interface:** `placePastedDesigns(sheet: Sheet, pasted: readonly Design[], newId: () => string, allowRotate: boolean): { sheet: Sheet; ids: string[]; shrunk: string[] }`

Rules: new ids; `locked: false`; the group keeps its layout and is moved as one block to the
first free spot the `Packer` finds for its union footprint (bands of a split job respected).
When no spot holds the block (wider than the sheet, or taller than one sheet of a split job), the
designs are placed one by one. A design wider than the sheet keeps its print size by turning 90 deg
when that fits and turning is allowed (the Arrange "allow rotate" preference); only otherwise is
it shrunk, and `shrunk` names it so the editor says so ("Shrunk to fit the 58 cm sheet: Club.").
Stacking order kept, added on top.

- [ ] Tests: two designs side by side land side by side in free space with their gap; pasting
  twice never overlaps; pasting onto a full first row lands below; 700 x 300 mm onto a 580 mm
  sheet is turned, not shrunk; with turning off, or 700 x 700, it is shrunk and named in
  `shrunk`; a group wider than the sheet is placed one by one at its size; a split job never gets
  a pasted design across a cut; a group taller than one sheet of a split job is placed one by
  one; the result passes `validateSheetLenient` with nothing dropped.

### Task 3: copy, cut and paste in the editor

**Files:** create `src/editor/clipboard-actions.ts`; modify `src/main.ts`, `src/editor/action-bar.ts`
(More menu and right-click), `src/editor/shortcuts.ts`, `src/editor/phone-shell.ts`.

Copy (`copySelection(deps, cut)`): copies exactly the selection (a row's copies are separate
designs: selecting the row copies all of them). Nothing selected does nothing. A browser without
`navigator.clipboard.write` or `ClipboardItem` says "This browser cannot copy designs. Use Save."
Calls `navigator.clipboard.write` inside the click or key press with a `ClipboardItem` whose
values are promises (Safari needs them made in the gesture): `text/plain` from `encodeDesigns`,
and `image/png` (the design's image, edits included, as `new Blob([blob], {type:'image/png'})`)
only when the selection uses one image of at most 16 MP (iPhone Safari fails larger decodes, and
one failed type fails the whole write). No automatic retry: Safari refuses a write once the tap
is over. When the write fails with a picture, the error toast carries a "Copy without picture"
button (a new tap, so every browser allows it), and that image id is remembered for the session
so the next copy skips the picture. Success toast: "Copied 2 designs." Failure: "Could not copy:
<reason>." Cut copies only the unlocked designs of the selection, captured at the key press, and
deletes exactly those after the write resolves (never before); all locked says "Locked designs
were kept. Unlock them to cut."

Triggers: Ctrl/Cmd+C and Ctrl/Cmd+X on keydown when designs are selected, nothing is typed, no
dialog is open and no page text is selected; the handler calls `preventDefault` (keydown, not the
`copy` event: Safari does not fire `copy` without a text selection; the cost is that the
browser's Edit menu Copy does not copy designs); "Copy" in the selection's More menu and
right-click menu (desktop and phone bar); right-click on empty sheet opens a one-item menu
"Paste" (it replaces the browser's own menu there); the phone More sheet's File group gets a
"Paste" button.

Paste: the existing `paste` listener checks `text/plain` first. A design clip goes to
`pasteDesigns(text)`: decode, keep the first `roomForDesigns` designs (toast how many were left
out), add only assets whose id this browser does not already have (same id means the same image),
preload previews (`loadPreview(...).catch(log)`), place with `placePastedDesigns`, one commit,
pasted designs selected, toast "Pasted 2 designs." plus the dropped/edits-dropped messages the
project open already uses. Ordinary images still paste as images. A design clip pasted into a
text field is blocked (it is megabytes of text). Nothing pastes onto the sheet while a dialog is
open (the Photo Editor is one), images included. The Paste buttons use `navigator.clipboard.read()`
and take the same path (text first, else an `image/*` type via `addFiles`); "Nothing to paste."
when neither is there; a refused read says "Paste was not allowed. Use Ctrl+V."

Shortcuts list: `Ctrl+C` Copy, `Ctrl+X` Cut, `Ctrl+V` Paste designs or an image.

- [ ] e2e `tests/e2e/clipboard.spec.ts` (Chromium, clipboard permissions granted):
  1. Copy an edited design (Edges round 40) and a vector page; new sheet; paste: two designs,
     same sizes and angle, recipe intact, vector source kept; reload keeps them.
  2. Two browser contexts (separate storage, like two browsers): copy in A, paste in B gives the
     same designs and print sizes.
  3. Paste twice in the same sheet: the second group lands in free space, no overlap
     (`preflight` reports none).
  4. Cut removes only after the write: designs gone, one undo brings them back; locked designs
     are kept by cut, like Delete, and not copied. The test holds the write pending (an init
     script delays `clipboard.write`), changes the selection meanwhile, and asserts that exactly
     the designs cut at the key press are removed.
  5. A plain image on the clipboard still pastes as an image; ordinary text does nothing.
  6. Damaged clip (marker + bad base64) shows the error toast and changes nothing.
  7. Phone size: Copy from the More menu and Paste from the More sheet.
  8. A row of 5 copies (row selected) pastes as a row of 5.
  9. A write that fails with the picture shows "Copy without picture"; no second write runs
     until it is clicked, and that write has text only (clipboard.write wrapped by an init
     script that rejects calls carrying image/png).
  10. Paste with the Photo Editor open does nothing to the sheet.
- [ ] Engines: `tests/e2e/clipboard-engines.spec.ts` runs in Chromium, Firefox and WebKit
  (new Playwright projects `firefox` and `webkit`, matched to this spec only, served; CI installs
  the two engines; the repo is public, so minutes are free). It pastes a clip made by Chromium
  through a dispatched `paste` event with a `DataTransfer` (no permission needed) and checks the
  designs, and in Firefox also copies with a real key press and pastes it back. That copy needs a
  system clipboard: it must pass once in CI's headless Linux; if it cannot, that one step is
  local only, behind a `test.skip` that says why, and the paste parts stay in CI.
- [ ] Mutation check: drop the text-first branch, then the "delete after write" order; tests fail.

### Task 4: sheet switcher

**Files:** create `src/editor/sheet-switcher.ts`; modify `index.html` (button in the top bar,
`#new-sheet` and `#recent-sheets` buttons removed from File), `src/main.ts`, `src/editor/menu.ts`
(optional `detail` text and `current` flag on `MenuItem`), `src/styles.css`, tests using
`#new-sheet` / `#recent-sheets` (a `newSheet(page)` / `openAllSheets(page)` helper in
`tests/e2e/helpers.ts`).

Button `#sheet-switcher`: the open sheet's name and a chevron, truncated with an ellipsis (fits
the 390 px phone bar and the 1000 px bar). Name: the name the user gave it, else the default
`recent.ts` gives (`defaultName`), worked out live, "New sheet" when empty. To keep a default
name from freezing at the first keep, recent headers gain `named?: boolean`: a brand-new entry
starts at `named: false` (and each keep works the default out again while it is false), a keep
preserves `named` from the entry it replaces and writes a missing field as `named: true`, and
`rename` writes `named: true`. A header with no `named` field was saved before this change, possibly renamed in
the Recent dialog, so it keeps its name (old default names stay frozen until the next rename,
which is harmless). A keep from a stale copy (a new entry) carries the readable old entry's
`name` and `named`. Unit tests in `recent.test.ts`: keep, add designs, keep again gives the new
default; rename, add, keep keeps the given name; a header written without `named` and named
"Ahmed order" keeps that name after two keeps, each with more designs; `readHeader` round-trips `named`;
a stale keep carries the name.

Menu (existing `menu.ts`, keyboard pattern unchanged):
- "New sheet" (runs `startNewSheet(true)`, unchanged behaviour: the open sheet is kept first);
- the open sheet, marked current, then the latest 8 other kept sheets, each with its film length
  as detail ("1.20 m"); a click runs `openRecentSheet(id, false)`;
- separator, "Rename…" (disabled for an empty sheet that was never kept), "All sheets…" (the
  existing Recent dialog: thumbnails, Delete, Open a copy).

Rename: a small dialog with one field (max 120). A sheet never kept is kept first (`fileCurrent`)
then renamed (`recent.rename`); the button label updates at once. `renderRecentStart` and the
label refresh after every switch, rename and delete.

- [ ] e2e `tests/e2e/sheet-switcher.spec.ts`: name shows the default then the rename and survives
  reload; New sheet keeps the old one and the menu lists both with lengths; one click switches
  back with designs intact; switching never loses an edit made just before; Rename on a never
  kept sheet keeps it; empty sheet shows "New sheet" and Rename disabled; phone 390 px: the button
  fits beside the logo and the menu opens.
- [ ] Existing specs moved to the helpers and green: recent, action-bar (File menu list at
  1000 px), persistence, phone-shell (File group list), vector, file-types.

## Review focus

1. A huge clip (near 64 MB) on a slow machine: copy shows the busy line and does not freeze the
   page twice (encode once). Measure the time at 64 MB in Chromium and note it here.
2. Pasting into a sheet with another width or the other layout: designs keep their print size and
   are moved inside, never stretched (test in task 2).
3. Two tabs: switching in one tab while the other autosaves never loses either sheet (the
   existing `fileCurrent` stale check; covered by the recent spec, rerun).
4. A clip from a newer PrintSheet: says reload to update, adds nothing (task 1 test).
5. Copy with nothing selected, or with the Photo Editor open: nothing happens, no toast.

Recent sheets keeps the latest 100 (`RECENT_LIMIT`); the oldest is removed with a toast. With a
switcher, sheets feel permanent: the limit stays, and the toast already names it.

## Measurements (filled in after the build)

- Copy and paste time at ~64 MB in Chromium, and the largest clip each engine took:
- Bundle growth:

### Cross-browser matrix

Automated: Chromium, Firefox and WebKit paste (and Firefox copy) in `clipboard-engines.spec.ts`.
Manual, for Dhia (real devices; Playwright's WebKit is not Safari's clipboard). The cap
`MAX_CLIP_BYTES` is set from this table:

| Copy in | Paste in | Result | Largest clip |
|---|---|---|---|
| Chrome | Safari (Mac) | | |
| Safari (Mac) | Chrome | | |
| Firefox | Chrome | | |
| iPhone Safari | iPhone Safari | | |
| Mac Safari | iPhone (Universal Clipboard) | | |
| Chrome, one design | WhatsApp Web, Word | | |

Known limit: an app that prefers text over a picture gets the text block; a copy of several
designs carries no picture at all. No other clipboard type crosses browsers.
