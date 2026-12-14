/**
 * Filters: Grayscale, Posterize, Threshold, Duotone and Grunge, picked from thumbnails of the
 * photo, then tuned. The colour filters are one step each; Grunge is its own step (it makes
 * holes, it does not change colour), and this tool edits both from History.
 */
import { el, toast } from '@/editor/dom';
import {
  applyFilter,
  FILTER_DEFAULTS,
  FILTER_LABELS,
  FILTER_NAMES,
  type FilterName,
  type FilterSettings,
} from '@/photo/ops/colour';
import {
  applyGrunge,
  MAX_GRUNGE_CELL,
  MAX_GRUNGE_SEED,
  type GrungeSettings,
} from '@/photo/ops/grunge';
import type { EditStep, Rgba, StepResult } from '@/photo/types';
import { colourPicker } from '@/photo/ui/colour-picker';
import { slider, type Slider } from '@/photo/ui/controls';
import { paint, shrink, THUMB_SIDE } from '@/photo/ui/thumbs';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type Choice = FilterName | 'grunge';

const CHOICES: readonly Choice[] = [...FILTER_NAMES, 'grunge'];
const LABELS: Record<Choice, string> = { ...FILTER_LABELS, grunge: 'Grunge' };

const GRUNGE_DEFAULTS = { amount: 40, grainMm: 1 };
const THRESHOLD_DEFAULT = 128;
/** The grunge thumbnail shows the photo's middle at this print scale, so its grain shows. */
const GRUNGE_THUMB_PX_PER_MM = 5;

const newSeed = (): number => Math.floor(Math.random() * MAX_GRUNGE_SEED);

/** The middle of the photo at print scale, with the grunge on it. */
function grungeThumb(plain: StepResult, s: GrungeSettings, mmPerRootPx: number): Rgba {
  const side = THUMB_SIDE;
  const rootPerThumb = 1 / (GRUNGE_THUMB_PX_PER_MM * mmPerRootPx);
  const { image, scale, centre } = plain;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    const py = Math.floor(image.height / 2 + (y - side / 2) * rootPerThumb * scale);
    for (let x = 0; x < side; x++) {
      const px = Math.floor(image.width / 2 + (x - side / 2) * rootPerThumb * scale);
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
      const from = (py * image.width + px) * 4;
      data.set(image.data.subarray(from, from + 4), (y * side + x) * 4);
    }
  }
  const thumb: Rgba = { width: side, height: side, data };
  applyGrunge(thumb, s, (x, y) => [
    centre.x + (x + 0.5 - side / 2) * rootPerThumb,
    centre.y + (y + 0.5 - side / 2) * rootPerThumb,
  ]);
  return thumb;
}

/** The filter buttons, each with its thumbnail, as one radio group. */
function filterButtons(chosen: Choice, onPick: (choice: Choice) => void) {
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
        'data-filter': choice,
        'aria-checked': String(choice === chosen),
      },
      canvas,
      el('span', { text: LABELS[choice] }),
    );
    button.addEventListener('click', () => {
      for (const b of buttons) b.setAttribute('aria-checked', String(b === button));
      onPick(choice);
    });
    return button;
  });
  const element = el('div', { class: 'pe-looks pe-filters', role: 'radiogroup' });
  element.setAttribute('aria-label', 'Filter');
  element.append(...buttons);
  return { element, canvases, buttons };
}

/** What the controls open with: the step being edited, or the defaults. */
interface Start {
  choice: Choice;
  strength: number;
  levels: number;
  cut: number;
  dark: string;
  light: string;
  amount: number;
  grainMm: number;
  seed: number;
}

const fresh = (): Start => ({
  choice: 'grayscale',
  strength: FILTER_DEFAULTS.strength,
  levels: FILTER_DEFAULTS.level,
  cut: THRESHOLD_DEFAULT,
  dark: FILTER_DEFAULTS.dark,
  light: FILTER_DEFAULTS.light,
  amount: GRUNGE_DEFAULTS.amount,
  grainMm: GRUNGE_DEFAULTS.grainMm,
  seed: newSeed(),
});

function startOf(editing: EditStep | null, mmPerRootPx: number): Start {
  const start = fresh();
  if (editing?.tool === 'grunge') {
    const { amount, seed } = editing;
    return { ...start, choice: 'grunge', amount, grainMm: editing.cell * mmPerRootPx, seed };
  }
  if (editing?.tool !== 'filter') return start;
  const { filter, strength, dark, light, level } = editing;
  if (filter === 'posterize') start.levels = level;
  if (filter === 'threshold') start.cut = level;
  return { ...start, choice: filter, strength, dark, light };
}

interface Controls {
  strength: Slider;
  levels: Slider;
  cut: Slider;
  amount: Slider;
  grain: Slider;
}

