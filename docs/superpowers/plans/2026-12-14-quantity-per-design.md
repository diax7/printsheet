# Quantity per Design Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The design list shows one row per artwork with an "x N" counter (minus, the number to
type, plus). Changing N adds or removes copies on the sheet, and Arrange packs them.

**Architecture:** No new saved data. A sheet still holds one `Design` per placed copy. The list
works out the groups each time it draws: copies of the same image at the same size and flips
share a row. The counter adds copies with the existing `placeCopies` and removes the newest
unlocked ones. Old sheets and saved files work unchanged. Nothing collides with the Photo
Editor's planned saved-data v4.

**Tech Stack:** TypeScript, Fabric 7 (canvas, untouched here), vitest, Playwright, oxlint,
oxfmt.

**Spec:** roadmap item 4 in `docs/superpowers/plans/2026-11-18-roadmap.md`: "A 'x N' counter
with + and - on each design row; Arrange packs them." The owner kept the roadmap order on
2026-12-14.

## Decisions (each one shown on the plan page so the owner can veto it)

1. **Rows group copies.** Copies share a row when they have the same image (`assetId`), the
   same width and height (rounded to 0.01 mm) and the same flips. Angle is left out because
   Arrange turns copies by quarter turns, and a turned copy prints the same. Name and lock are
   left out too. A copy resized on its own gets its own row, because it is a different print. A
   sheet with 30 copies of one logo, which shows 30 rows today, shows one row "x 30".
2. **The row** shows a thumbnail, the name, the size and file badge, the counter, and the
   warning flag. Rows go top of the stack first, as today, ordered by each group's topmost copy.
3. **Clicking a row selects every copy** in it. Ctrl or Shift + click adds or removes the whole
   group. On a phone, the row's box ticks the whole group, and a group with only some copies
   chosen shows a part-filled box. Clicking one copy on the sheet still selects only that copy,
   and its row is shown part-selected.
4. **Plus** adds one copy in the first free spot, keeping the cutting gap (`placeCopies`). If no
   spot fits, the existing fallback applies: below everything, or on the next sheet, with a
   warning. The design limit (`roomForDesigns`) still applies.
5. **Minus** removes the newest unlocked copy that is not selected, then selected ones. It never
   removes a locked copy and never takes a row below 1. At 1 the button is disabled; Delete
   removes the design. When only locked copies are left above 1, pressing minus says "Locked
   copies were kept. Unlock them to lower the quantity."
6. **Typing N** sets the quantity directly; one change adds at most 500 (`MAX_QUANTITY`), and the
   total is limited only by the design limit. Above the current count, copies are added as for
   plus. Below it, copies go as for minus. If locked copies stop it, it goes as low as it can and
   says "Locked copies were kept. Unlock them to lower the quantity."
7. **Undo.** Taps on one row within 600 ms form one undo step (`mergeKey: quantity:<key>`), so
   ten quick taps undo in one go.
8. **Selection after a change.** If every copy of a row of two or more was selected (its row was
   tapped), new copies join the selection. Otherwise the selection stays as it was, so the right
   panel does not jump.
9. **Right panel for a whole row** (the selection is exactly the copies of one row, two or more).
   The several-designs panel shows the print first: the preview, size and DPI, every copy's
   warnings, the name and size (applied to every copy, each keeping its own top-left corner),
   the quantity, and flips for all. Size and flips are disabled while any copy is locked
   ("Unlock all to change the size."). Below come the usual Align, Distribute, Arrange
   selection, Duplicate, Lock all and Delete. A single design's panel gets the quantity control
   in place of today's Copies section.
10. **Replace, don't keep both.**
    - The Copies section in the right panel becomes the quantity control.
    - The action bar's "Add copies…" becomes "Quantity…", a dialog with the current number.
    - `addCopies` and `copies-dialog.ts` are removed.
    - `MAX_COPIES` is removed; `MAX_QUANTITY` in `src/model/groups.ts` caps one change.
    - Duplicate (Ctrl+D) stays. A duplicate at the same size joins the row.
11. **Counts.** The badge beside "Designs" counts rows. The film summary says "3 designs, 42
    prints" when the two numbers differ, and "3 designs" when they are equal. "Need attention"
    and "with warnings" count rows.
