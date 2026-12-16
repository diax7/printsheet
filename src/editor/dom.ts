/**
 * Small DOM helpers. Text always goes in through textContent, never innerHTML, so names that
 * come from files (image names, project files) cannot inject markup.
 */

const PATHS: Record<string, string> = {
  add: 'M12 5v14M5 12h14',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2',
  'chevron-down': 'M6 9l6 6 6-6',
  minus: 'M5 12h14',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  grid: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  arrange: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z',
  export: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  'rotate-left': 'M3 2v6h6M3.5 13a9 9 0 1 0 2.1-9.4L3 8',
  'rotate-right': 'M21 2v6h-6M20.5 13a9 9 0 1 1-2.1-9.4L21 8',
  'flip-h': 'M12 3v18M8 7 3 12l5 5V7zM16 7l5 5-5 5V7z',
  'flip-v': 'M3 12h18M7 8l5-5 5 5H7zM7 16l5 5 5-5H7z',
  duplicate: 'M8 8h12v12H8zM4 16V4h12',
  copy: 'M9 3h6v3H9zM8 4.5H5V21h14V4.5h-3M9 12h6M9 16h4',
  paste: 'M9 3h6v3H9zM8 4.5H5V21h14V4.5h-3M12 10v7M9 14l3 3 3-3',
  delete: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  unlock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2',
  forward: 'M8 8h12v12H8zM4 4h12v4M4 4v12h4',
  back: 'M4 4h12v12H4zM8 16v4h12V8h-4',
  'align-left': 'M4 3v18M8 7h12v4H8zM8 14h7v4H8z',
  'align-center': 'M12 3v18M6 7h12v4H6zM8.5 14h7v4h-7z',
  'align-right': 'M20 3v18M4 7h12v4H4zM9 14h7v4H9z',
  'align-top': 'M3 4h18M7 8h4v12H7zM14 8h4v7h-4z',
  'align-middle': 'M3 12h18M7 6h4v12H7zM14 8.5h4v7h-4z',
  'align-bottom': 'M3 20h18M7 4h4v12H7zM14 9h4v7h-4z',
  'distribute-h': 'M4 3v18M20 3v18M9 8h6v8H9z',
  'distribute-v': 'M3 4h18M3 20h18M8 9h8v6H8z',
  warning: 'M12 3 2 21h20L12 3zM12 10v5M12 18h.01',
  close: 'M6 6l12 12M18 6 6 18',
  copies: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  resize: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  'fit-width': 'M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  sheet: 'M6 3h12v18H6zM9 7h6M9 11h6M9 15h3',
  photo: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M16 8.5v.01',
  crop: 'M6 2v14h14M2 6h14v14',
  adjust: 'M4 6h9M17 6h3M15 4v4M4 12h3M11 12h9M9 10v4M4 18h11M19 18h1M17 16v4',
  history: 'M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2',
  compare: 'M12 3v18M4 5h16v14H4z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  halftone: 'M6 6h.01M12 6h.01M18 6h.01M9 12h.01M15 12h.01M6 18h.01M12 18h.01M18 18h.01',
  background: 'M4 4h16v16H4zM4 20 20 4M4 12l8-8M12 20l8-8',
  edges: 'M4 4h16v16H4zM8 8h8v8H8z',
  knockout: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8',
  transparency: 'M4 4h16v16H4zM4 12h8v8M12 4v8h8',
  eyedropper: 'M15 4l5 5-2 2-5-5zM14 7l-9 9v4h4l9-9',
  erase: 'M16 3l5 5-11 11H5l-2-2 11-11zM9 19h12M10 9l5 5',
  fix: 'M4 20 15 9M15 3v3M15 12v3M9 6h3M18 6h3M17 4l1.5-1.5M12.5 8.5 11 10',
  outline:
    'M12 5c4 0 7 3 7 7s-3 7-7 7-7-3-7-7 3-7 7-7zM12 2c5.5 0 10 4.5 10 10s-4.5 10-10 10S2 17.5 2 12 6.5 2 12 2z',
  upscale: 'M4 13h7v7H4zM13 11l7-7M15 4h5v5',
  recolour: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11zM9 15a3 3 0 0 0 3 3',
  filter: 'M9 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 10a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
};

/** An inline SVG icon (stroke style). Unknown names render nothing. */
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const d = PATHS[name];
  if (d) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** Put the icon named in `data-icon` at the start of every such element under `root`. */
export function hydrateIcons(root: ParentNode): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-icon]')) {
    if (element.querySelector('svg')) continue;
    element.prepend(icon(element.dataset['icon'] ?? ''));
  }
}

type Attrs = Record<string, string | number | boolean | undefined>;

/** Create an element with attributes and children (strings become text nodes). */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (key === 'class') element.className = String(value);
    else if (key === 'text') element.textContent = String(value);
    else element.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child);
  }
  return element;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page is missing #${id}`);
  return element as T;
}

/** A dialog covers the editor: a `<dialog>` or the Photo Editor (an aria-modal element). */
export function modalOpen(): boolean {
  return document.querySelector('dialog[open], [aria-modal="true"]') !== null;
}

