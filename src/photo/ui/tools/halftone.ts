/**
 * Halftone: the looks that print soft parts (or every colour) as dots, picked from thumbnails of
 * the photo itself, on the shirt it will be printed on. The settings belong to the design, not
 * to the recipe, so Done writes them beside any pixel steps and they never change the pixels.
 */
import { el, radioGroup, toast } from '@/editor/dom';
import { shirtPicker } from '@/editor/halftone-dialog';
import {
  LOOKS,
  lookSettings,
  screenInPlace,
  type HalftoneLook,
  type HalftoneSettings,
} from '@/photo/halftone';
import { DEFAULT_SHIRT, LOOK_NAMES } from '@/photo/shirts';
import type { Rgba, StepResult } from '@/photo/types';
import { slider } from '@/photo/ui/controls';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';
import { loadPrefs, MIN_DOT_RANGE, savePrefs } from '@/prefs';

type Choice = HalftoneLook | 'none';

/** Longest side of a look thumbnail, and the print scale its dots are drawn at. */
const THUMB_SIDE = 96;
const THUMB_PX_PER_MM = 5;

const CHOICES: readonly Choice[] = ['none', ...(Object.keys(LOOKS) as HalftoneLook[])];

const nameOf = (choice: Choice): string => (choice === 'none' ? 'None' : LOOK_NAMES[choice]);

