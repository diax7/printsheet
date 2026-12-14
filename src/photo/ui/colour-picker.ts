/**
 * One colour for a tool: White and Black, the eyedropper when the tool can pick from the photo,
 * and the hex code. Recolour, Outline and the Duotone filter use it.
 */
import { el, icon } from '@/editor/dom';
import type { StepResult } from '@/photo/types';
import { eyedropper } from '@/photo/ui/eyedropper';
import type { StageView } from '@/photo/ui/stage';

const HEX = /^#[0-9a-f]{6}$/;

const PRESETS: ReadonlyArray<[string, string]> = [
  ['White', '#ffffff'],
  ['Black', '#000000'],
];

export interface ColourPickerOptions {
  /** The field's label, also naming the code field for screen readers. */
  label: string;
  start: string;
  onChange(): void;
  /** The photo to pick from: with it, the row has the eyedropper. */
  pickFrom?: { stage: StageView; source(): StepResult | null };
}

export interface ColourPicker {
  element: HTMLElement;
  colour(): string;
  set(hex: string): void;
  dispose(): void;
}

function presetButton(label: string, hex: string): HTMLButtonElement {
  return el(
    'button',
    { type: 'button', role: 'radio', class: 'pe-colour', 'aria-checked': 'false' },
    el('span', { class: 'pe-colour-swatch', style: `--swatch: ${hex}` }),
    label,
  );
}

/** The Pick button and its eyedropper, or nothing when the tool has no photo to pick from. */
function pickButton(o: ColourPickerOptions, use: (hex: string) => void) {
  if (!o.pickFrom) return null;
  const swatch = el('span', { class: 'pe-colour-swatch', hidden: true });
  const button = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-outline pe-pick',
      'aria-pressed': 'false',
      'aria-label': `Pick ${o.label.toLowerCase()} from the photo`,
    },
    icon('eyedropper'),
    swatch,
    'Pick',
  );
  const dropper = eyedropper({
    stage: o.pickFrom.stage,
    source: o.pickFrom.source,
    onPick: use,
    onArmed: (armed) => button.setAttribute('aria-pressed', String(armed)),
  });
  button.addEventListener('click', () =>
    button.getAttribute('aria-pressed') === 'true' ? dropper.disarm() : dropper.arm(),
  );
  /** Shows a colour that is not one of the presets on the button. */
  const show = (custom: string | null): void => {
    swatch.hidden = custom === null;
    swatch.style.setProperty('--swatch', custom ?? '');
  };
  return { button, show, dispose: () => dropper.dispose() };
}

export function colourPicker(o: ColourPickerOptions): ColourPicker {
  let colour = o.start;
  const presets = PRESETS.map(([label, hex]) => ({ hex, button: presetButton(label, hex) }));
  const hex = el('input', {
    type: 'text',
    class: 'pe-hex',
    maxlength: 7,
    placeholder: '#ffffff',
    'aria-label': `${o.label} code`,
  });
  const show = (): void => {
    for (const p of presets) p.button.setAttribute('aria-checked', String(p.hex === colour));
    hex.value = colour;
    pick?.show(presets.some((p) => p.hex === colour) ? null : colour);
  };
  const use = (next: string): void => {
    colour = next;
    show();
    o.onChange();
  };
  const pick = pickButton(o, use);
  for (const p of presets) p.button.addEventListener('click', () => use(p.hex));
  hex.addEventListener('change', () => {
    const typed = hex.value.trim().toLowerCase();
    if (HEX.test(typed)) use(typed);
    else hex.value = colour;
  });
  show();
  const group = el('div', { class: 'pe-colours', role: 'radiogroup', 'aria-label': o.label });
  group.append(...presets.map((p) => p.button));
  const row = el('div', { class: 'pe-colour-row' }, group);
  if (pick) row.append(pick.button);
  row.append(hex);
  return {
    element: el('div', { class: 'pe-field' }, el('span', { class: 'label', text: o.label }), row),
    colour: () => colour,
    set(next) {
      colour = next;
      show();
    },
    dispose: () => pick?.dispose(),
  };
}
