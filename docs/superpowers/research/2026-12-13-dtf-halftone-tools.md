# DTF halftone tools: what they do, what to copy, where to beat them (2026-12-13)

Asked by the owner: the halftone tool in the Photo Editor must be mature, with very good results,
a few presets that are truly usable, and smart customization instead of a wall of settings. He
pointed at ActionSeps DTX Live. This note maps the field.

Sources are the vendors' own pages unless a section says "hands-on". Vendor pages are sales
copy: treat their claims as claims. Prices change often and are not recorded here.

## Why DTF needs a halftone at all

A DTF printer puts white ink under every pixel that is not fully transparent. A soft shadow, a
glow, a fade or an anti-aliased edge is made of semi-transparent pixels, so it prints as a white
haze or a stiff box. A halftone replaces partial transparency with full-strength dots and open
film: the eye rebuilds the fade from dot size, and the shirt breathes between the dots. Sources:
thevectorlab.com/pages/dtf-tones-web, dtfforge.com/en/dtf-halftone.

Two more reasons shops halftone: a large solid print feels like a rubber patch (dots make it soft
and lighter), and "knocking out" the shirt colour lets a black shirt show through instead of
printing black ink on black (the "black box").

## The tools

| Tool | Where it runs | What stands out |
|---|---|---|
| ActionSeps DTX Live | Browser + Photoshop plugin | Presets by shirt: White, Color, Black (30 LPI, 22.5 degrees, round). 15 to 55 LPI; round, ellipse, diamond, square, line. Levels with histogram and gamma. White base with 0 to 2 px choke. Views: original, separation, mask, split. Layers tool with brush and magic wand to restore parts. Saves a project file with all settings. LPI test sheet for members. |
| ToneSmith | Browser + Photoshop plugin | 15 to 85 LPI, any angle, 13 dot shapes. Knockout on any colour plus up to four more, or only colours touching the edge. Stray-dot cleanup. White underbase choke 0 to 5 px. Five views: original, separation, before/after drag, mask, underbase. "Hard Edges" makes every pixel fully on or off; a halo check flags trouble. Effects studio (grit, patina, screentone). |
| DTF-TONES Web | Browser, local only | Senses the background colour. "Fade reach": how far colours near the shirt colour turn into dots. Dot weight. Drop tiny dots (removes dots too small to hold powder and fills holes too small to survive). Keep near-solid pixels solid so text edges do not break into dots. Restore ink colour in the fade (a red fade stays red instead of going muddy toward the shirt). Eraser. Warns below 300 PPI at print size. Default 35 LPI, 22.5 degrees. |
| Chromalith | Photoshop panel | Presets Subtle (35 LPI), Balanced (30), Vintage (22), each with levels per dark, bright or light shirt; editing makes it "Custom". AM, FM (blue noise) and hybrid AM/FM that switches to FM where a dot would be smaller than the printer can hold. Edge treatments and screened feathers. Component cleanup (islands, pinholes) in mm squared. Measurements: smallest line, gap, dot. Printable "print limit test" whose results become a device profile. |
| Halftone Studio | Browser + desktop | Quick presets, output size in cm, fabric preset dark/light/colour, knockout with colour range and mask edge, levels, round/ellipse/line/rosette, LPI and angle, dot gain, edge distortion. Views: original, mask, halftone, alpha, shirt. Lasso to clear areas. |
| Pixel Moshpit Output Lab | Browser, WebGL2 | 1-bit stencil switch. Choke or trap in px at 300 DPI. Skip-dots mask: paint where the art prints solid. Transparency cleanup slider. Knockout layers for black, white, pure white, colour. Every control has a plain-language note under it. Shirt preview from published shirt colour charts. |
| Halftone Engine (Apparel FX) | Desktop | One-click styles Bold, Neutral, Muted, Photo, Vintage, Soft. Dark/Light/Color shirt presets. A plain-language "What we did" list of every change. Ink coverage estimate. 300 PPI check. |
| CADlink Digital Factory (RIP) | The shop's RIP | Halftones per ink, KnockMeBlackOut / KnockMeColorOut (up to 4 colours) with tolerance, hard clip, opaque and midtone sliders, jitter, underbase choke, "treat all semi-transparent as opaque". The shop's RIP may already do some of this. |

Sources: actionseps.com (DTX Live page and product pages), apps.makerfoundryco.com/tonesmith,
thevectorlab.com/pages/dtf-tones-web, chromalith.com/features, app.halftonestudio.app and
buy.halftonestudio.app/tutorials, pixelmoshpit.com/output-lab, apparelfxengine.com/halftone,
help.cadlink.com (Layer tab, KnockMeOut tools).

## What the printing guides agree on, and where they disagree

Agree:
- Keep small text, thin lines, QR codes and crisp logos solid; halftone only the soft parts
  (fades, glows, shadows), or the whole design only on purpose for a soft hand or a vintage look.
- Dots too small to hold adhesive powder fall off or wash out. Drop them or raise them to a
  minimum. Gaps too small to survive pressing fill in: past a maximum, print solid.
- Dot gain: ink spreads on film and under the press, mostly in the midtones.
- Never resize a halftoned file: shrinking shrinks the dots, enlarging coarsens them, and
  resampling brings back semi-transparent pixels around every dot. Make the halftone at the
  final print size.
- Do not halftone in both the file and the RIP.
- Test on the real printer: no number works for every printer, film, powder and press.

Disagree, on the dot frequency:
- Vendor defaults: 30 LPI (ActionSeps, Chromalith Balanced) or 35 LPI (DTF-TONES, DTFForge,
  Output Lab, Halftonix).