12. **Accessibility.** An option in a listbox cannot hold buttons, and today's phone tick box
    already breaks that rule. The list becomes a plain list. Each row holds a button that selects
    the row's copies (labelled, for example, "Logo, 20 copies, selected"), the counter (`role="group"`, label "Quantity of Logo"), and the phone box. Arrow
    up and down still move between rows' select buttons. On a focused row, + and - (without
    Ctrl) change the quantity; Ctrl + and - still zoom.
13. **Phone first (820 px and narrower).** The counter goes on its own line under the name,
    right-aligned. Minus and plus are 44 × 44 px and the number field is 56 px wide. At 390 px
    there is no sideways scroll.

## Global Constraints

- No new saved field and no project-file version change. `validate.ts` and `project-file.ts`
  are untouched.
- No network, no eval, CSP unchanged. No new dependency.
- Absolute imports `@/`. oxlint `--deny-warnings`, oxfmt, `tsc --noEmit` clean.
- Copy rules: plain words, no em dashes, no explainer lines that restate the screen.
- Commits on `build/v1` contain only this feature's files. The Photo Editor plan, the research
  docs and the roadmap edit are uncommitted and stay out. The release is made from committed
  files only (`git checkout build/v1 -- .` on `release` copies the committed tree, never the
  working folder).

## Review Focus

1. **Arrange with quarter turns:** after Arrange (plain and Smart) with turns allowed, the row
   still says x N. Tested in Task 1.
2. **Minus with locked copies:** a row of 5 with 3 locked goes down to 3 and no further, and
   locked copies never move or vanish. Tested in Task 1 and in e2e.
3. **Float sizes:** copies resized together through the panel stay one row (equal after
   rounding), and a 0.02 mm difference splits them. Tested in Task 1.
4. **Clicking + inside a row does not also select the row,** and Space or Enter on a counter
   button does not trigger the row's keyboard select. Tested in e2e (Task 4).
5. **Old saved sheets with many copies** open as grouped rows with no migration. The persistence
   e2e reloads a sheet with copies.

---

### Task 1: Groups and set quantity (model)

**Files:**
- Create: `src/model/groups.ts`
- Modify: `src/model/arrange.ts` (`MAX_COPIES` removed; `placeCopies` clamps with `MAX_QUANTITY`)
- Test: `tests/unit/groups.test.ts`

**Interfaces:**
- Produces:
  - `MAX_QUANTITY = 500`
  - `groupKey(d: Design): string`, built from `assetId`, `Math.round(widthMm*100)`, `Math.round(heightMm*100)`, `flipX`, `flipY`
  - `interface DesignGroup { key: string; ids: string[] /* stack order, bottom first */; top: Design /* topmost copy */ }`
  - `groupDesigns(designs: readonly Design[]): DesignGroup[]`, topmost group first
  - `setQuantity(sheet: Sheet, key: string, target: number, newId: () => string): { sheet: Sheet; newIds: string[]; count: number }`, where `count` is the quantity reached

- [ ] **Step 1: Write the failing tests** (`tests/unit/groups.test.ts`)
  - `groups copies of one image at one size and flips; angle does not split a group`
  - `a different size or a flip makes its own group; 0.004 mm apart is the same size, 0.02 mm is not`
  - `groups come topmost first, by each group's topmost copy`
  - `raising the quantity adds unlocked copies that keep the cutting gap` (no two footprints
    closer than `gapMm`; `count === target`)
  - `lowering removes the newest unlocked copies and never a locked one` (5 copies with 3 locked,
    target 1 gives `count === 3`, and the locked ids are unchanged)
  - `the quantity never goes below 1 or above MAX_QUANTITY, nor past the design limit`
  - `rows survive Arrange with quarter turns` (`autoArrange(..., { allowRotate: true })` and
    `smartArrange` on a group of 12: same keys, same counts)
- [ ] **Step 2:** `npx vitest run tests/unit/groups.test.ts` fails: module not found.
- [ ] **Step 3:** Implement `src/model/groups.ts`. Raising calls `placeCopies(sheet, group.top.id, n, newId)`. Lowering removes ids from the top of `ids`, skipping locked ones. Room comes from `roomForDesigns`.
- [ ] **Step 4:** Run the tests again; they pass. `npx vitest run tests/unit/arrange.test.ts` still passes.
- [ ] **Step 5:** Commit `Group copies of one design and set their quantity`.

### Task 2: Quantity action and undo merging

