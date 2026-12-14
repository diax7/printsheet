/**
 * Fix for print: reads the photo at full size and proposes the clean-up a DTF print needs, as
 * ordinary edit steps (and halftone). Every rule reads full-size facts: a downscaled preview
 * averages alpha, which hides clear pixels, invents soft ones and fades small strong dots.
 */
import { clearFaintPixels } from '@/image/trim';
import { HALFTONE_WIDE_SHARE } from '@/photo/halftone';
import {
  applyBackground,
  BACKGROUND_DEFAULTS,
  detectBorderColour,
  type BackgroundSettings,
} from '@/photo/ops/background';
import { applyEdges, type EdgeSettings } from '@/photo/ops/edges';
import { applySpecks, MAX_SPECK_AREA, type SpecksSettings } from '@/photo/ops/specks';
import { softCount, type SoftCount } from '@/photo/ops/transparency';
import type { EditStep, Rgba } from '@/photo/types';

export type FixId = 'background' | 'fringe' | 'specks' | 'halftone';

export interface Fix {
  id: FixId;
  label: string;
  /** The steps it adds; none for the halftone fix. */
  steps: EditStep[];
  /** The fix this one only makes sense after; off when that one is off. */
  needs?: FixId;
}

export interface FixFacts {
  /** Root-original pixels per printed millimetre, at the design's current size. */
  pxPerMm: number;
  /** Whether the design has a halftone already. */
  halftone: boolean;
}

/** Faint groups up to this alpha and this printed area are specks. */
export const SPECK_ALPHA = 40;
export const SPECK_MM2 = 2;

const COLOUR_NAMES: Record<string, string> = { '#ffffff': 'white', '#000000': 'black' };

const newId = (): string => crypto.randomUUID();

const hasClearPixel = (img: Rgba): boolean => {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] === 0) return true;
  return false;
};

/** Rule 1: a plain background on an image with no transparency of its own. */
function backgroundFix(img: Rgba): Fix | null {
  if (hasClearPixel(img)) return null;
  const border = detectBorderColour(img);
  if (!border) return null;
  const settings: BackgroundSettings = { colour: border.colour, ...BACKGROUND_DEFAULTS };
  applyBackground(img, settings);
  const name = COLOUR_NAMES[border.colour] ?? border.colour;
  return {
    id: 'background',
    label: `Remove the ${name} background`,
    steps: [{ id: newId(), tool: 'background', ...settings }],
  };
}

/** Rule 2, only after rule 1, and only when it changes a pixel. */
function fringeFix(img: Rgba): Fix | null {
  const settings: EdgeSettings = { shrink: 0, fringe: true };
  if (applyEdges(img, settings) === 0) return null;
  return {
    id: 'fringe',
    label: 'Clean the edge',
    needs: 'background',
    steps: [{ id: newId(), tool: 'edges', ...settings }],
  };
}

/** Rule 3: faint specks that Done would leave. */
function specksFix(img: Rgba, pxPerMm: number): Fix | null {
  const maxArea = Math.round(SPECK_MM2 * pxPerMm * pxPerMm);
  const settings: SpecksSettings = {
    maxAlpha: SPECK_ALPHA,
    maxArea: Math.min(MAX_SPECK_AREA, Math.max(1, maxArea)),
  };
  const count = applySpecks(img, settings);
  if (count === 0) return null;
  return {
    id: 'specks',
    label: `Remove ${count} faint speck${count === 1 ? '' : 's'}`,
    steps: [{ id: newId(), tool: 'specks', ...settings }],
  };
}

/**
 * Whether soft pixels in wide areas (a glow, a fade) are a large enough share of the ink to
 * print as haze. Fix for print and the export preflight both use it, so they agree.
 */
export function mostlyWideSoft(count: SoftCount): boolean {
  return count.inked > 0 && count.wide / count.inked >= HALFTONE_WIDE_SHARE;
}

/**
 * Rule 4: wide soft areas left after rules 1 to 3, read as Done reads them. Edge rings (an
 * anti-aliased outline, the soft edge rule 1 makes) do not count: dots there would print a crisp
 * logo with dotted edges.
 */
function halftoneFix(img: Rgba, facts: FixFacts): Fix | null {
  if (facts.halftone) return null;
  clearFaintPixels(img.data);
  if (!mostlyWideSoft(softCount(img))) return null;
  return { id: 'halftone', label: 'Print the soft parts as halftone dots', steps: [] };
}

/**
 * The fixes `img` needs, in order. `img` is the photo as the steps before the tool leave it,
 * at full size; it is changed in place as each fix is tried, so a rule sees the earlier fixes.
 */
export function planFixes(img: Rgba, facts: FixFacts): Fix[] {
  const background = backgroundFix(img);
  const halftone = (fix: Fix | null): Fix | null =>
    // Read after the background went: with it kept, there may be no soft parts to screen.
    fix && background ? { ...fix, needs: 'background' } : fix;
  const found = [
    background,
    background ? fringeFix(img) : null,
    specksFix(img, facts.pxPerMm),
    halftone(halftoneFix(img, facts)),
  ];
  return found.filter((fix): fix is Fix => fix !== null);
}