- DesignFix: 25 to 35 for most printers, 45 to 55 only with very good dot control.
- DTF Dallas: 45 to 65 as a starting point.
- PigmentaLab, the only source that measured on fabric (35,835 dots, white on black): 20 to
  28 LPI is safe; 38 LPI fills in from about 30 to 35 percent tone; smallest dot that transfers
  is about 0.45 mm inside a halftone and 0.50 mm alone. Their default: 28 LPI, 0.50 mm minimum
  dot, 0.42 mm lines. (pigmentalab.io/en/dtf-halftone-lab)

So the right numbers depend on the owner's shop. PrintSheet has never been tested on a real
print there. The presets must be calibrated with a test strip printed at that shop.

## Where PrintSheet can beat every one of them

1. It knows the real print size. Every other tool asks the user to type a print width and then
   bakes a bitmap. PrintSheet already places each design in centimetres, so the halftone is
   stored as settings and drawn again at the placed size and the export resolution, like vectors
   are today. Resize on the sheet and the dots stay the same physical size. Nobody else can do
   this, because they hand off a finished PNG.
2. It can speak in millimetres. Smallest dot, smallest gap and dot pitch shown in mm at the
   placed size, with the minimum dot enforced, not just warned about.
3. One sheet, one screen. The same halftone look applies across every design on the sheet, so a
   gang sheet prints consistently. The batch question that already exists for backgrounds ("N
   images have a background. Remove it?") can extend to soft edges ("N designs have glows or
   shadows that will print as haze. Turn them into dots?").
4. The test strip rides along for free. Film is bought by the metre and sheets have leftover
   corners: PrintSheet can drop a small calibration strip (dot ramp at the chosen settings, plus
   the smallest dot and gap) into waste space. The owner reads the pressed strip once and saves a
   "my shop" profile that tunes every preset. Chromalith has a print limit test; nobody puts it on
   the sheet you are already paying for.
5. Protect solids automatically. Detect text, thin lines and flat areas and keep them solid by
   default (DTF-TONES and Output Lab need a threshold or hand painting), with a brush to override.

## Open questions for the shop (do not block the design)

- Does its RIP already halftone or knock out colours? If yes, one of the two must be off.
- How does its RIP treat semi-transparent pixels (white under everything, or a threshold)?
- Which LPI and smallest dot does its printer hold? (the test strip answers this)
- White underbase and choke are normally made by the shop's RIP from the transparency, so
  PrintSheet should not export a white layer unless the shop asks for one.

## Hands-on results (2026-12-13)

One synthetic test image (no client art) went through each free web tool: a soft orange glow, a
soft shadow under a solid blue, white and red logo, a purple bar fading to transparent, an opaque
photo-like gradient, bold text, small text and 1 to 3 px lines. Once as a transparent PNG, once
flattened on black. Exports were checked pixel by pixel where a free export existed. ActionSeps
DTX Live is paid and was not tried. Full report and 133 screenshots were kept outside the repo
(they contain other vendors' screens).

Access: ToneSmith's demo allows only its own sample (no upload, no export). Halftone Studio and
PigmentaLab need an account to export; DesignFix is gated at "Open the tool"; DTF-TONES exports
are watermarked. Only Output Lab gave a clean free export.

| | Solids stay solid | Text and thin lines | Glow and shadow | Colours | Phone |
|---|---|---|---|---|---|
| DTF-TONES | No: regular holes punched in the solid blue and red | Solid at the file's own size; ragged and dashed at its default 12 in (a 2x upscale) | Clean dots in the real colour; "Hard cut" deletes glow and fade entirely | Shifted brighter | Controls stacked under the preview |
| Output Lab | Yes in alpha mode; No after "KO Black" (about 28% of the blue cleared) | Solid; KO Black made small text 71% bolder | Dots darkened to near black (colour times alpha): invisible on a black shirt, still printed | Shifted under its Adobe RGB default, exact in sRGB | Not tested |
| Halftone Studio | No | Broken into dots | Fine pixel dots | Not checked | Not tested |
| PigmentaLab | Yes in "Halftone Shadows"; No in "Whole image" | Solid | Clean dots | Not checked (no export) | Controls stacked under the preview |
| ToneSmith | Sample only | Sample only | Sample: clean, 0 semi-transparent pixels, full colour | Sample only | Blocked |

What the test showed:
1. Turning every colour into dots by its distance to the shirt colour (DTF-TONES, Halftone
   Studio, a colour knockout in Output Lab, PigmentaLab "Whole image") punches holes in logos.
   The one approach that fixed the glow and fade while keeping the logo, text and lines intact
   was PigmentaLab's "Halftone Shadows": dot only the soft parts. For a transparent PNG the dots
   should come from the transparency itself, not from colour distance.
2. A faint pixel's dot must print in that pixel's real colour at full strength. Output Lab shows
   the failure: orange glow dots export as near black.
3. A default print size that upscales small art wrecks small text (DTF-TONES and Output Lab both
   default to 12 in). PrintSheet uses the placed size.
4. Colours that are not dotted must stay byte-identical; two tools silently shifted them.
5. Best workflow: ToneSmith (size presets with placement ranges, Split / Mask / Underbase views,
   a plain-words preflight checklist: "every pixel solid or clear", "no lone specks under 0.2 mm",
   "no lines thinner than 0.5 mm"). Its re-render took about 2 s per change on a 4000 x 5000
   sample; usable, not instant.
6. Best first step: PigmentaLab asks "How big will it print?" first, with placement cards and a
   shirt and sheet preview. PrintSheet already knows the answer.
7. No tool works well on a phone: one blocks phones, two put the controls below the preview, so
   you cannot see the change while making it.
