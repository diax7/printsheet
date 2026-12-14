/**
 * The "Print size" chip strip in the right panel and the Print sizes dialog. A chip gives the
 * chosen designs a common print width in one tap (one undo step), each at its own proportions.
 * The dialog saves the user's own sizes and hides built-ins a shop never prints.
 */
import {
  applyPrintSize,
  BUILT_IN_PRINT_SIZES,
  matchesPrintSize,
  type PrintSize,
} from '@/model/print-sizes';
import { MAX_SIZE_MM, MAX_WIDTH_MM, MIN_SIZE_MM, type Design } from '@/model/types';
import { byId, el, readNumber, toast } from '@/editor/dom';
import { PART } from '@/editor/quantity';
import { shownPrintSizes, type Prefs } from '@/prefs';
import type { Store } from '@/store/store';

export interface PrefsAccess {
  get(): Prefs;
  set(next: Prefs): void;
}

/** Millimetres as the shortest cm text: 280 → "28", 75 → "7.5". */
const cm = (mm: number): string => String(Math.round(mm) / 10);

function sizeTitle(size: PrintSize): string {
  const cap = size.maxHeightMm === undefined ? '' : `, at most ${cm(size.maxHeightMm)} cm high`;
  return `${cm(size.widthMm)} cm wide${cap}`;
}

function applyChip(store: Store, ids: readonly string[], size: PrintSize): void {
  const result = applyPrintSize(store.get().sheet, ids, size);
  if (result.refused) {
    toast(
      `${size.name} would make a design smaller than ${MIN_SIZE_MM / 10} cm or larger than ${MAX_SIZE_MM / 10} cm.`,
      'error',
    );
    return;
  }
  if (result.changed === 0) {
    toast('Locked designs were kept. Unlock them to change the size.');
    return;
  }
  store.commit(result.sheet);
  if (result.kept) {
    toast(
      `${result.kept} locked ${result.kept === 1 ? 'design kept its' : 'designs kept their'} size.`,
    );
  }
}

/** Keep the highlighted chip in view inside its strip, without moving the page. */
function scrollToPressed(strip: HTMLElement): void {
  requestAnimationFrame(() => {
    const pressed = strip.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!pressed) return;
    strip.scrollLeft = pressed.offsetLeft - (strip.clientWidth - pressed.offsetWidth) / 2;
  });
}

/**
 * The chip strip for `ids`. `disabled` mirrors the size fields (a locked design, or a row with a
 * locked copy); `saveFrom` is the design whose size "+ Save size" offers (one design or a row).
 */
export function printSizeChips(
  store: Store,
  prefs: PrefsAccess,
  ids: readonly string[],
  opts: { disabled: boolean; saveFrom: Design | null },
): HTMLElement {
  const chosen = new Set(ids);
  const designs = store.get().sheet.designs.filter((d) => chosen.has(d.id));
  const chips = shownPrintSizes(prefs.get()).map((size) => {
    const chip = el(
      'button',
      {
        class: 'size-chip',
        type: 'button',
        title: sizeTitle(size),
        'aria-pressed': String(matchesPrintSize(designs, size)),
        'data-size': size.id,
        [PART]: `size:${size.id}`,
        disabled: opts.disabled,
      },
      size.name,
      el('span', { class: 'size-chip-cm', text: cm(size.widthMm) }),
    );
    chip.addEventListener('click', () => applyChip(store, ids, size));
    return chip;
  });
  const extra: HTMLButtonElement[] = [];
  const from = opts.saveFrom;
  if (from) {
    const save = el('button', {
      class: 'size-chip size-chip-quiet',
      type: 'button',
      text: '+ Save size',
      disabled: opts.disabled,
    });
    save.addEventListener('click', () => openPrintSizesDialog(prefs, from.widthMm));
    extra.push(save);
  }
  const manage = el('button', {
    class: 'size-chip size-chip-quiet',
    type: 'button',
    text: 'Manage sizes',
  });
  manage.addEventListener('click', () => openPrintSizesDialog(prefs));
  extra.push(manage);
  const strip = el('div', { class: 'size-strip' }, ...chips, ...extra);
  scrollToPressed(strip);
  return el(
    'div',
    { class: 'print-sizes', role: 'group', 'aria-label': 'Print size' },
    el('p', { class: 'label', text: 'Print size' }),
    strip,
  );
}

/** A length typed in cm as mm, when it is one a saved size may have (the range prefs keep). */
function readLength(input: HTMLInputElement): number | null {
  const value = readNumber(input);
  if (value === null) return null;
  const mm = Math.round(value * 10 * 100) / 100;
  return mm >= 1 && mm <= MAX_WIDTH_MM ? mm : null;
}

