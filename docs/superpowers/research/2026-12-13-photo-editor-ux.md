# Photo Editor UX research for PrintSheet (2026-12-13)

Input for the Photo Editor screen: one image from the sheet, opened full screen, with background
removal by colour, edge cleanup, erase/restore, crop/rotate, recolour, outline, adjust, 2x
upscale, filters, knockout, transparency fixer and the DTF halftone tool. Done replaces the design
on the sheet. No AI tools.

Owner's bar: "mature like Canva or Photoshop, but very simple. Zoom, before and after, easy to
edit, easy to get back. Flexible if I want, or the system does it for me." Phone and PC.

How to read this note:
- Each claim names the app and the source URL. Vendor help pages are the primary sources.
- **Inference** marks my own reasoning, not a source.
- **Indicative** marks third-party or AI-written pages; treat them as hints, not facts.
- Dates matter: Snapseed changed its UI in version 3.0 (June 2025, iOS first). Guides from 2018
  describe the old UI.
- Halftone views, presets and DTF numbers are already covered in
  `docs/superpowers/research/2026-12-13-dtf-halftone-tools.md`. This note only covers how the
  halftone tool sits inside the editor shell.
- Consistency target: the sheet editor shell from `docs/superpowers/plans/2026-11-19-editor-ux.md`
  (PC: grouped top bar, right panel, floating bar; phone at or below 820 px: top bar, bottom bar,
  non-modal bottom sheets at most about half the screen, pinch and pan by hand on pointer events).

---

## 1. Layout: where tools live, how options appear

### What the best apps do

- **Snapseed 3.0 (iOS, 2025):** three bottom tabs, Looks (presets), Faves (up to four pinned
  tools next to a permanent Auto button) and Tools (everything, grouped: Adjust and Correct,
  Retouch and Transform, Style, Creative). Undo, redo and the edit stack at the top; Export top
  right. https://9to5google.com/2025/06/12/snapseed-3-0-update-iphone/,
  https://www.popsci.com/diy/iphone-photo-editor-snapseed-update/,
  https://focusphotoschool.com/snapseed-tutorials/getting-started/snapseed-from-google-app-introduction/snapseed-3-0-navigating-the-new-user-interface/
- **Snapseed (pre-3.0 UI):** inside a tool, X (cancel) bottom left and a check (apply) bottom
  right; nothing is kept until the check. https://photzy.com/snapseed-the-perfect-tool-for-the-reluctant-post-processor/
  (undated guide to the old UI; not checked for 3.0).
- **Canva mobile:** the editor toolbar runs along the bottom and changes with the selection; swipe
  it left for more, then More.
  https://femaleswitch.app/startup-playbook-post/where-is-the-editor-toolbar-in-canva (Indicative,
  third-party, says it was checked against Canva help in Oct 2026). On a selected photo the bar
  shows Filter, Adjust and Image Tools as separate entries, per
  https://www.irurueta.com/ui-ux/canva/photos-and-image-editing.html (Indicative, AI-assisted page).
- **Canva desktop:** Edit opens a side panel (Adjust, Filters, Shadows, Tools) while the photo
  stays on the canvas and previews every change in place.
  https://www.canva.com/help/image-settings/ ; layout figure in
  https://www.irurueta.com/ui-ux/canva/photos-and-image-editing.html (Indicative, the page says it
  is AI-assisted).
- **Photoshop on iPhone (2025):** opens with only five bottom buttons (Layer properties, Select
  area, Retouch, Paint, Size); the rest is tucked behind them. Tools with options show a small
  slider icon to open size and opacity. https://creativepro.com/first-look-photoshop-for-iphone/,
  https://www.wired.com/story/everything-you-can-do-in-the-photoshop-mobile-app/
- **Photoshop on the web:** left toolbar of groups (Size and position, Adjust, Select, Retouch,
  Quick actions, Effects, Paint), header with undo/redo and zoom, a movable Contextual Task Bar
  that offers next steps. https://helpx.adobe.com/photoshop/web/get-set-up/learn-the-basics/workspace-overview.html
- **Lightroom web:** one edit panel at a time, each with a letter key (C crop, E adjust, Shift+P
  presets, H healing), P hides the sidebar.
  https://helpx.adobe.com/lightroom/web/get-set-up/preferences-and-settings/keyboard-shortcuts.html
- **Pixelmator Pro / Photomator:** one tool pane at a time; Reset and the compare button at the
  bottom of the pane; the adjustments list can be trimmed to the ones you use.
  https://support.pixelmator.com/photomator-user-guide/color-adjustments/about-color-adjustments.md,
  https://support.apple.com/guide/pixelmator-pro/see-a-before-and-after-comparison-lo3l5qel6ppp/mac
- **remove.bg (2025 redesign):** moved commands from a right panel to tabs along the top (Cutout,
  Background, Effects, Adjust, Design). https://www.remove.bg/b/fresh-design-advanced-features
- **Fotor web:** main tools in a left rail, tool-specific settings on the right.
  https://mspoweruser.com/fotor-review/
- **PicsArt (design case study):** the redesign defined three levels of hierarchy, each with a
  distinct way to finish, and unified patterns across tools; editor completion went from 50% to
  81% (company-reported). https://www.alexcuthbert.design/picsart-editor.html
- **Ultralight (usability thesis):** sudden layout changes between tools confused 5 of 10
  participants; for brush tools the image was given the whole main area and controls moved to the
  edges. https://aaltodoc.aalto.fi/handle/123456789/31358
- **AirBrush redesign:** maximised the photo area (+19%) and kept navigation (top) apart from
  editing (bottom). https://www.fuyenh.com/design-work/ab-app-redesign

Consensus: one tool open at a time; the photo stays visible and large while options are open;
phone tools in a bottom strip, options in a panel above it; PC tools in a rail, options in a side
panel; every tool ends with an explicit Cancel or Apply.

