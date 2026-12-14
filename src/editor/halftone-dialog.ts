/**
 * "Halftone…" for one design or many: one look, on one shirt colour, applied to every chosen
 * design in one undo step, or taken off again with None. It works on vector designs too (the
 * export screens their print-size drawing), which the Photo Editor does not open.
 */
import { byId, el, radioGroup } from '@/editor/dom';
import { setHalftone } from '@/model/ops';
import type { Design } from '@/model/types';
import { LOOKS, lookSettings, type HalftoneLook, type HalftoneSettings } from '@/photo/halftone';
import { DEFAULT_SHIRT, LOOK_NAMES, SHIRT_COLOURS } from '@/photo/shirts';
import { loadPrefs } from '@/prefs';
import type { Store } from '@/store/store';

type Choice = HalftoneLook | 'none';

/**
 * The settings to write for `look`: the first design's own settings when it already has that
 * look (so its More options survive a change of shirt), else the look's defaults.
 */
export function chosenSettings(
  look: HalftoneLook,
  shirt: string,
  first: Design | undefined,
  minDotMm: number,
): HalftoneSettings {
  const current = first?.halftone;
  if (current?.look === look) return { ...current, shirt };
  return lookSettings(look, shirt, minDotMm);
}

/** Chips for the shirt colour, plus a colour field for any other shirt. */
export function shirtPicker(value: string, onChange: (hex: string) => void): HTMLElement {
  const custom = el('input', {
    type: 'color',
    class: 'shirt-custom',
    value,
    'aria-label': 'Other shirt colour',
    title: 'Other shirt colour',
  });
  const chips = SHIRT_COLOURS.map(([hex, name]) => {
    const chip = el('button', {
      type: 'button',
      class: 'shirt-chip',
      role: 'radio',
      'data-shirt': hex,
      'aria-label': `${name} shirt`,
      title: `${name} shirt`,
      style: `--shirt: ${hex}`,
    });
    chip.addEventListener('click', () => pick(hex));
    return chip;
  });
  const pick = (hex: string): void => {
    for (const chip of chips)
      chip.setAttribute('aria-checked', String(chip.dataset['shirt'] === hex));
    custom.value = hex;
    onChange(hex);
  };
  custom.addEventListener('input', () => pick(custom.value));
  for (const chip of chips)
    chip.setAttribute('aria-checked', String(chip.dataset['shirt'] === value));
  return el(
    'div',
    { class: 'shirt-picker', role: 'radiogroup', 'aria-label': 'Shirt colour' },
    ...chips,
    custom,
  );
}

/**
 * Opens the dialog for the designs `ids`; Apply commits one undo step. `onClose` runs once when
 * it closes, by Apply or Cancel (the export preflight reopens the export dialog then).
 */
export function openHalftoneDialog(
  store: Store,
  ids: readonly string[],
  onClose?: () => void,
): void {
  const chosen = store.get().sheet.designs.filter((d) => ids.includes(d.id));
  const first = chosen[0];
  if (!first) return;
  let look: Choice = first.halftone?.look ?? 'clean-fades';
  let shirt = first.halftone?.shirt ?? DEFAULT_SHIRT;
  const dialog = byId<HTMLDialogElement>('halftone-dialog');
  const choices: Array<[Choice, string]> = [
    ['none', 'None'],
    ...(Object.keys(LOOKS) as HalftoneLook[]).map((l): [Choice, string] => [l, LOOK_NAMES[l]]),
  ];
  const note = el('p', { class: 'hint', text: 'Print the test strip first.' });
  const shirtRow = el(
    'div',
    { class: 'field' },
    el('span', { text: 'Shirt colour' }),
    shirtPicker(shirt, (hex) => (shirt = hex)),
  );
  const sync = (): void => {
    note.hidden = look !== 'fine-detail';
    // Only the looks that screen every colour fade toward the shirt.
    shirtRow.hidden = look === 'none' || LOOKS[look].mode !== 'whole';
  };
  const cancel = el('button', { class: 'btn btn-outline', type: 'button', text: 'Cancel' });
  cancel.addEventListener('click', () => dialog.close());
  const title =
    chosen.length > 1 ? `Halftone for ${chosen.length} designs` : `Halftone for "${first.name}"`;
  const form = el(
    'form',
    {},
    el(
      'div',
      { class: 'dialog-body' },
      el('h2', { id: 'halftone-title', text: title }),
      el(
        'div',
        { class: 'field' },
        el('span', { text: 'Look' }),
        radioGroup('look', 'Look', choices, look, (v) => {
          look = v;
          sync();
        }),
      ),
      note,
      shirtRow,
    ),
    el(
      'div',
      { class: 'dialog-actions' },
      cancel,
      el('button', { class: 'btn btn-primary', type: 'submit', text: 'Apply' }),
    ),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const settings =
      look === 'none' ? null : chosenSettings(look, shirt, first, loadPrefs().smallestDotMm);
    store.commit(setHalftone(store.get().sheet, ids, settings));
    dialog.close();
  });
  sync();
  dialog.replaceChildren(form);
  if (onClose) dialog.addEventListener('close', onClose, { once: true });
  dialog.showModal();
}