/** The sliders, a double tap on each going back to its default. */
function sliders(start: Start, changed: (moving: boolean) => void): Controls {
  const d = fresh();
  const make = (id: string, label: string, range: [number, number], key: keyof Controls) =>
    slider({
      id: `pe-filter-${id}`,
      label,
      min: range[0],
      max: range[1],
      value: start[key === 'grain' ? 'grainMm' : key],
      reset: d[key === 'grain' ? 'grainMm' : key],
      decimals: Number.isInteger(range[0]) ? 0 : 1,
      onInput: changed,
    });
  return {
    strength: make('strength', 'Strength', [0, 100], 'strength'),
    levels: make('levels', 'Levels', [2, 8], 'levels'),
    cut: make('cut', 'Level', [1, 254], 'cut'),
    amount: make('amount', 'Amount', [1, 100], 'amount'),
    grain: make('grain', 'Grain (mm)', [0.2, 5], 'grain'),
  };
}

function openFilters(ctx: ToolContext): ToolPanel {
  const start = startOf(ctx.editing, ctx.mmPerRootPx);
  let choice = start.choice;
  let seed = start.seed;
  let plain: StepResult | null = null;
  let small: Rgba | null = null;
  const changed = (moving: boolean): void => {
    if (!moving) thumbs();
    ctx.requestPreview(moving);
  };
  const c = sliders(start, changed);
  const dark = colourPicker({ label: 'Dark', start: start.dark, onChange: () => changed(false) });
  const light = colourPicker({
    label: 'Light',
    start: start.light,
    onChange: () => changed(false),
  });
  const pattern = el('button', { type: 'button', class: 'btn btn-outline', text: 'New pattern' });
  pattern.addEventListener('click', () => {
    seed = newSeed();
    changed(false);
  });
  const filterOf = (name: FilterName): FilterSettings => ({
    filter: name,
    strength: c.strength.value(),
    level: name === 'threshold' ? c.cut.value() : c.levels.value(),
    dark: dark.colour(),
    light: light.colour(),
  });
  const grungeOf = (): GrungeSettings => ({
    amount: c.amount.value(),
    cell: Math.min(MAX_GRUNGE_CELL, Math.max(1, Math.round(c.grain.value() / ctx.mmPerRootPx))),
    seed,
  });
  const buttons = filterButtons(choice, (next) => {
    choice = next;
    show();
    ctx.requestPreview();
  });
  function thumbs(): void {
    if (!small || !plain) return;
    for (const [name, canvas] of buttons.canvases) {
      if (name === 'grunge') {
        paint(canvas, grungeThumb(plain, grungeOf(), ctx.mmPerRootPx));
        continue;
      }
      const pixels: Rgba = { ...small, data: small.data.slice() };
      applyFilter(pixels, filterOf(name));
      paint(canvas, pixels);
    }
  }
  const visible: Array<[HTMLElement, (choice: Choice) => boolean]> = [
    [c.strength.element, (n) => n !== 'grunge'],
    [c.levels.element, (n) => n === 'posterize'],
    [c.cut.element, (n) => n === 'threshold'],
    [dark.element, (n) => n === 'duotone'],
    [light.element, (n) => n === 'duotone'],
    [c.amount.element, (n) => n === 'grunge'],
    [c.grain.element, (n) => n === 'grunge'],
    [pattern, (n) => n === 'grunge'],
  ];
  function show(): void {
    for (const [element, shows] of visible) element.hidden = !shows(choice);
  }
  show();
  ctx.plain().then(
    (result) => {
      plain = result;
      small = shrink(result);
      thumbs();
    },
    (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'error'),
  );
  const id = ctx.editing?.id ?? crypto.randomUUID();
  const step = (): EditStep | null => {
    if (choice === 'grunge') return { id, tool: 'grunge', ...grungeOf() };
    if (c.strength.value() === 0) return null;
    return { id, tool: 'filter', ...filterOf(choice) };
  };
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      buttons.element,
      ...visible.map(([element]) => element),
    ),
    preview: step,
    apply: step,
    reset() {
      choice = 'grayscale';
      for (const b of buttons.buttons)
        b.setAttribute('aria-checked', String(b.dataset['filter'] === choice));
      c.strength.set(FILTER_DEFAULTS.strength);
      c.levels.set(FILTER_DEFAULTS.level);
      c.cut.set(THRESHOLD_DEFAULT);
      c.amount.set(GRUNGE_DEFAULTS.amount);
      c.grain.set(GRUNGE_DEFAULTS.grainMm);
      dark.set(FILTER_DEFAULTS.dark);
      light.set(FILTER_DEFAULTS.light);
      show();
      changed(false);
    },
  };
}

export const filtersTool: Tool = {
  id: 'filter',
  label: 'Filters',
  icon: 'filter',
  edits: ['grunge'],
  key: 'g',
  pans: true,
  open: openFilters,
};