### Recommendation for PrintSheet

- **Phone:** top bar `X | Undo Redo History | Compare | Done`, one row. Below the photo, one
  horizontal tool strip (icon plus short label, 44 px or more, in the place of the sheet editor's
  bottom bar), scrollable, with the last visible item cut in half so people see there is more. A
  tapped tool replaces the strip with its own sheet (title, options, X and check), using the
  existing `bottom-sheet.ts` and its cap (`max-height: 50dvh` in `src/styles.css`); slider tools
  should fit in well under that so the photo stays large. One level
  only: no tool opens a second menu of tools. **Inference:** a flat strip of about 12 tools is
  simpler than group buttons that open lists, because each tool is then one tap away, as in Canva
  mobile.
- **PC:** same top bar wording. A left rail of tools (icon plus label), the open tool's options in
  the right panel (the sheet editor already uses the right side for the selection's properties),
  the photo in the middle. Optional: hide the rail with a key, as Lightroom web does with P.
- **Every tool ends the same way:** Apply (check) or Cancel (X), plus Reset inside the tool.
  Leaving a tool by tapping another one applies it (Canva saves on click elsewhere,
  https://www.canva.com/help/image-settings/). **Inference:** auto-apply on switch avoids a "save
  changes?" dialog in the middle of work; Undo covers a mistake.

---

## 2. Auto first, refine second

### What the best apps do

- **Snapseed 3.0:** Auto sits permanently in the Faves tab. Looks are one tap with no settings;
  styles under Tools have their own options.
  https://www.popsci.com/diy/iphone-photo-editor-snapseed-update/
- **Lightroom mobile:** an Auto button at the left of the edit panel sets eight sliders; presets
  show as thumbnails rendered from your photo; tap the applied preset again to get an Amount
  slider. https://helpx.adobe.com/lightroom/mobile/work-with-presets/apply-presets.html,
  https://helpx.adobe.com/id_id/lightroom-cc/using/edit-photos-mobile-ios.html
- **Canva:** Auto-adjust, then you can still change the intensity; Reset adjustment removes it.
  Filters: pick one, then an Intensity slider. https://www.canva.com/help/image-settings/
- **Photoshop Express:** Auto-Enhance can switch on when a photo opens; Looks with an intensity
  slider. https://helpx.adobe.com/photoshop-express/mobile/introduction/get-started-ios.html.
  A reviewer found many Looks too harsh at full strength and lowered them almost every time.
  https://iphonephotographyschool.com/photoshop-express/ (2018, old UI)
- **Adobe Express:** on mobile, select the image, tap Remove background; the same place then
  offers Restore background, a one-tap way back.
  https://helpx.adobe.com/express/mobile/image-creation-and-editing/edit-images/remove-background-images.html.
  On the web, preset filters plus an Enhancements menu of sliders (contrast, brightness,
  saturation, warmth, sharpening). https://www.adobe.com/express/feature/image/editor (product page).
- **Photoroom Edit Cutout:** Assisted mode (tap an area, the app picks it by colour and content)
  or Manual (paint with a brush size).
  https://help.photoroom.com/en/articles/13743688-how-to-use-edit-cutout
- **Photomator:** the adjustments list can be customised; hidden ones stay reachable through
  "Show All Adjustments". https://support.pixelmator.com/photomator-user-guide/color-adjustments/about-color-adjustments.md
- **DTF tools:** DTFForge reads the background colour from the four corners by default ("Auto"),
  with White, Black, Eyedropper or a code as overrides; tolerance 8% by default; "Remove
  background" (edges only) vs "Remove everywhere". https://dtfforge.com/en/online-guide.
  Antigro's gang sheet editor offers Remove Solid Color or All Solid Colors, then colour knockout
  with a tolerance slider and halftone with live preview, and an Original tab to compare.
  https://gangsheetbuilder.com/new-gang-sheet-builder-features-specialty-films-support-and-halftoning/
  Halftone Engine (Apparel FX) shows a plain-language "What we did" list (from the halftone note).

### Recommendation for PrintSheet

- **Each tool opens already doing the likely thing**, with its result live: Background opens with
  the corner colour picked and "from edges" chosen; Outline opens with a white border of a sensible
  width; Halftone opens on the preset matching the shirt colour. The user only touches a control
  when the result is wrong. (Pattern from Snapseed Tonal Contrast, which applies a default on open,
  http://www.smartphonephotographytraining.com/composition/snapseed-sharpening, and DTFForge's
  Auto background.)
- **Presets as thumbnails rendered from the user's own image** for Filters, Halftone and Outline
  (Lightroom). Tap the chosen thumbnail again for its strength or details.
- **Two layers of options per tool, no more:** the main 1 to 3 controls always shown; the rest
  under a "More options" row inside the same sheet or panel, which remembers whether it was open.
  **Inference**, following Photomator's "Show All" and the PicsArt three-level rule.
- **Proposed addition: a "Fix for print" button first in the tool strip** that runs the safe
  automatic fixes from the decided tools (background from corners, fringe cleanup,
  semi-transparent pixels), then shows a short "What we did" list with a switch per item so any
  one can be turned off. Not in the owner's decided list; **Inference** combining Snapseed Auto,
  the Apparel FX list and the owner's "or I can rely on the system".
- **Default strengths below 100%** where a full-strength effect looks harsh (filters, grunge).
  **Inference** from the PS Express review.
- **Batch question on the sheet, not in the editor.** Its behaviour is already decided in the
  roadmap (`docs/superpowers/plans/2026-11-18-roadmap.md`, item 6): "N images have a background.
  Remove it?", each image's own colour removed from the edges inward, one undo, images with a
  picture or gradient background listed as not removed with a way to open them in the Photo
  Editor. UX additions on top of that: show "Removing 2 of 3" while it runs (NN/g counts for
  batches, https://www.nngroup.com/articles/progress-indicators/), and an optional Review that
  shows before/after thumbnails so one image can be left out. Review: **Inference, proposed
  addition**.

---

## 3. Before and after

### What the best apps do

- **Snapseed:** tap and hold inside any tool or on the photo to see the before; "Compare in one
  click". https://support.google.com/snapseed/answer/6155517?hl=en
- **Lightroom mobile:** select and hold the photo for before/after; a before icon also exists.
  https://helpx.adobe.com/lightroom/mobile/get-started/gesture-controls-in-lightroom-for-mobile.html
- **Lightroom web:** backslash `\` toggles original and edited.
  https://helpx.adobe.com/lightroom/web/get-set-up/preferences-and-settings/keyboard-shortcuts.html
- **Lightroom Classic:** `\` before only, Y side by side, Shift+Y split.
  https://helpx.adobe.com/lightroom-classic/desktop/introduction-to-lightroom-classic/keyboard-shortcuts.html
- **Pixelmator Pro:** click and hold the compare button to see the before; Option-click for a side
  by side with a draggable divider; Control-C enters split comparison.
  https://support.apple.com/guide/pixelmator-pro/see-a-before-and-after-comparison-lo3l5qel6ppp/mac,
  https://support.apple.com/guide/pixelmator-pro/keyboard-shortcuts-and-gestures-pix71a3304c4/mac
- **Canva brush:** "Show original image" while erasing or restoring.
  https://www.canva.com/learn/background-remover/ (2021)
- **remove.bg Restore:** removed parts show faintly so you can find what to bring back.
  https://www.linkedin.com/pulse/partial-background-removal-get-rid-people-products-objects-photos-7ck6f
  (Indicative, remove.bg's own post on LinkedIn).
- **DTFForge:** "Preview background (never in the file)": checkerboard, white, black or any colour;
  halftone preview on the shirt colour. https://dtfforge.com/en/online-guide
- **DTF halftone tools** (from the halftone research note): ActionSeps DTX Live has a split view
  and ToneSmith a before/after drag view, next to original, separation and mask views.
- **Research (not photo editors, and the studies disagree, so applying them is Inference):** a
  CHI 2026 study on immersive video ranked the slide techniques first and toggle last for
  preference, though toggle was best for fine local differences and people wanted to switch
  between methods (https://arxiv.org/html/2602.19048v1). A map study found swipe performed poorly
  (https://doi.org/10.1145/2702123.2702130). A clinical study found flicker (alternating) beat
  static side by side for spotting change in under-45s
  (https://www.ingentaconnect.com/content/wk/iop/2020/00000036/00000003/art00026). The case for
  hold-to-compare as the default rests on the apps (Snapseed, Lightroom, Pixelmator), not on these
  studies.

### Recommendation for PrintSheet

- **Default, phone and PC: press and hold Compare** (a button in the top bar) shows the before;
  release shows the after. On phone also press and hold on the photo, but only when no brush,
  eyedropper or crop is active (see the gesture rules in section 10).
- **PC extra:** `\` toggles before/after (Lightroom). A Split view (draggable divider) is an
  option in the Compare button's menu, for slider tools only. **Inference:** split helps judge
  halftone and adjust, but not crop, rotate or upscale, where the two halves no longer line up.
- **Split on phone: owner's call.** The DTF halftone tools offer split, which argues for it in
  the Halftone tool at least; against it, on a 390 px screen each half is small and the divider
  competes with one-finger pan. My suggestion: offer Split in the Compare menu on phone too, off
  by default. **Inference.**
- **"Before" means the image as it was when the editor opened**, drawn in the same box. If the
  crop or rotation changed, hold shows the whole original fitted to the box and Split is
  disabled. **Inference.**
- **Always on a chosen preview background:** checkerboard, white, black or the shirt colour,
  one tap in the Compare menu, remembered per sheet. On transparent DTF art, "before and after"
  on a white page hides exactly what matters (white fringe, semi-transparent haze).
- **Compare to any step:** tapping a step in the History list shows the image at that step
  (Snapseed stack behaviour). See section 5.

---

## 4. Zoom and pan

### What the best apps do

- **Snapseed:** pinch to zoom, two fingers to pan when zoomed.
  https://support.google.com/snapseed/answer/6155517?hl=en
- **Lightroom mobile:** double-tap zooms to 100% ("the most accurate view"), double-tap again to
  fit; tap once to hide all controls. https://www.adobe.com/learn/lightroom-cc/web/gesture-shortcuts-lightroom-mobile
- **Lightroom web:** Ctrl+= and Ctrl+- zoom, Shift+0 fit, Shift+1 actual size.
  https://helpx.adobe.com/lightroom/web/get-set-up/preferences-and-settings/keyboard-shortcuts.html
- **Pixelmator Pro:** Cmd+0 fit, Cmd+1 actual size, Z zoom tool, H hand tool.
  https://support.apple.com/guide/pixelmator-pro/keyboard-shortcuts-and-gestures-pix71a3304c4/mac
- **Photoshop on iPhone:** "Smart Scale" keeps the brush the same size on screen at any zoom, so
  you zoom in for detail instead of changing the brush size. https://creativepro.com/first-look-photoshop-for-iphone/
- **Loupes:** a magnifier above the finger while brushing (Photo Retouch,
  https://screensdesign.com/showcase/photo-retouch-erase-objects; BG Remover AI,
  https://carryso.com/work/bg-remover-ai; Photoroom-like build,
  https://medium.com/@ludwighenne/building-a-photoroom-like-background-remover-app-with-react-native-and-skia-%EF%B8%8F-540743c6ec0f).
  Alternatives discussed: offset crosshair above the finger, or a trace pad
  (https://ux.stackexchange.com/questions/74222/tracing-on-a-touch-screen-achieving-fat-finger-friendliness).
- **Complaint:** remove.bg's brush editor shrinks the image so much that precise work is
  "absurdly" hard (https://www.wingedteacher.com/en/6-amazing-sites-to-remove-background-of-image-online/,
  Indicative, a blog).
- I found no source for a minimap in consumer photo editors.

### Recommendation for PrintSheet

- **Same gestures as the sheet editor:** pinch zooms around the fingers and two fingers pan in
  every mode; one finger also pans when no brush, eyedropper or crop is active (section 10). On PC
  Ctrl+wheel zooms, Space+drag pans (already in `space-pan.ts`). Reuse `gesture-maths.ts`.
- **Zoom chip** in a corner of the photo: shows the percentage; tap for Fit, 100%, 200%. Double-tap
  the photo toggles Fit and 100% (Lightroom). PC keys Ctrl+0 Fit, Ctrl+1 100%, Ctrl+= and Ctrl+-.
  **Inference:** "100%" here means one image pixel per screen pixel, the honest view of edges.
- **Proposed addition, print-size view:** a toggle that shows the image at its real size on the sheet (cm), so the
  user judges fringe and dots as they will print. **Inference**, using what PrintSheet knows that
  standalone editors do not (the halftone note makes the same point).
- **No minimap.** The loupe during brushing and the zoom chip cover the need. **Inference.**
- **Brush stays the same size on screen when zooming** (Photoshop iPhone Smart Scale), with the
  size shown in image pixels in the sheet. **Inference** on the label.

---

## 5. Undo and getting back

### What the best apps do

- **Snapseed stack (non-destructive):** every applied tool is a step in "View edits"; tap a step
  to delete it, change its settings, or mask it; steps above it are hidden while you look at it.
  Order matters (Frames before Lens Blur blurs the frame).
  https://iphonephotographyschool.com/snapseed/ (2018, old UI),
  https://support.google.com/snapseed/answer/6155517?hl=en. In 3.0 the stack icon sits next to
  undo and redo at the top. https://www.popsci.com/diy/iphone-photo-editor-snapseed-update/
- **Lightroom mobile:** undo icon; hold it for redo; Reset at the end of the panel resets the
  whole photo; double-tap a slider thumb resets it; hold a tool to mute its edits for a moment;
  Versions are saved automatically on leaving edit.
  https://helpx.adobe.com/si/lightroom-cc/how-to/lightroom-mobile-adjustments.html,
  https://helpx.adobe.com/lightroom/mobile/get-started/gesture-controls-in-lightroom-for-mobile.html,
  https://www.adobe.com/learn/lightroom-cc/web/compare-photo-edits-lightroom-mobile
- **Photomator:** reset one adjustment, double-tap one slider to reset it, Reset for all.
  https://support.pixelmator.com/photomator-user-guide/color-adjustments/about-color-adjustments.md
- **Photoshop on the web:** History panel with Snapshot, Revert, Delete.
  https://helpx.adobe.com/photoshop/web/edit-images/retouch/access-history-panel.html
- **Procreate:** two-finger tap undo, three-finger tap redo, hold to rapid undo; a notice says
  which action was undone; 250 steps; undo history clears when you leave the canvas.
  https://help.procreate.com/procreate/handbook/interface-gestures/gestures,
  https://help.procreate.com/articles/tvicQm-undo-and-redo
- **Photoroom:** Edit Cutout never creates pixels, it only hides or reveals the original, so
  Restore can always bring back what Erase took.
  https://help.photoroom.com/en/articles/13743688-how-to-use-edit-cutout
- **Complaints:** Snapseed had no autosave and lost work on an accidental back; its three save
  options confused people (https://www.tryorbye.com/products/snapseed, Indicative, aggregated
  reviews). After the 3.0 redesign a reviewer said the undo "seems to have been forgotten"
  (https://www.appwereld.nl/app/snapseed/439438619/reviews/). PicsArt is "largely destructive...
  You get undo, not rewind" (https://litmustools.com/review/picsart/).

### Recommendation for PrintSheet

**Inference throughout, built from the sources above. The storage choice is a decision for the
owner (marked below).**

- **Keep the original and a recipe.** The edited design is the original image plus an ordered list
  of steps (tool and settings; brush strokes and cut masks stored as masks). Nothing is baked
  until export. Erase never destroys pixels, so Restore always works (Photoroom model).
- **Inside the editor, Undo and Redo step through that list** (each Apply is one step; each brush
  stroke is one step while the brush is open, so a slip costs one stroke). Undo and Redo stay in
  the top bar on phone and PC; Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y on PC; a short notice says what
  was undone ("Undid: Outline"), as Procreate does. Two-finger tap undo on phone as a bonus, never
  the only way.
- **History list** (a button next to Undo; on PC it can sit at the bottom of the right panel):
  every step by name, newest on top. Tap a step to preview the image at that step; each step has
  Edit (reopen its tool with its settings) and Remove. This is the Snapseed stack in plain words.
- **Reset in three sizes:** double-tap a slider resets that slider; Reset in a tool resets the
  tool; "Back to original" in the History list removes every step (one Undo brings them back).
- **Done and Cancel:** Done puts the result on the sheet as **one** step of the sheet's undo (as
  the roadmap already says), so Ctrl+Z on the sheet reverts the whole photo edit. Cancel with no changes just closes; with
  changes it asks "Discard 4 changes?" with Discard and Keep editing.
- **Reopen later and everything is still editable:** opening the editor on an edited design shows
  its History, so a step from yesterday can be changed or removed.
- **Autosave:** the sheet already autosaves to IndexedDB a moment after each change, images
  stored once each (`src/store/persist.ts`), and undo is a stack of snapshots
  (`src/store/history.ts`). The editor session (recipe and current tool) should join that
  autosave, so a reload, a crash or a phone call does not lose a half-finished edit.
- **Open engineering questions on "edit or remove any step":**
  - Crop, rotate and upscale change the geometry under later brush masks. Masks must be stored in
    original-image coordinates and pass through the geometry steps, or removing a crop would
    misplace later strokes.
  - Halftone must stay the last step: the halftone note says never to resize a halftoned bitmap,
    and that PrintSheet should store halftone as settings and draw it again at the placed size
    and export resolution. So Halftone is pinned to the top of the History list, and editing a
    step below it simply redraws the dots.
  - Some steps depend on earlier ones (a Recolour picked a colour that a later Adjust changed).
    Simplest rule: steps replay in order with their saved settings; no step "follows" another.
- **Owner decision:** keeping the original inside the project makes "back to original" possible
  forever, at the cost of storage (one extra image per edited design; the autosave already keeps
  images once each and drops unused ones). The alternative is baking on Done and keeping history
  only until the editor closes (the Procreate model). I recommend keeping the original plus the
  recipe, because "easy to get back" is the owner's main concern, and the halftone note already
  assumes settings are stored rather than a baked bitmap.

---

## 6. Feedback, speed, slow operations, low-end phones

### What the best apps do and what the guidelines say

- **NN/g response limits:** 0.1 s feels instant (direct manipulation); 1 s keeps the flow; past
  10 s people need a percent-done bar and a way to stop.
  https://www.nngroup.com/articles/response-times-3-important-limits/. Spinners for 2 to 10 s, a
  percent bar for 10 s or more, and counts for batches ("Updating 3 of 50"), with a Cancel.
  https://www.nngroup.com/articles/progress-indicators/
- **Lightroom mobile:** adaptive preset thumbnails take longer to appear because a mask must be
  computed first; the UI says so and waits.
  https://www.adobe.com/learn/lightroom-cc/web/use-presets-in-lightroom-mobile
- **Photomator:** markets fast zoom and scroll even in large images (vendor claim).
  https://www.pixelmator.com/photomator
- **Complaints:** PicsArt lag and crashes on heavier projects and on lower-end devices, with lost
  work (https://www.g2.com/products/picsart/reviews, App Store reviews at
  https://apps.apple.com/au/app/picsart-ai-photo-editor-video/id587366035?platform=ipad&see-all=reviews).
  A PicsArt reviewer asked that a heavy feature start in manual mode, not automatic, because it
  crashed older iPads (same App Store page). Photopea users lost hours to failed saves
  (https://au.trustpilot.com/review/photopea.com).
- **Browser limits:** iOS Safari would not draw a canvas above 16,777,216 pixels (4096 x 4096) and
  capped total canvas memory (384 MB on iOS 15), drawing blank canvases past it
  (https://pqina.nl/blog/canvas-area-exceeds-the-maximum-limit/,
  https://pqina.nl/blog/total-canvas-memory-use-exceeds-the-maximum-limit/). WebKit raised the iOS
  limit to 8192 x 8192 in March 2024 (https://bugs.webkit.org/show_bug.cgi?id=271002); **not
  verified** which iOS version shipped it.

### Recommendation for PrintSheet

- **Two resolutions:** sliders draw a screen-size preview (aim under 100 ms per change); the
  full-resolution result is made on Apply or Done. Heavy work (upscale, halftone at print size,
  "everywhere" colour removal) runs off the main thread so the screen never freezes.
  **Inference**; an engineering check is needed on which browsers support workers with canvas.
- **Feedback ladder (NN/g):** under 1 s nothing extra; 1 to 10 s a small spinner on the tool's
  Apply button with the tool name ("Upscaling..."); over 10 s a percent bar and Cancel. Batch:
  "2 of 3".
- **Big images:** before an upscale, check the result fits the phone's canvas limit; if not, say
  so in one line with the largest size that fits, instead of failing silently. **Inference**
  from the Safari limits; tiling is an engineering option.
- **Empty and error states:** a tool that finds nothing says it in one short line ("No
  semi-transparent pixels found", "No background colour at the edges"). Errors say what failed
  and keep the user's work. **Inference**, matching the owner's "errors only, no explanation
  text" rule from his other projects.
- **Low-end phones:** live preview drops to a lighter preview while a finger is moving and
  sharpens on release. **Inference.**

---

## 7. Brush tools and the eyedropper

### What the best apps do

- **Photoroom Edit Cutout:** Erase and Restore modes; Assisted (tap an area) or Manual (paint);
  Brush size slider only in Manual; a check confirms.
  https://help.photoroom.com/en/articles/13743688-how-to-use-edit-cutout,
  https://help.photoroom.com/en/articles/13742772-remove-and-restore-with-edit-cutout-ios
- **remove.bg:** Erase/Restore with a brush size you see when hovering; Restore shows removed parts
  faintly. https://www.remove.bg/b/introducing-remove-bg-new-magic-brush-feature,
  https://www.linkedin.com/pulse/partial-background-removal-get-rid-people-products-objects-photos-7ck6f
- **Canva:** Erase and Restore brushes with a Brush size slider and "Show original image". The 2021
  page said these were desktop only; a 2023 guide shows them on mobile too
  (https://www.canva.com/learn/background-remover/,
  https://www.skillshare.com/en/blog/how-to-remove-background-in-canva-a-complete-guide/). Dated.
- **Pixelmator Pro:** `[` and `]` change brush size, Shift with them changes hardness; hold
  Option for the colour picker.
  https://support.apple.com/guide/pixelmator-pro/keyboard-shortcuts-and-gestures-pix71a3304c4/mac
- **Procreate:** brush size slider on the side; drag your finger away from the slider for finer
  steps; touch and hold the canvas to call the eyedropper, slide to the colour, lift to pick.
  https://help.procreate.com/procreate/handbook/interface-gestures/interface,
  https://bardotbrush.com/30-procreate-gestures-shortcuts/
- **Object-removal teardown:** keep the marked area, the action and the result distinct; say
  whether the eraser subtracts from the mask or from the photo; a reset must name what it resets.
  https://screensdesign.com/articles/mobile-photo-object-removal-selection-ux/
- **Loupe:** see section 4.
- **Eyedropper on the web:** the browser EyeDropper API works only in Chrome, Edge and Opera on
  desktop; not in Safari, Firefox or any mobile browser.
  https://caniuse.com/mdn-api_eyedropper, https://developer.mozilla.org/en-US/docs/Web/API/EyeDropper_API
- **DTFForge background colour:** Auto from corners, White, Black, Eyedropper on the original, or a
  typed code. https://dtfforge.com/en/online-guide

### Recommendation for PrintSheet

- **Erase and Restore as one tool** with a two-way switch (Erase | Restore), Brush size, and
  under More options: Hardness. Restore shows what was removed as a faint layer while the tool is
  open (remove.bg).
- **Proposed addition, a "Tap area" mode** next to Brush: one tap erases (or restores) the connected area of similar
  colour under the finger, using the same tolerance as Background. This is a non-AI version of
  Photoroom's Assisted mode. **Inference.**
- **Precision on touch:** a round loupe appears above the finger while painting or sampling,
  showing the pixels under the finger enlarged and the brush circle; it hops to the other side
  near the top edge. **Inference** on the edge hop, matching the sheet editor's flip-above rule.
- **Brush size you can see:** dragging the size slider shows the circle in the middle of the photo
  (remove.bg hover idea, adapted to touch). On PC the cursor is the circle; `[` and `]` change it.
- **Brush tool layout on phone:** the sheet shrinks to one row (Erase | Restore, size, Tap area)
  so the photo gets the room (Ultralight thesis).
- **Own eyedropper, not the browser one:** sample from the canvas. On touch, press, slide with the
  loupe showing a pixel grid and the colour swatch, lift to pick (Procreate). On PC, click; the
  cursor shows a small loupe. Always also offer Auto (corners), White, Black and a typed code
  (DTFForge), because a finger on a 1 px line is hard.

---

## 8. Accessibility and keyboard

### What the sources say

- **WCAG 2.5.1 Pointer Gestures (A):** anything done with a pinch, two-finger gesture or swipe path
  must also work with one pointer, unless the gesture is essential.
  https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html
- **WCAG 2.5.7 Dragging Movements (AA):** anything done by dragging needs a single-pointer
  alternative; for a slider, tapping the track or typing a value is enough.
  https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html
- **Procreate:** a "Single Touch Gestures Companion" with Undo, Redo, Zoom, Move and Fit buttons for
  people who cannot do multi-finger gestures.
  https://help.procreate.com/procreate/handbook/interface-gestures/gestures
- **Lightroom web:** Shift+? lists the shortcuts for the current view.
  https://helpx.adobe.com/lightroom/web/get-set-up/preferences-and-settings/keyboard-shortcuts.html
- Not fetched this session: the WAI-ARIA slider pattern (arrow keys step a slider, Home/End jump
  to the ends). It is the standard pattern; worth reading before building.

### Recommendation for PrintSheet

- **Every gesture has a button:** zoom chip (Fit, 100%, +, -) for pinch; Undo/Redo buttons for the
  two-finger tap; Compare button for hold-on-photo. Brush painting is essential dragging, so it
  is exempt, but Tap area and the colour tools give a no-drag way to remove areas.
- **Every slider:** tap on the track jumps, the value is typeable, arrow keys step it (Shift for
  bigger steps), double-tap resets.
- **Keyboard on PC (proposal, from Lightroom, Pixelmator and the sheet editor):**
  - Ctrl+Z undo; Ctrl+Shift+Z or Ctrl+Y redo (as the sheet editor).
  - Enter applies the open tool, Escape cancels it; with no tool open, Ctrl+Enter is Done and
    Escape is Cancel (asks first if there are changes). **Inference.**
  - `\` toggles before/after (Lightroom).
  - Ctrl+0 fit, Ctrl+1 100%, Ctrl+= and Ctrl+- zoom, Space+drag pan, Ctrl+wheel zoom.
  - `[` and `]` brush size (Pixelmator); `X` swaps Erase and Restore. **Inference** on X.
  - `I` eyedropper while a colour tool is open (Pixelmator uses I for the colour picker).
  - Single-letter tool keys like Lightroom web (C crop, B background, E erase) shown in tooltips;
    "?" opens the list, as in the sheet editor.
- Focus moves to the tool sheet's heading when a tool opens and back to its strip button when it
  closes (same as the sheet editor's bottom sheets). Tool strip is a `role="toolbar"` with
  arrow-key roving focus, as the floating action bar already is.

---

## 9. What makes editors feel hard or cheap (from reviews and studies)

| Complaint | Where | Lesson for PrintSheet |
| --- | --- | --- |
| Too many tools at once, did not know where to start (90% of 8 testers) | PicsArt study, https://www.behance.net/gallery/96232745/PicsArt-Editor-Redesign-UX-and-Usability-Case-Study | Flat strip, Fix for print first, defaults that already work |
| Controls take over the screen; too many interface elements | PicsArt, https://www.trustradius.com/products/picsart/reviews | Sheets within the existing half-screen cap, slider tools well under it, brush row smaller still |
| Locked items mixed with free ones; ads and upsells interrupt | PicsArt, https://litmustools.com/review/picsart/ | PrintSheet has none: keep it that way |
| Lag, crashes, lost work | PicsArt (G2, App Store), Photopea (Trustpilot) | Autosave the session, work off the main thread, never block |
| No autosave; confusing save options | Snapseed, https://www.tryorbye.com/products/snapseed (Indicative) | One exit: Done. Autosave. No "save as" choices |
| Redesign made undo hard to find | Snapseed 3.0 review, https://www.appwereld.nl/app/snapseed/439438619/reviews/ | Undo and Redo fixed in the top bar, never moved |
| Hidden gestures (swipe up/down for options took practice) | Snapseed old UI, https://photzy.com/snapseed-the-perfect-tool-for-the-reluctant-post-processor/ | No gesture-only features |
| Slider reset and fine control undiscoverable | Ultralight thesis, https://aaltodoc.aalto.fi/handle/123456789/31358 | Visible Reset in each tool; double-tap is a shortcut, not the only way |
| People stopped browsing at the end of a filter category | Ultralight thesis | One continuous row of filter thumbnails, no category tabs |
| Layout jumps between tools confused people | Ultralight thesis | Every tool uses the same sheet frame and the same X / check |
| Image shrunk too small to brush precisely | remove.bg (Indicative blog) | Photo gets most of the screen; zoom and loupe |
| Filters too harsh at full strength | PS Express review (2018) | Sensible default strengths |
| Cannot rewind a destructive edit | PicsArt review | Recipe plus History (section 5) |

---

## 10. Gesture rules per mode (resolves the conflicts with the sheet editor)

**Inference.** The sheet editor uses one finger to pan and long-press for a menu. In the Photo
Editor there is a single image and no objects to select, but brushes and the eyedropper need one
finger. One rule per mode:

| Mode | One finger | Two fingers | Hold on photo | Compare |
| --- | --- | --- | --- | --- |
| No tool open, or a slider tool (Adjust, Filters, Recolour, Outline, Halftone, Knockout, Upscale, Transparency) | Pan when zoomed in | Pinch zoom and pan | Shows before | Top bar button, or hold on photo |
| Brush (Erase / Restore) | Paints (Tap area: tap) | Pinch zoom and pan; a second finger landing early cancels the stroke | Paints (no compare) | Top bar button only |
| Eyedropper active (inside Background, Recolour, Knockout) | Samples with loupe, lift to pick | Pinch zoom and pan | Samples | Top bar button only |
| Crop and rotate | Moves the frame or the image; handles resize | Pinch zoom | Nothing | Top bar button only |

- No long-press menus in the Photo Editor. **Inference:** there is nothing to choose, so a menu on
  hold would only collide with compare and painting.
- A second finger cancelling a half-drawn stroke reuses the sheet editor's "cancel and sync"
  idea from `touch.ts`.
- PC: left mouse paints or samples in those modes; Space+drag always pans; `\` always compares.

---

## 11. Tool inventory (every tool, its group, its phone and PC path)

Grouping and order are **Inference**: most used first, groups only as dividers in the strip and
headings in the rail. Every tool is in the strip (phone) and the rail (PC); nothing is behind a
second menu. Items marked **(proposed)** are not in the owner's decided list
(`docs/superpowers/plans/2026-11-18-roadmap.md`, item 6) and need his yes.

| # | Tool (label) | Group | Main controls (always shown) | More options |
| --- | --- | --- | --- | --- |
| 0 | Fix for print **(proposed)** | Auto | Run; "What we did" list with a switch per fix | None |
| 1 | Background | Clean up | Colour (Auto from corners / eyedropper / White / Black), From edges / Everywhere, Tolerance | Typed colour code |
| 2 | Erase / Restore | Clean up | Erase / Restore switch, Size; Tap area **(proposed)** | Hardness **(proposed)** |
| 3 | Edges | Clean up | Shrink 0 / 1 / 2 px, Remove fringe on/off | None |
| 4 | Knockout | Clean up | Black / White (shirt shows through), Strength | Tolerance |
| 5 | Transparency | Print fix | Found N pixels, shown highlighted; Make solid / Remove; Threshold | None |
| 6 | Crop and rotate | Shape | Free crop, Rotate 90; Trim to design **(proposed)** | Straighten, fixed ratio **(proposed)** |
| 7 | Outline | Shape | Preset thumbnails (thin, medium, thick), Colour | Width in mm |
| 8 | Recolour | Colour | Whole design in one colour (pick it), Invert | None |
| 9 | Adjust | Colour | Brightness, Contrast, Saturation | None |
| 10 | Filters | Colour | Thumbnails: Grayscale, Posterize, Threshold, Duotone, Grunge; Strength | Per-filter detail |
| 11 | Upscale 2x | Print fix | Size now and after, in px and cm; Upscale | None |
| 12 | Halftone | Print fix | Shirt colour, preset thumbnails, live dots | See the halftone research note |

- **Recolour** reads the roadmap's "recolour (one colour, invert)" as "the whole design in one
  colour, or inverted", as in Antigro's "change the entire graphic to a single selected colour"
  (https://gangsheetbuilder.com/new-gang-sheet-builder-features-specialty-films-support-and-halftoning/).
  A from/to colour replace (Antigro "Replace", Photomator "Replace Color") is a different tool;
  question for the owner whether he meant that.
- The roadmap says a print-quality (real DPI) warning was **not chosen** on 2026-12-13, so the
  editor shows sizes (px and cm) but no DPI verdict.

One test should open each tool at 390 x 844 and at 1440 x 900 and reach every listed control, as
the sheet editor's inventory walk does.

---

## 12. Proposed screen structure (ASCII wireframes)

Same shell rules as the sheet editor: phone layout at or below 820 px wide, phone landscape uses
the PC layout, `100dvh` with no page scroll, safe-area padding on the bottom bar, 44 px targets
on coarse pointers.

### Phone, no tool open

```
+--------------------------------------+
|[X] [Undo][Redo][Hist][Compare] [Done]|  one-row top bar, Done is the primary button
+--------------------------------------+  Compare: hold = before; its arrow opens
|                                      |  a menu (preview background, Split if
|          ::::::::::::::::::          |  the owner wants it)
|          ::  the design  ::          |  checkerboard / white / black / shirt
|          ::::::::::::::::::          |  preview background behind the image
|                                      |
|                               [100%] |  zoom chip: Fit / 100% / 200% / print size
+--------------------------------------+
|[Fix for][Back- ][Erase ][Edges ][Knoc|  tool strip, scrolls sideways,
|[ print ][ground][      ][      ][kout|  last item cut off on purpose
+--------------------------------------+
```

### Phone, a slider tool open (example: Background)

```
+--------------------------------------+
|[X] [Undo][Redo][Hist][Compare] [Done]|  top bar never changes
+--------------------------------------+
|                                      |
|          ::::::::::::::::::          |  photo shrinks to stay fully visible
|          ::  the design  ::          |  above the sheet
|          ::::::::::::::::::          |
|                               [100%] |
+---------------- ==== ----------------+  drag handle (existing 50dvh cap)
| [X]        Background          [ok]  |  tool sheet: cancel, title, apply
| Colour  (Auto)(white)(black)[pick]   |
| (o) From edges   ( ) Everywhere      |
| Tolerance  ----------o------  12     |  tap track, type value, double-tap reset
| More options  v               Reset  |
+--------------------------------------+
```

### Phone, brush open (Erase / Restore)

```
+--------------------------------------+
|[X] [Undo][Redo][Hist][Compare] [Done]|  Compare button is the only compare
+--------------------------------------+  while brushing
|                    .---.             |
|                   ( o o )  <- loupe  |  loupe above the finger while painting
|                    '---'             |
|          :::::::::/::::::::          |
|          ::  the  (  )   ::          |  brush circle under the finger
|          ::::::::::::::::::          |
|                               [200%] |
+--------------------------------------+
|[X] [Erase|Restore] [Brush|Tap] -o- [ok]|  one-row sheet with brush size slider:
|                                      |  the photo gets the room
+--------------------------------------+
```

### Phone, Fix for print result

```
+---------------- ==== ----------------+
| [X]        Fix for print       [ok]  |
| What we did                          |
| [on ] Removed white background       |
| [on ] Cleaned 1 px fringe            |
| [on ] Made 312 faint pixels solid    |
+--------------------------------------+
```

### PC (example: Halftone open)

```
+------------------------------------------------------------------------------------+
| [Cancel]  logo.png    [Undo][Redo][History] | [Compare v] [100% v] |  [Done]       |
+--------+-----------------------------------------------------------+---------------+
| TOOLS  |                                                           | Halftone  [x] |
|        |                                                           |               |
| Fix for|                ::::::::::::::::::::::::                   | Shirt  [####] |
| print  |                ::                    ::                   |               |
| ------ |                ::    the design      ::                   | [thumb][thumb]|
| Back-  |                ::                    ::                   | [thumb][thumb]|
| ground |                ::::::::::::::::::::::::                   |  presets from |
| Erase  |                                                           |  this image   |
| Edges  |      (Compare menu: Hold / Split, preview background)     |               |
| Knock- |                                                           | Dots  --o--   |
| out    |                                                           |               |
| Trans- |                                                           | More options v|
| parency|                                                           |               |
| ------ |                                                           | [Reset][Apply]|
| Crop   |                                                           +---------------+
| Outline|                                                           | History       |
| ------ |                                                           | Halftone      |
| Recolor|                                                           | Outline       |
| Adjust |                                                           | Background    |
| Filters|                                                [Fit][100%]| Original      |
| ------ |                                                           |               |
| Upscale|                                                           |               |
|Halftone|                                                           |               |
+--------+-----------------------------------------------------------+---------------+
```

- PC with no tool open: the right panel shows the History list and the image facts (pixel size,
  print size in cm at the placed size; no DPI verdict, which the owner did not choose). **Inference.**
- How it opens from the sheet: an "Edit photo" action in the floating action bar (PC), in the
  selected design's bottom bar or More (phone), and by double-click on a design. **Inference**;
  Canva opens its photo editor from Edit in the selection toolbar
  (https://www.canva.com/help/image-settings/).

---

## 13. Principles every tool must follow (8)

1. **One tool at a time, same frame every time.** Same sheet or panel, same X, title, check and
   Reset, in the same places.
2. **Start with a good result.** Each tool opens already applying the likely fix with sensible
   defaults; controls are for correcting, not for starting.
3. **Show it live, on the right background.** Every change previews on the image at once, over
   the checkerboard or the shirt colour, never on a fake white page.
4. **Everything can be taken back.** Undo every step, reset every slider and tool, remove any step
   from History, go back to the original. Nothing is baked until export.
5. **Before and after is one press away**, in every tool, on phone and PC.
6. **The photo stays big.** Options stay within the existing half-screen sheet cap, slider tools well under it; brush
   tools shrink to one row; zoom and the loupe give precision.
7. **No hidden-only actions.** Every gesture and shortcut has a visible button; every slider can be
   tapped and typed.
8. **Never lose work, never freeze.** Autosave the session, keep heavy work off the main thread,
   show progress past one second, offer Cancel past ten.

(Principles are **Inference**, distilled from sections 1 to 9.)

---

## 14. Not verified, and open questions

- Canva mobile's exact photo toolbar today (sources are a third-party guide and an AI-written
  page); Canva's own help pages would not render for the fetcher.
- Adobe Express: only its remove-background flow on mobile (select image, Remove background,
  Restore background) was confirmed
  (https://helpx.adobe.com/express/mobile/image-creation-and-editing/edit-images/remove-background-images.html);
  its full photo-tool layout was not checked.
- Snapseed 3.0 on Android (announced for 2026 by a tutorial site, not by Google).
- Which iOS version ships the 8192 x 8192 canvas limit; real memory headroom for a 2x upscale on
  an older iPhone. Needs a device test.
- Storage budget for keeping originals (owner decision in section 5). The sheet autosave itself
  exists (`src/store/persist.ts`).
- Owner questions: keep originals or bake on Done; Recolour as "whole design in one colour" or a
  from/to replace; Split compare on phone; yes or no to each **(proposed)** item in section 11.
- The WAI-ARIA slider pattern was not fetched.
- Wireframes were not checked against the live PrintSheet screens (no browser use in this task).
