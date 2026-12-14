/**
 * The History list: every step by name, newest first. Tapping a step shows the image as it was
 * after that step; each step can be edited (its tool reopens with its settings) or removed; and
 * "Back to original" removes them all. Each change is one undoable step of the editor.
 */
import { el } from '@/editor/dom';
import type { HalftoneSettings } from '@/photo/halftone';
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
};

export function stepLabel(step: EditStep): string {
  const name = NAMES[step.tool];
  if (name) return name;
  if (step.tool === 'brush') return step.mode === 'erase' ? 'Erase' : 'Restore';
  if (step.tool !== 'turn') return step.tool;
  const flipped = step.flipX || step.flipY;
  if (step.quarter === 0) return 'Flip';
  return flipped ? 'Rotate and flip' : 'Rotate';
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

/** The halftone on top of every step: it is the design's, so it has no place in the order. */
function halftoneRow(halftone: HalftoneSettings, actions: HistoryActions): HTMLElement {
  const label = `Halftone: ${LOOK_NAMES[halftone.look]}`;
  return el(
    'li',
    { class: 'pe-step pe-step-halftone' },
    el('span', { class: 'pe-step-name', text: label }),
    small('Edit', 'Edit halftone', () => actions.editHalftone()),
    small('Remove', 'Remove halftone', () => actions.removeHalftone()),
  );
}

/**
 * Fills `list` with the steps, and the halftone above them; `shown` is the step count being
 * previewed, if any.
 */
export function renderHistory(
  list: HTMLElement,
  steps: readonly EditStep[],
  shown: number | null,
  actions: HistoryActions,
  halftone: HalftoneSettings | null = null,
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
  const top = halftone ? [halftoneRow(halftone, actions)] : [];
  list.replaceChildren(...top, ...rows, row('Original', 0, shown, actions, back));
}