function saveForm(
  prefs: PrefsAccess,
  widthMm: number | undefined,
  redraw: () => void,
): HTMLElement {
  const name = el('input', {
    type: 'text',
    id: 'print-size-name',
    maxlength: '60',
    placeholder: 'For example: Pocket',
    'aria-label': 'Size name',
  });
  const width = el('input', {
    type: 'number',
    id: 'print-size-width',
    step: '0.1',
    inputmode: 'decimal',
    'aria-label': 'Width in cm',
    value: widthMm === undefined ? '' : cm(widthMm),
  });
  const cap = el('input', {
    type: 'number',
    id: 'print-size-cap',
    step: '0.1',
    inputmode: 'decimal',
    'aria-label': 'Largest height in cm (optional)',
  });
  const save = el('button', { class: 'btn btn-primary', type: 'button', text: 'Save size' });
  save.addEventListener('click', () => {
    const label = name.value.trim().slice(0, 60);
    const w = readLength(width);
    const h = cap.value.trim() === '' ? undefined : readLength(cap);
    const bad = !label ? name : w === null ? width : h === null ? cap : null;
    if (bad || w === null || h === null) {
      bad?.setAttribute('aria-invalid', 'true');
      bad?.focus();
      if (bad !== name) toast(`Enter a size from 0.1 to ${MAX_WIDTH_MM / 10} cm.`, 'error');
      return;
    }
    const current = prefs.get();
    const own: PrintSize = {
      id: `s-${crypto.randomUUID().slice(0, 8)}`,
      name: label,
      widthMm: w,
      ...(h === undefined ? {} : { maxHeightMm: h }),
      builtIn: false,
    };
    prefs.set({ ...current, printSizes: [...current.printSizes, own] });
    toast(`Saved size "${label}".`);
    redraw();
  });
  return el(
    'div',
    { class: 'print-size-form' },
    el('label', { class: 'field' }, el('span', { text: 'Name' }), name),
    el(
      'div',
      { class: 'grid-2' },
      el('label', { class: 'field' }, el('span', { text: 'Width (cm)' }), width),
      el('label', { class: 'field' }, el('span', { text: 'Largest height (cm)' }), cap),
    ),
    save,
  );
}

function ownList(prefs: PrefsAccess): HTMLElement | null {
  const own = prefs.get().printSizes;
  if (!own.length) return null;
  return el(
    'ul',
    { class: 'print-size-list', 'aria-label': 'Your sizes' },
    ...own.map((size) => {
      const remove = el('button', {
        class: 'btn btn-quiet',
        type: 'button',
        text: 'Delete',
        'aria-label': `Delete ${size.name}`,
      });
      remove.addEventListener('click', () => {
        const current = prefs.get();
        prefs.set({ ...current, printSizes: current.printSizes.filter((s) => s.id !== size.id) });
        remove.closest('li')?.remove();
      });
      return el(
        'li',
        {},
        el('span', { text: size.name }),
        el('span', { class: 'hint', text: sizeTitle(size) }),
        remove,
      );
    }),
  );
}

function builtInList(prefs: PrefsAccess): HTMLElement {
  const hidden = new Set(prefs.get().hiddenPrintSizes);
  return el(
    'ul',
    { class: 'print-size-list', 'aria-label': 'Built-in sizes' },
    ...BUILT_IN_PRINT_SIZES.map((size) => {
      const show = el('input', { type: 'checkbox', checked: !hidden.has(size.id) });
      show.addEventListener('change', () => {
        const current = prefs.get();
        const rest = current.hiddenPrintSizes.filter((id) => id !== size.id);
        prefs.set({
          ...current,
          hiddenPrintSizes: show.checked ? rest : [...rest, size.id],
        });
      });
      return el(
        'li',
        {},
        el('label', { class: 'checkbox' }, show, `Show ${size.name}`),
        el('span', { class: 'hint', text: sizeTitle(size) }),
      );
    }),
  );
}

/** The Print sizes dialog; `widthMm` fills the form from a design ("+ Save size"). */
export function openPrintSizesDialog(prefs: PrefsAccess, widthMm?: number): void {
  const dialog = byId<HTMLDialogElement>('print-sizes-dialog');
  const close = el('button', { class: 'btn btn-outline', type: 'button', text: 'Close' });
  close.addEventListener('click', () => dialog.close());
  const draw = (fill?: number): void => {
    const own = ownList(prefs);
    dialog.replaceChildren(
      el(
        'div',
        { class: 'dialog-body' },
        el('h2', { id: 'print-sizes-title', text: 'Print sizes' }),
        saveForm(prefs, fill, () => draw()),
        own ? el('h3', { class: 'label', text: 'Your sizes' }) : null,
        own,
        el('h3', { class: 'label', text: 'Built-in sizes' }),
        builtInList(prefs),
      ),
      el('div', { class: 'dialog-actions' }, close),
    );
  };
  draw(widthMm);
  if (!dialog.open) dialog.showModal();
  byId<HTMLInputElement>('print-size-name').focus();
}