/** True while the user is typing in a field, so keyboard shortcuts stay out of the way. */
export function isTyping(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  return active.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName);
}

export function toast(
  message: string,
  kind: 'info' | 'error' = 'info',
  timeoutMs = kind === 'error' ? 9000 : 3500,
  action?: { label: string; run: () => void },
): void {
  const host = byId('toasts');
  const close = el('button', { type: 'button', 'aria-label': 'Dismiss' }, icon('close'));
  const actionButton = action
    ? el('button', { type: 'button', class: 'toast-action', text: action.label })
    : null;
  const item = el(
    'div',
    {
      class: `toast ${kind}${action ? ' has-action' : ''}`,
      role: kind === 'error' ? 'alert' : 'status',
    },
    el('span', { text: message }),
    ...(actionButton ? [actionButton] : []),
    close,
  );
  const remove = (): void => item.remove();
  close.addEventListener('click', remove);
  actionButton?.addEventListener('click', () => {
    remove();
    action?.run();
  });
  host.append(item);
  window.setTimeout(remove, timeoutMs);
}

/**
 * Removes the toasts that offer an action on the sheet. A full-screen editor opening makes them
 * stale: they would cover its controls, and their action would change the sheet under it.
 */
export function dismissActionToasts(): void {
  for (const item of byId('toasts').querySelectorAll('.toast.has-action')) item.remove();
}

/** Commit a typed number when it is in range; mark the field invalid otherwise. */
export function bindNumber(
  input: HTMLInputElement,
  min: number,
  max: number,
  apply: (value: number) => void,
): void {
  input.addEventListener('change', () => {
    const value = readNumber(input);
    if (value === null || value < min || value > max) {
      input.setAttribute('aria-invalid', 'true');
      input.title = `Enter a number from ${min} to ${max}`;
      return;
    }
    input.removeAttribute('aria-invalid');
    input.title = '';
    apply(value);
  });
}

/** Read a number input; null when it is empty or not a number. */
export function readNumber(input: HTMLInputElement): number | null {
  const value = Number.parseFloat(input.value.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/** Set an input's value unless the user is editing it right now (keeps the cursor in place). */
export function setInputValue(input: HTMLInputElement, value: string): void {
  if (document.activeElement === input) return;
  if (input.value !== value) input.value = value;
  input.removeAttribute('aria-invalid');
}

/** Ask a yes/no question in the app's own dialog. */
export function confirmDialog(
  title: string,
  message: string,
  confirmLabel: string,
  danger = false,
  cancelLabel = 'Cancel',
): Promise<boolean> {
  const dialog = byId<HTMLDialogElement>('confirm-dialog');
  dialog.replaceChildren(
    el(
      'div',
      { class: 'dialog-body' },
      el('h2', { text: title }),
      message ? el('p', { class: 'lead', text: message }) : null,
    ),
    el(
      'form',
      { method: 'dialog', class: 'dialog-actions' },
      el('button', {
        class: 'btn btn-outline',
        value: 'cancel',
        type: 'submit',
        text: cancelLabel,
      }),
      el('button', {
        class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
        value: 'ok',
        type: 'submit',
        text: confirmLabel,
      }),
    ),
  );
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    dialog.returnValue = '';
    dialog.showModal();
  });
}

/**
 * Brings `target` into view inside the box that scrolls it, never by scrolling the page. On a
 * computer the design list scrolls in its own panel, so the selected row is shown there; on a
 * phone the panels are part of the page, and scrolling the page would pull the user away from
 * the sheet they are working on, so nothing moves.
 */
export function revealInOwnBox(target: HTMLElement): void {
  let box = target.parentElement;
  while (box && box !== document.body) {
    const scrolls = /(auto|scroll)/.test(getComputedStyle(box).overflowY);
    if (scrolls && box.scrollHeight > box.clientHeight) break;
    box = box.parentElement;
  }
  if (!box || box === document.body) return;
  const outer = box.getBoundingClientRect();
  const inner = target.getBoundingClientRect();
  if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top;
  else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom;
}

/** Marks the radio of `group` whose value is `value` as checked, and the others not. */
export function checkRadio(group: HTMLElement, value: string | number): void {
  for (const b of group.querySelectorAll<HTMLElement>('[role="radio"]'))
    b.setAttribute('aria-checked', String(b.dataset['value'] === String(value)));
}

/** A row of buttons that act as radio buttons; `onChange` gets the value picked. */
export function radioGroup<T extends string | number>(
  name: string,
  label: string,
  options: Array<[T, string]>,
  value: T,
  onChange: (v: T) => void,
): HTMLElement {
  const group = el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  for (const [v, text] of options) {
    const button = el('button', {
      type: 'button',
      role: 'radio',
      'aria-checked': String(v === value),
      'data-value': String(v),
      'data-group': name,
      text,
    });
    button.addEventListener('click', () => {
      for (const b of group.querySelectorAll('button'))
        b.setAttribute('aria-checked', String(b === button));
      onChange(v);
    });
    group.append(button);
  }
  return group;
}