/** The photo shrunk to thumbnail size, read back as straight RGBA. */
function shrink(result: StepResult): Rgba | null {
  const { width, height, data } = result.image;
  const scale = Math.min(1, THUMB_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const source = document.createElement('canvas');
  source.width = width;
  source.height = height;
  const pixels = new ImageData(width, height);
  pixels.data.set(data);
  source.getContext('2d')?.putImageData(pixels, 0, 0);
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
}

function drawThumb(canvas: HTMLCanvasElement, small: Rgba, settings: HalftoneSettings | null) {
  const pixels: Rgba = { ...small, data: small.data.slice() };
  if (settings) screenInPlace(pixels, settings, THUMB_PX_PER_MM);
  canvas.width = small.width;
  canvas.height = small.height;
  const image = new ImageData(small.width, small.height);
  image.data.set(pixels.data);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
}

interface Fields {
  element: HTMLElement;
  /** `base` with the values the fields show. */
  read(base: HalftoneSettings): HalftoneSettings;
}

interface FieldOptions {
  settings: HalftoneSettings;
  /** The look's own values, which a double tap on a slider goes back to. */
  defaults: HalftoneSettings;
  open: boolean;
  onOpen(open: boolean): void;
  changed(moving: boolean): void;
  /** The smallest-dot slider came to rest at `mm`: the printer's calibration. */
  calibrated(mm: number): void;
}

/** Lines per inch, then More options: angle, shape, gap, fade reach, ink level, smallest dot. */
function fields(o: FieldOptions): Fields {
  const { settings: s, defaults: d } = o;
  const make = (
    key: string,
    label: string,
    range: [number, number],
    at: [number, number],
    onInput: (moving: boolean) => void = o.changed,
  ) =>
    slider({
      id: `pe-ht-${key}`,
      label,
      min: range[0],
      max: range[1],
      value: at[0],
      reset: at[1],
      decimals: Number.isInteger(range[0]) ? 0 : 2,
      onInput,
    });
  const lpi = make('lpi', 'Lines per inch', [15, 45], [s.lpi, d.lpi]);
  const angle = make('angle', 'Angle', [0, 90], [s.angleDeg, d.angleDeg]);
  const gap = make('gap', 'Smallest gap (mm)', [0.1, 2], [s.minGapMm, d.minGapMm]);
  const reach = make('reach', 'Fade reach', [10, 150], [s.fadeReach, d.fadeReach]);
  const level = make('level', 'Ink level (%)', [50, 100], [s.level * 100, d.level * 100]);
  const dot = make(
    'dot',
    'My printer holds dots down to (mm)',
    [MIN_DOT_RANGE.min, 1.5],
    [s.minDotMm, d.minDotMm],
    (moving) => {
      o.changed(moving);
      if (!moving) o.calibrated(dot.value());
    },
  );
  let shape = s.shape;
  const shapes = radioGroup(
    'pe-ht-shape',
    'Dot shape',
    [
      ['round', 'Round'],
      ['ellipse', 'Ellipse'],
      ['line', 'Line'],
    ],
    shape,
    (v) => {
      shape = v;
      o.changed(false);
    },
  );
  // Fade reach and ink level only shape the looks that screen every colour.
  reach.element.hidden = s.mode !== 'whole';
  level.element.hidden = s.mode !== 'whole';
  const more = el(
    'details',
    { class: 'pe-more' },
    el('summary', { text: 'More options' }),
    angle.element,
    el('div', { class: 'pe-field' }, el('span', { class: 'label', text: 'Dot shape' }), shapes),
    gap.element,
    reach.element,
    level.element,
    dot.element,
  );
  more.open = o.open;
  more.addEventListener('toggle', () => o.onOpen(more.open));
  return {
    element: el('div', { class: 'pe-fields' }, lpi.element, more),
    read: (base) => ({
      ...base,
      lpi: lpi.value(),
      angleDeg: angle.value(),
      shape,
      minGapMm: gap.value(),
      fadeReach: reach.value(),
      level: level.value() / 100,
      minDotMm: dot.value(),
    }),
  };
}

/** The look buttons, each with its thumbnail, as one radio group. */
function lookButtons(chosen: Choice, onPick: (choice: Choice) => void) {
  const canvases = new Map<Choice, HTMLCanvasElement>();
  const buttons = CHOICES.map((choice) => {
    const canvas = el('canvas', { class: 'pe-look-thumb', width: 1, height: 1 });
    canvases.set(choice, canvas);
    const button = el(
      'button',
      {
        type: 'button',
        role: 'radio',
        class: 'pe-look',
        'data-look': choice,
        'aria-checked': String(choice === chosen),
      },
      canvas,
      el('span', { text: nameOf(choice) }),
    );
    button.addEventListener('click', () => {
      for (const b of buttons) b.setAttribute('aria-checked', String(b === button));
      onPick(choice);
    });
    return button;
  });
  const element = el('div', { class: 'pe-looks', role: 'radiogroup', 'aria-label': 'Look' });
  element.append(...buttons);
  return { element, canvases };
}

/** The shirt picker under its label. */
function shirtField(shirt: string, onChange: (hex: string) => void): HTMLElement {
  return el(
    'div',
    { class: 'pe-field' },
    el('span', { class: 'label', text: 'Shirt' }),
    shirtPicker(shirt, onChange),
  );
}

/** The smallest dot the printer holds, as calibrated (it starts every new look). */
const minDot = (): number => loadPrefs().smallestDotMm;

function openHalftone(ctx: ToolContext): ToolPanel {
  const start = ctx.halftone;
  let choice: Choice = start?.look ?? 'clean-fades';
  let shirt = start?.shirt ?? DEFAULT_SHIRT;
  let settings: HalftoneSettings = start ?? lookSettings('clean-fades', shirt, minDot());
  let small: Rgba | null = null;
  let moreOpen = false;
  let current: Fields | null = null;
  const host = el('div');
  const note = el('p', { class: 'hint', text: 'Print the test strip first.' });
  const looks = lookButtons(choice, (next) => {
    if (current) settings = current.read(settings);
    choice = next;
    if (next !== 'none' && next !== settings.look) settings = lookSettings(next, shirt, minDot());
    rebuild();
    ctx.requestPreview();
  });
  const thumbs = (): void => {
    looks.element.style.setProperty('--shirt', shirt);
    if (!small) return;
    for (const [c, canvas] of looks.canvases) {
      drawThumb(canvas, small, c === 'none' ? null : lookSettings(c, shirt, minDot()));
    }
  };
  const changed = (moving: boolean): void => {
    if (current) settings = current.read(settings);
    ctx.requestPreview(moving);
  };
  // The calibration is the printer's, so it becomes the size every new look starts from. Only
  // the smallest-dot slider sets it: a design keeps an older value until that slider is moved.
  const calibrated = (mm: number): void => {
    if (mm !== minDot()) savePrefs({ ...loadPrefs(), smallestDotMm: mm });
  };
  function rebuild(): void {
    note.hidden = choice !== 'fine-detail';
    if (choice === 'none') {
      current = null;
      host.replaceChildren();
      return;
    }
    const defaults = lookSettings(choice, shirt, minDot());
    current = fields({
      settings,
      defaults,
      open: moreOpen,
      onOpen: (open) => (moreOpen = open),
      changed,
      calibrated,
    });
    host.replaceChildren(current.element);
  }
  const onShirt = (hex: string): void => {
    shirt = hex;
    settings = { ...settings, shirt: hex };
    ctx.showShirt(hex);
    thumbs();
    ctx.requestPreview();
  };
  const shirtRow = el('div', { style: 'display: contents' }, shirtField(shirt, onShirt));
  ctx.showShirt(shirt);
  rebuild();
  ctx.plain().then(
    (result) => {
      small = shrink(result);
      thumbs();
    },
    (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'error'),
  );
  const chosen = (): HalftoneSettings | null => (choice === 'none' ? null : settings);
  return {
    controls: el('div', { class: 'pe-halftone' }, shirtRow, looks.element, note, host),
    preview: () => null,
    apply: () => null,
    halftone: chosen,
    reset() {
      choice = start?.look ?? 'clean-fades';
      shirt = start?.shirt ?? DEFAULT_SHIRT;
      settings = start ?? lookSettings('clean-fades', shirt, minDot());
      shirtRow.replaceChildren(shirtField(shirt, onShirt));
      ctx.showShirt(shirt);
      thumbs();
      for (const b of looks.element.querySelectorAll('button'))
        b.setAttribute('aria-checked', String(b.dataset['look'] === choice));
      rebuild();
      ctx.requestPreview();
    },
  };
}

export const halftoneTool: Tool = {
  id: 'halftone',
  label: 'Halftone',
  icon: 'halftone',
  key: 'h',
  pans: true,
  open: openHalftone,
};
