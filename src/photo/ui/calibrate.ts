/**
 * Print-size calibration: the user holds a bank card to the screen and sizes an outline to it,
 * which gives this screen's CSS px per mm. The card is drawn upright (53.98 mm wide), so it fits
 * a phone held upright at its real size, where it is about 330 CSS px wide.
 */
import { byId, el } from '@/editor/dom';
import { SCREEN_PX_PER_MM_RANGE } from '@/prefs';

/** An ID-1 card (bank card), upright. */
export const CARD_W_MM = 53.98;
export const CARD_H_MM = 85.6;
const CARD_RADIUS_MM = 3.18;

/** What CSS assumes before any calibration: 96 px per inch. */
export const CSS_PX_PER_MM = 96 / 25.4;

const STEP_PX = 0.5;

/** The card outline at `widthPx`, its height and corners in proportion. */
function drawCard(card: HTMLElement, widthPx: number): void {
  const pxPerMm = widthPx / CARD_W_MM;
  card.style.width = `${widthPx}px`;
  card.style.height = `${CARD_H_MM * pxPerMm}px`;
  card.style.borderRadius = `${CARD_RADIUS_MM * pxPerMm}px`;
}

/** The slider and its −/+ buttons, each moving the card by half a pixel. */
function sizeControls(slider: HTMLInputElement, onChange: () => void): HTMLElement {
  const nudge = (by: number) => (): void => {
    slider.value = String(Number(slider.value) + by);
    onChange();
  };
  const minus = el('button', { type: 'button', class: 'btn btn-outline', text: '−' });
  const plus = el('button', { type: 'button', class: 'btn btn-outline', text: '+' });
  minus.setAttribute('aria-label', 'Smaller');
  plus.setAttribute('aria-label', 'Larger');
  minus.addEventListener('click', nudge(-STEP_PX));
  plus.addEventListener('click', nudge(STEP_PX));
  slider.addEventListener('input', onChange);
  return el('div', { class: 'calibrate-controls' }, minus, slider, plus);
}

/**
 * Asks for the card match. Resolves to the screen's CSS px per mm on Save, or null on Cancel.
 *
 * Args:
 *   current: The saved calibration to start from, or null for the CSS default.
 */
export function calibrateScreen(current: number | null): Promise<number | null> {
  const dialog = byId<HTMLDialogElement>('calibrate-dialog');
  const card = el('div', { class: 'calibrate-card' });
  const area = el('div', { class: 'calibrate-area' }, card);
  const slider = el('input', {
    type: 'range',
    id: 'calibrate-width',
    step: String(STEP_PX),
    'aria-label': 'Card width',
  });
  const show = (): void => drawCard(card, Number(slider.value));
  const save = el('button', { type: 'button', class: 'btn btn-primary', text: 'Save' });
  const cancel = el('button', { type: 'button', class: 'btn btn-outline', text: 'Cancel' });
  dialog.replaceChildren(
    el(
      'div',
      { class: 'dialog-body' },
      el('h2', { id: 'calibrate-title', text: 'Match a bank card' }),
      el('p', { class: 'lead', text: 'Hold a bank card to the screen and match the outline.' }),
      area,
      sizeControls(slider, show),
    ),
    el('div', { class: 'dialog-actions' }, cancel, save),
  );
  dialog.showModal();
  // The largest card that fits this screen: matching a real card never needs more. A range
  // steps from its minimum, so both ends are whole half pixels.
  const half = (px: number, round: (v: number) => number): number => round(px / STEP_PX) * STEP_PX;
  const { min, max } = SCREEN_PX_PER_MM_RANGE;
  slider.min = String(half(min * CARD_W_MM, Math.ceil));
  // A card saved on a wider window keeps its size: the range never lowers it, the area scrolls.
  const start = (current ?? CSS_PX_PER_MM) * CARD_W_MM;
  const fits = Math.min(max * CARD_W_MM, area.clientWidth);
  slider.max = String(Math.max(half(fits, Math.floor), half(start, Math.ceil)));
  slider.value = String(start);
  show();
  // The range snaps the start to its half-pixel steps: Save keeps a saved value exactly until
  // the card is moved, so opening and saving never drifts it.
  let moved = false;
  slider.addEventListener('input', () => (moved = true));
  for (const b of dialog.querySelectorAll('.calibrate-controls button')) {
    b.addEventListener('click', () => (moved = true));
  }
  return new Promise((resolve) => {
    let answer: number | null = null;
    save.addEventListener('click', () => {
      answer = !moved && current !== null ? current : Number(slider.value) / CARD_W_MM;
      dialog.close();
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => resolve(answer), { once: true });
  });
}