**Files:**
- Modify: `src/editor/actions.ts` (replace `addCopies` with `changeQuantity`)
- Test: `tests/unit/actions.test.ts`

**Interfaces:**
- Consumes: `setQuantity`, `groupDesigns`, `MAX_QUANTITY` (Task 1)
- Produces: `changeQuantity(store: Store, key: string, target: number): boolean`, which
  - returns false and shows a toast for a value that is not a whole number from 1 to `MAX_QUANTITY` (or the current count when that is higher);
  - shows the design-limit toast when it is out of room;
  - shows the locked-copies toast when it is stopped short;
  - commits with `mergeKey: \`quantity:${key}\``;
  - applies the selection rule (Decision 8).

- [ ] **Step 1: Failing tests:**
  - `three quick quantity changes undo in one step`
  - `new copies join the selection only when the whole group was selected`
  - `a typed 0, 1.5 or 501 is refused with no change`
- [ ] **Step 2:** Run; they fail.
- [ ] **Step 3:** Implement. Remove `addCopies` and its imports.
- [ ] **Step 4:** Run `npx vitest run`; everything passes.
- [ ] **Step 5:** Commit `Change a design's quantity in one undo step`.

### Task 3: Quantity control and dialog

**Files:**
- Create: `src/editor/quantity.ts`, `src/editor/quantity-dialog.ts`
- Delete: `src/editor/copies-dialog.ts`
- Modify: `src/editor/action-bar.ts` (menu item "Quantity…"), `index.html` (dialog id
  `quantity-dialog` replaces `copies-dialog`), `src/styles.css` (`.qty` styles, phone sizes)

**Interfaces:**
- Produces:
  - `quantityControl(store: Store, group: DesignGroup, idPrefix: string): HTMLElement`: the minus button, a number input (`inputmode="numeric"`, label "Quantity of <name>", commits on change or Enter, puts the real count back on Escape or invalid input), and the plus button. Disabled states follow Decision 5.
  - `openQuantityDialog(store: Store, designId: string): void`

- [ ] **Step 1:** Write the control and dialog. Clicks inside `.qty` stop propagation, so the row does not also select.
- [ ] **Step 2:** `npm run typecheck && npm run lint` are clean.
- [ ] **Step 3:** Commit `Add the quantity control and dialog`.

### Task 4: Grouped design list

**Files:**
- Modify: `src/editor/panel.ts`, `src/editor/phone-shell.ts` (group ticks, part-filled box),
  `index.html` (`role="list"`, no `aria-multiselectable`), `src/styles.css`
- Test: `tests/e2e/quantity.spec.ts`

**Interfaces:**
- Consumes: `groupDesigns`, `quantityControl`
- Row DOM:
  - `li.design-item[data-id=<top id>][data-key=<group key>]`, with classes `selected` and `partial`;
  - inside it, `button.design-pick[aria-pressed]` and `.qty`.

- [ ] **Step 1: Failing e2e** (`tests/e2e/quantity.spec.ts`)
  - `plus twice makes one row x 3 with three copies on the sheet and no warnings; one undo goes back to x 1`
  - `typing 20 then Arrange with quarter turns keeps one row x 20`
  - `clicking plus does not change the selection; clicking the row selects all copies`
  - `minus stops at the locked copies and says why`
  - `on a phone at 390 px, minus and plus are at least 44 px, the page has no sideways scroll, and the Designs sheet changes the quantity`
  - `a sheet with copies reloads as one row with its count`
- [ ] **Step 2:** `npm run e2e -- quantity.spec.ts` fails.
- [ ] **Step 3:** Implement the rows (Decisions 2, 3, 11, 12 and 13) and the phone group ticks.
- [ ] **Step 4:** The quantity spec passes.
- [ ] **Step 5:** Commit `Show one row per design with its quantity`.

### Task 5: Group panel and updated tests

**Files:**
- Modify: `src/editor/inspector.ts` (`renderGroup`, quantity in `renderSingle`, `copiesSection` removed), `src/editor/phone-bar.ts` (titles say quantity)
- Modify tests that used `#insp-copies` / "Add copies" or counted copies as rows: `tests/e2e/editor.spec.ts` (262 to 273), `tests/e2e/stress.spec.ts` (93 to 98), `tests/e2e/arrange.spec.ts` (`ells`), and any other spec the full run shows counting copies of one image as rows

