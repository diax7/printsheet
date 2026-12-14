/**
 * Background: removes a plain background by its colour. It opens with the border's colour
 * found (Auto), from the edges, at tolerance 20, with a soft edge; the colour can be picked from
 * the photo with the eyedropper, set to white or black, or typed as a hex code under More.
 */
import { checkRadio, el, icon, radioGroup, toast } from '@/editor/dom';
import {
  BACKGROUND_DEFAULTS as DEFAULTS,
  detectBorderColour,
  type BackgroundSettings,
} from '@/photo/ops/background';
import type { EditStep, StepResult } from '@/photo/types';
import { slider } from '@/photo/ui/controls';
import { eyedropper } from '@/photo/ui/eyedropper';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type BackgroundStep = Extract<EditStep, { tool: 'background' }>;
type Source = 'auto' | 'picked' | 'white' | 'black' | 'typed';

const HEX = /^#[0-9a-f]{6}$/;
const NO_BORDER = 'No background colour at the edges';

/** One colour choice: a swatch button with its name. */
function choice(source: Source, label: string, colour: string | null): HTMLButtonElement {
  return el(
    'button',
    {
      type: 'button',
      role: 'radio',
      class: 'pe-colour',
      'data-source': source,
      'aria-checked': 'false',
    },
    el('span', { class: 'pe-colour-swatch', style: colour ? `--swatch: ${colour}` : '' }),
    label,
  );
}

interface ColourRow {
  element: HTMLElement;
  /** The hex field, shown under More options. */
  hex: HTMLInputElement;
  colour(): string | null;
  /** The border colour once found (null when the border has none). */
  setFound(found: string | null, quiet: boolean): void;
  backToAuto(): void;
  dispose(): void;
}

/** Auto, Pick (the eyedropper), White, Black, and the typed code: one colour at a time. */
function colourRow(ctx: ToolContext, start: string | null, plain: () => StepResult | null) {
  let colour = start;
  let source: Source = start ? 'typed' : 'auto';
  let found: string | null = null;
  const notice = el('p', { class: 'hint', text: NO_BORDER, hidden: true });
  const auto = choice('auto', 'Auto', null);
  const swatches = [auto, choice('white', 'White', '#ffffff'), choice('black', 'Black', '#000000')];
  const pickedSwatch = el('span', { class: 'pe-colour-swatch', hidden: true });
  const pick = el(
    'button',
    { type: 'button', class: 'btn btn-outline pe-pick', 'aria-pressed': 'false' },
    icon('eyedropper'),
    pickedSwatch,
    'Pick',
  );
  const hex = el('input', {
    type: 'text',
    class: 'pe-hex',
    maxlength: 7,
    placeholder: '#ffffff',
    'aria-label': 'Background colour code',
  });
  const show = (): void => {
    for (const b of swatches)
      b.setAttribute('aria-checked', String(b.dataset['source'] === source));
    auto.disabled = found === null;
    auto
      .querySelector<HTMLElement>('.pe-colour-swatch')
      ?.style.setProperty('--swatch', found ?? '');
    hex.value = colour ?? '';
    const fromPhoto = source === 'picked' && colour !== null;
    pickedSwatch.hidden = !fromPhoto;
    pickedSwatch.style.setProperty('--swatch', fromPhoto ? colour : '');
    pick.setAttribute(
      'aria-label',
      fromPhoto ? `Pick colour from the photo, picked ${colour}` : 'Pick colour from the photo',
    );
  };
  const use = (next: Source, value: string | null): void => {
    source = next;
    colour = value;
    show();
    ctx.requestPreview();
  };
  const fixed: Record<string, string | null> = { white: '#ffffff', black: '#000000' };
  for (const b of swatches) {
    const kind = b.dataset['source'] as Source;
    b.addEventListener('click', () => use(kind, kind === 'auto' ? found : (fixed[kind] ?? null)));
  }
  hex.addEventListener('change', () => {
    const typed = hex.value.trim().toLowerCase();
    if (HEX.test(typed)) use('typed', typed);
    else hex.value = colour ?? '';
  });
  const dropper = eyedropper({
    stage: ctx.stage,
    source: plain,
    onPick: (picked) => use('picked', picked),
    onArmed: (armed) => pick.setAttribute('aria-pressed', String(armed)),
  });
  pick.addEventListener('click', () =>
    pick.getAttribute('aria-pressed') === 'true' ? dropper.disarm() : dropper.arm(),
  );
  show();
  const group = el('div', { class: 'pe-colours', role: 'radiogroup', 'aria-label': 'Colour' });
  group.append(...swatches);
  return {
    element: el(
      'div',
      { class: 'pe-field' },
      el('span', { class: 'label', text: 'Colour' }),
      el('div', { class: 'pe-colour-row' }, group, pick),
      notice,
    ),
    hex,
    colour: () => colour,
    setFound(next, quiet) {
      found = next;
      notice.hidden = next !== null || quiet;
      if (source === 'auto') colour = next;
      show();
    },
    backToAuto: () => use('auto', found),
    dispose: () => dropper.dispose(),
  } satisfies ColourRow;
}

