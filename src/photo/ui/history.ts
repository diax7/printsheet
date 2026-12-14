/**
 * The History list: every step by name, newest first. Tapping a step shows the image as it was
 * after that step; each step can be edited (its tool reopens with its settings) or removed; and
 * "Back to original" removes them all. Each change is one undoable step of the editor.
 */
import { el } from '@/editor/dom';
import type { HalftoneSettings } from '@/photo/halftone';
import { FILTER_LABELS } from '@/photo/ops/colour';
import { LOOK_NAMES } from '@/photo/shirts';
import type { EditStep } from '@/photo/types';

export interface HistoryActions {
  /** Shows the image after the first `count` steps; null shows them all again. */
  preview(count: number | null): void;
  edit(index: number): void;
  remove(index: number): void;
  backToOriginal(): void;
  editHalftone(): void;
  removeHalftone(): void;
  editUpscale(): void;
  removeUpscale(): void;
}

/** The edit's settings beside the steps, each shown above them. */
export interface EditSettings {
  halftone: HalftoneSettings | null;
  upscale: 1 | 2;
}

/** The names History shows for the steps that have one fixed name. */
const NAMES: Partial<Record<EditStep['tool'], string>> = {
  crop: 'Crop',
  adjust: 'Adjust',
  background: 'Remove background',
  edges: 'Edges',
  knockout: 'Knockout',
  transparency: 'Fix transparency',
  area: 'Erase area',
  specks: 'Remove faint specks',
  grunge: 'Grunge',
  outline: 'Outline',
};

type StepOf<T extends EditStep['tool']> = Extract<EditStep, { tool: T }>;

/** The names of the steps named by their settings. */
const NAMED_BY: { [T in EditStep['tool']]?: (step: StepOf<T>) => string } = {
  brush: (step) => (step.mode === 'erase' ? 'Erase' : 'Restore'),
  recolour: (step) => (step.mode === 'invert' ? 'Invert' : 'Recolour'),
  filter: (step) => FILTER_LABELS[step.filter],
  turn: (step) => {
    if (step.quarter === 0) return 'Flip';
    return step.flipX || step.flipY ? 'Rotate and flip' : 'Rotate';
  },
};

export function stepLabel(step: EditStep): string {
  const named = NAMED_BY[step.tool] as ((s: EditStep) => string) | undefined;
  return NAMES[step.tool] ?? named?.(step) ?? step.tool;
}

/**
 * Whether a step's tool can reopen with its settings. Turns have no settings to change, a
 * stroke or a tap is redrawn, not edited, and specks come only from Fix for print.
 */
const NOT_EDITABLE: ReadonlySet<EditStep['tool']> = new Set(['turn', 'brush', 'area', 'specks']);
const editable = (step: EditStep): boolean => !NOT_EDITABLE.has(step.tool);

function row(
  label: string,
  count: number,
  shown: number | null,
  actions: HistoryActions,
  ...extra: HTMLElement[]
): HTMLElement {
  const pressed = shown === count;
  const pick = el('button', {
    type: 'button',
    class: 'pe-step-pick',
    'aria-pressed': String(pressed),
    text: label,
    title: pressed ? 'Show the latest result again' : 'Show the image at this step',
  });
  pick.addEventListener('click', () => actions.preview(pressed ? null : count));
  return el('li', { class: 'pe-step', 'data-count': count }, pick, ...extra);
}

function small(text: string, label: string, run: () => void): HTMLButtonElement {
  const b = el('button', {
    type: 'button',
    class: 'btn btn-quiet pe-step-btn',
    text,
    'aria-label': label,
  });
  b.addEventListener('click', run);
  return b;
}

/** A setting's row on top of every step: it applies to the whole result, not at a place. */
function settingRow(kind: string, label: string, edit: () => void, remove: () => void) {
  return el(
    'li',
    { class: `pe-step pe-step-${kind}` },
    el('span', { class: 'pe-step-name', text: label }),
    small('Edit', `Edit ${kind}`, edit),
    small('Remove', `Remove ${kind}`, remove),
  );
}

/** The rows of the settings that are on: the halftone, then the upscale. */
function settingRows(settings: EditSettings, actions: HistoryActions): HTMLElement[] {
  const rows: HTMLElement[] = [];
  const { halftone, upscale } = settings;
  if (halftone) {
    const label = `Halftone: ${LOOK_NAMES[halftone.look]}`;
    rows.push(settingRow('halftone', label, actions.editHalftone, actions.removeHalftone));
  }
  if (upscale === 2) {
    rows.push(settingRow('upscale', 'Upscale 2x', actions.editUpscale, actions.removeUpscale));
  }
  return rows;
}

/**
 * Fills `list` with the steps, and the settings above them; `shown` is the step count being
 * previewed, if any.
 */
export function renderHistory(
  list: HTMLElement,
  steps: readonly EditStep[],
  shown: number | null,
  actions: HistoryActions,
  settings: EditSettings = { halftone: null, upscale: 1 },
): void {
  const rows = steps
    .map((step, index) => {
      const label = stepLabel(step);
      const edit = editable(step)
        ? [small('Edit', `Edit ${label}, step ${index + 1}`, () => actions.edit(index))]
        : [];
      const remove = small('Remove', `Remove ${label}, step ${index + 1}`, () =>
        actions.remove(index),
      );
      return row(label, index + 1, shown, actions, ...edit, remove);
    })
    .toReversed();
  const back = el('button', {
    type: 'button',
    class: 'btn btn-quiet pe-step-btn',
    text: 'Back to original',
    disabled: steps.length === 0,
  });
  back.addEventListener('click', () => actions.backToOriginal());
  list.replaceChildren(
    ...settingRows(settings, actions),
    ...rows,
    row('Original', 0, shown, actions, back),
  );
}
