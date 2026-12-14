/**
 * The quantity counter of a design's row (minus, the number, plus), used by the design list and
 * the right panel, and the "Quantity…" dialog of the action bar's menu. All of them go through
 * `changeQuantity`, so they follow the same rules (whole numbers from 1 to the limit, the design
 * limit, locked copies kept).
 */
import { groupDesigns, groupKey, MAX_QUANTITY, type DesignGroup } from '@/model/groups';
import { roomForDesigns } from '@/model/ops';
import { changeQuantity } from '@/editor/actions';
import { byId, el, icon, readNumber } from '@/editor/dom';
import type { Store } from '@/store/store';

/** Marks a control so the list can put the focus back on it after drawing again. */
export const PART = 'data-part';

function stepButton(
  part: 'qty-less' | 'qty-more',
  label: string,
  title: string,
): HTMLButtonElement {
  return el(
    'button',
    { type: 'button', class: 'qty-step', [PART]: part, 'aria-label': label, title },
    icon(part === 'qty-less' ? 'minus' : 'plus'),
  );
}

/**
 * Minus, the number (type to set it) and plus for one row.
 *
 * Args:
 *   store: The app store.
 *   group: The row's copies.
 *   compact: Smaller buttons for the design list on a computer (a phone always gets 44 px).
 */
export function quantityControl(store: Store, group: DesignGroup, compact = false): HTMLElement {
  const { sheet } = store.get();
  const count = group.ids.length;
  const name = group.top.name;
  // Minus stays usable above 1 even when only locked copies are left: pressing it says why
  // nothing went, which a disabled button could not do on a phone.
  const less = stepButton('qty-less', `One less ${name}`, 'One less');
  less.disabled = count <= 1;
  const more = stepButton('qty-more', `One more ${name}`, 'One more');
  more.disabled = roomForDesigns(sheet) === 0;
  const input = el('input', {
    type: 'number',
    class: 'qty-input',
    [PART]: 'qty-input',
    min: '1',
    max: String(count + MAX_QUANTITY),
    step: '1',
    inputmode: 'numeric',
    value: String(count),
    'aria-label': `Quantity of ${name}`,
  });
  const set = (target: number): void => {
    if (!changeQuantity(store, group.key, target)) input.value = String(count);
  };
  less.addEventListener('click', () => set(count - 1));
  more.addEventListener('click', () => set(count + 1));
  input.addEventListener('change', () => set(readNumber(input) ?? Number.NaN));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      set(readNumber(input) ?? Number.NaN);
    } else if (event.key === 'Escape') {
      input.value = String(count);
      input.blur();
    }
  });
  const control = el(
    'div',
    {
      class: `qty${compact ? ' qty-compact' : ''}`,
      role: 'group',
      'aria-label': `Quantity of ${name}`,
    },
    less,
    input,
    more,
  );
  // The counter sits inside a design row: its clicks must not also choose the row. Its keys go on
  // to the app (Ctrl+Z still undoes); the list leaves keys from the counter alone.
  control.addEventListener('click', (event) => event.stopPropagation());
  return control;
}

/** Asks for the quantity of the row a design belongs to, then sets it. */
export function openQuantityDialog(store: Store, designId: string): void {
  const design = store.get().sheet.designs.find((d) => d.id === designId);
  if (!design) return;
  const key = groupKey(design);
  const have = groupDesigns(store.get().sheet.designs).find((g) => g.key === key)?.ids.length ?? 1;
  const dialog = byId<HTMLDialogElement>('quantity-dialog');
  const count = el('input', {
    type: 'number',
    id: 'quantity-count',
    min: '1',
    max: String(have + MAX_QUANTITY),
    step: '1',
    value: String(have),
    inputmode: 'numeric',
    'aria-label': 'Quantity',
  });
  const cancel = el('button', { class: 'btn btn-outline', type: 'button', text: 'Cancel' });
  cancel.addEventListener('click', () => dialog.close());
  const form = el(
    'form',
    {},
    el(
      'div',
      { class: 'dialog-body' },
      el('h2', { id: 'quantity-title', text: `Quantity of "${design.name}"` }),
      el('label', { class: 'field' }, el('span', { text: 'Quantity' }), count),
    ),
    el(
      'div',
      { class: 'dialog-actions' },
      cancel,
      el('button', { class: 'btn btn-primary', type: 'submit', text: 'Set quantity' }),
    ),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const target = readNumber(count) ?? Number.NaN;
    if (target === have || changeQuantity(store, key, target)) dialog.close();
    else count.setAttribute('aria-invalid', 'true');
  });
  dialog.replaceChildren(form);
  dialog.showModal();
  count.select();
}