/** More options: the colour as a typed code. */
function moreOptions(hex: HTMLInputElement): HTMLElement {
  return el(
    'details',
    { class: 'pe-more' },
    el('summary', { text: 'More options' }),
    el('label', { class: 'pe-field' }, el('span', { class: 'label', text: 'Colour code' }), hex),
  );
}

function openBackground(ctx: ToolContext): ToolPanel {
  const editing = ctx.editing?.tool === 'background' ? ctx.editing : null;
  const start: Omit<BackgroundSettings, 'colour'> = editing ?? DEFAULTS;
  let plain: StepResult | null = null;
  let mode = start.mode;
  const colours = colourRow(ctx, editing ? editing.colour : null, () => plain);
  const tolerance = slider({
    id: 'pe-bg-tolerance',
    label: 'Tolerance',
    min: 0,
    max: 100,
    value: start.tolerance,
    reset: DEFAULTS.tolerance,
    onInput: (moving) => ctx.requestPreview(moving),
  });
  const soft = el('input', { type: 'checkbox', checked: start.soft });
  soft.addEventListener('change', () => ctx.requestPreview());
  const modeChoices: Array<[BackgroundSettings['mode'], string]> = [
    ['edges', 'From edges'],
    ['everywhere', 'Everywhere'],
  ];
  const modes = radioGroup('pe-bg-mode', 'Remove', modeChoices, mode, (v) => {
    mode = v;
    ctx.requestPreview();
  });
  ctx.plain().then(
    (result) => {
      plain = result;
      colours.setFound(detectBorderColour(result.image)?.colour ?? null, editing !== null);
      ctx.requestPreview();
    },
    (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'error'),
  );
  const id = editing ? editing.id : crypto.randomUUID();
  const step = (): BackgroundStep | null => {
    const colour = colours.colour();
    if (colour === null) return null;
    return {
      id,
      tool: 'background',
      colour,
      tolerance: tolerance.value(),
      mode,
      soft: soft.checked,
    };
  };
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      colours.element,
      modes,
      tolerance.element,
      el('label', { class: 'checkbox' }, soft, 'Soft edge'),
      moreOptions(colours.hex),
    ),
    preview: step,
    apply: step,
    reset() {
      tolerance.set(DEFAULTS.tolerance);
      soft.checked = DEFAULTS.soft;
      mode = DEFAULTS.mode;
      checkRadio(modes, mode);
      colours.backToAuto();
    },
    dispose: () => colours.dispose(),
  };
}

export const backgroundTool: Tool = {
  id: 'background',
  label: 'Background',
  icon: 'background',
  key: 'b',
  pans: true,
  open: openBackground,
};