- [ ] **Step 1: Failing e2e** (in `quantity.spec.ts`): `a whole group's width typed in the panel resizes every copy and keeps one row`
- [ ] **Step 2:** Implement `renderGroup` (Decision 9). It is chosen when the selection equals one group's `ids` and the group has more than one copy.
- [ ] **Step 3:** Update the listed specs to the quantity field. `editor.spec` checks 30 copies in the state and one row x 30. `stress.spec` sets 400 and checks 400 designs in the state.
- [ ] **Step 4:** Run everything: `npm test && npm run typecheck && npm run lint && npm run format:check && npm run e2e`. All green, zero warnings.
- [ ] **Step 5:** Commit `Edit all copies of a design together`.

### Task 6: Check, review, release

- [ ] Run Docker Linux 2-core (`mcr.microsoft.com/playwright:v1.65.1-noble --cpus=2`) for
  `quantity.spec`, `editor.spec` and `phone-shell.spec`, where past races only showed on CI.
- [ ] Check by hand on a 390 px and a 1280 px screenshot.
- [ ] CTO code review; fix until GO (score ≥ 90, no blocker).
- [ ] Release: `release` takes the committed `build/v1` tree, then push `release:main`, then
  check CI and Vercel, then run the live check once with `--workers=1`.

## Coverage

| Spec point | Task |
| --- | --- |
| "x N" counter on each row | 3, 4 |
| + and - | 1, 2, 3 |
| Arrange packs them | 1 (test), 4 (e2e) |
| Phone | 3, 4 |

## Revision 2 (CTO plan review 84, NO-GO; every finding folded in)

| Finding | Change |
| --- | --- |
| M1 tests to update | Also: editor.spec corners and "shows its row" (15 distinct rows, Arrange, then a canvas click), export.spec cross-check sheet, arrange.spec "Arrange selection" (Shift + canvas click), action-bar.spec and phone-shell.spec ("Quantity…"), perf and validate unit tests, README. New helper `clickDesign` picks one copy on the sheet. |
| M2 focus lost after plus | Rows are found by `data-key` (stays through plus and minus); the focused control (`data-part`: pick, check, qty-less, qty-input, qty-more) gets focus back. e2e: Space twice on plus gives x 3 with plus still focused. |
| M3 minus deletes the selected copy | `setQuantity(..., selected)` removes unselected copies first, newest first, then selected ones. Unit and e2e tests. |
| M4 stale panel | The panel's render key holds the counts of the rows that have a selected copy, and whether the sheet is full. e2e: one copy picked, plus on the row, panel shows 2. |
| M5 lock rules | Size and flips are disabled while any copy is locked ("Unlock all to change the size."); the name stays editable; the size is worked out once from the top copy and the same value goes to every copy. |
| m1 third panel mode | Dropped. The several-designs panel gains the print's sections (summary, name and size, quantity, flips) when the selection is exactly one row (`wholeGroup`), and keeps Align, Distribute, Arrange selection, Duplicate, Lock all, Delete. |
| m2 phone and menu route | The several-designs More menu offers "Quantity…" for one whole row; the phone's entry reads "Size, quantity and more…" and its sheet is titled with the design's name. |
| m3 disabled minus | Minus is enabled whenever the count is above 1; with only locked copies left it says "Locked copies were kept. Unlock them to lower the quantity." |
| m4 cap of 500 per row | `MAX_QUANTITY` caps what one change adds; the total is capped only by the design limit. `placeCopies` has no cap of its own (callers clamp), so there is no import cycle (m9). |
| m5 keys in the counter | The counter stops its clicks and keys from reaching the row, the list and the sheet. |
| m6 to m8 | Rows use `.selected` / `.partial`; a part-selected row is scrolled into view; Ctrl or Shift + click on a part-selected row adds the rest, on a fully selected row removes all; the phone box is set `indeterminate` from code. Warnings of every copy merge on the row, with "(n of N copies)" in the tooltip; the counts count rows. |
| m10 | Tests for the locked toast, the design-limit toast and "1 design, 3 prints". |
| n1 | The pick button is a plain button labelled "Logo, 20 copies, selected". |
| n2 | Arrow keys in the list no longer also nudge the selected designs. |
| n3, n4 | Accepted: a rare row split after "Move onto the sheet" on turned copies; both flips equal a half turn but stay separate rows. |
