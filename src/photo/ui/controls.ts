/**
 * Controls shared by the Photo Editor's tools. A slider can be dragged, tapped on its track,
 * typed into, stepped with the arrow keys (the browser's own range input), and reset with a
 * double tap or double click (principle 7: no hidden-only actions; every value can be typed).
 */
import { el } from '@/editor/dom';

export interface Slider {
  element: HTMLElement;
  value(): number;
  set(value: number): void;
}

export interface SliderOptions {
  id: string;
  label: string;
  min: number;
  max: number;
  value: number;
  /** The value a double tap goes back to. */
  reset: number;
  /** Decimal places the value keeps (0 by default: whole numbers). */
  decimals?: number;
  /** `moving` is true while the thumb is being dragged. */
  onInput(moving: boolean): void;
}

const DOUBLE_TAP_MS = 300;

export function slider(options: SliderOptions): Slider {
  const { id, label, min, max, reset } = options;
  const decimals = options.decimals ?? 0;
  const unit = 10 ** decimals;
  const step = 1 / unit;
  const range = el('input', {
    type: 'range',
    id,
    min,
    max,
    step,
    value: options.value,
    class: 'pe-range',
  });
  const number = el('input', {
    type: 'number',
    min,
    max,
    step,
    value: options.value,
    inputmode: decimals ? 'decimal' : 'numeric',
    class: 'pe-number',
    'aria-label': `${label} value`,
  });
  const clamp = (v: number): number => Math.min(max, Math.max(min, Math.round(v * unit) / unit));
  const set = (v: number): void => {
    range.value = String(clamp(v));
    number.value = String(clamp(v));
  };
  range.addEventListener('input', () => {
    number.value = range.value;
    options.onInput(true);
  });
  range.addEventListener('change', () => options.onInput(false));
  number.addEventListener('change', () => {
    const typed = Number(number.value);
    set(Number.isFinite(typed) ? typed : reset);
    options.onInput(false);
  });
  const backToReset = (): void => {
    set(reset);
    options.onInput(false);
  };
  range.addEventListener('dblclick', backToReset);
  let lastTap = 0;
  range.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return;
    if (event.timeStamp - lastTap < DOUBLE_TAP_MS) {
      event.preventDefault();
      backToReset();
      lastTap = 0;
    } else {
      lastTap = event.timeStamp;
    }
  });
  const element = el(
    'div',
    { class: 'pe-slider' },
    el('label', { for: id, text: label }),
    range,
    number,
  );
  return { element, value: () => clamp(Number(range.value)), set };
}
