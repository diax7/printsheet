# Gang sheet builders: quantity, size presets, reorders (2026-12-14)

Desk research from vendor docs, shop help pages and app-store listings. No end-user forum
complaints were found, so the "complaints" are from shop troubleshooting pages and merchant
reviews. Not checked hands-on.

## Quantity per design

- **Most common, and the best:** one row per design in a list, with width and height, a minus and
  plus stepper with a typed count, and a DPI badge, then one button that packs everything. Seen in
  Drip Auto Build, the builders on Artiszen, Fresh Prints and Total Print Hub, and the free tools
  Deshkit and DTFBuild ([Drip](https://docs.dripapps.com/drip-sheets/for-customers/how-auto-build-works),
  [Deshkit](https://deshkit.com/gang-sheet-maker/), [DTFBuild](https://dtfbuild.com/)).
- **Manual canvas:** copies are separate objects, added with "Add Quantity" or Duplicate (Kixxl,
  DTF Now). Fresh Prints separates Quantity from Duplicate, which makes an independent, editable
  copy ([guide](https://keepingyoufresh.com/guide)).
- **Same image at two sizes:** a second row, by duplicating it or with "Add another size".
- **Caps:** Drip allows 6,000 copies; Total Print Hub allows 5,000.
- **Pitfalls:** copies dropped silently when they do not fit; two quantities that multiply (copies
  times sheets); duplicates pasted with no gap; turns during packing, which surprise people.

**PrintSheet (item 4):**
- One row per print with minus, the number and plus.
- Copies go into free space keeping the cutting gap, and Arrange packs them.
- Nothing is dropped silently: a copy that fits nowhere is placed and flagged.
- A different size gets its own row.
- Turning stays a checkbox.

## Size presets (input for item 5)

- **Drip:** a row of preset buttons above the size fields. A click sets one side and keeps the
  proportions; a preset the pixels cannot fill reverts to Custom
  ([docs](https://docs.dripapps.com/drip-sheets/for-customers/upload-images-by-size-adjust-the-size-of-design-and-ratio)).
- **Antigro:** Adult, Youth, Infant, Pocket and XL.
- **Kixxl:** sets the longer side, the width or the height.
- **User-saved presets:** not seen anywhere. Every preset was set by the shop.
- **Size charts that agree** ([Punch](https://punchtransfers.com/blogs/tips-tricks/dtf-transfer-size-guide),
  [DTF Print Center](https://dtfprintcenter.com/pages/transfer-size-chart)), as widths in cm:

  | Preset | Width |
  | --- | --- |
  | Adult front | 28 |
  | Adult back | 30 |
  | Youth | 22 |
  | Toddler | 14 |
  | Left chest / pocket | 9 |
  | Sleeve | 7.5 |
  | Hat | 11 wide, at most 6 tall |
  | Neck label | 6 |

- **Recommended:** apply to the width with proportions kept, but use the height when a cap such as
  the hat's is passed. Keep the fields editable, so typing switches the preset to Custom.
- **The 58 cm trap:** two 28 cm fronts fit across only if the gap and the margins total 2 cm or
  less. An "N across" hint helps
  ([DTF-King](https://www.dtf-king.de/en/blog/gang-sheet-building-for-true-kings)).

## Reorders and recent sheets (input for item 5)

- **Shop builders:** saved sheets and reorders need an account (Drip "Previously Ordered", Ninja,
  Kixxl).
- **With no account:** Fresh Prints autosaves on the device and greets you with "Welcome back".
  Gangio keeps guest saves in the browser and can rename and duplicate them.
- **Top complaint:** "my designs are gone", usually from not being signed in
  ([DTF Now](https://dtfnow.co.uk/blogs/guides-tips-tricks/gang-sheet-builder-troubleshooting-common-problems)).
- **Recommended for a client-only tool:**
  - autosave (PrintSheet already has it);
  - a Recent list with a thumbnail, name, size and print count, and Open, Duplicate and Delete;
  - reorder as an editable duplicate;
  - the project file as the backup that works across devices;
  - a plain note that clearing browser data deletes the recent sheets.
