/**
 * The eyedropper: while it is armed, pressing on the photo shows a loupe of 9 × 9 pixels at 8
 * times above the finger (or pointer), moving shows the pixel under it, and lifting picks that
 * pixel's colour. While it is armed no press pans or zooms the photo: every finger is taken
 * (the mouse wheel still does).
 */
import { el } from '@/editor/dom';
import { toHex } from '@/photo/colour';
import type { StepResult } from '@/photo/types';
import type { StageView } from '@/photo/ui/stage';

const SPAN = 9;
const ZOOM = 8;
const SIDE = SPAN * ZOOM;
/** How far above the finger the loupe sits, so the finger never hides it. */
const LIFT = 28;

export interface EyedropperOptions {
  stage: StageView;
  /** The photo as the tool works on it, at preview size. */
  source(): StepResult | null;
  onPick(hex: string): void;
  /** Called when it is armed or put away. */
  onArmed(armed: boolean): void;
}

export interface Eyedropper {
  arm(): void;
  disarm(): void;
  dispose(): void;
}

/** The preview pixel under a point given in full-size image pixels, or null off the photo. */
function pixelAt(result: StepResult, x: number, y: number): number | null {
  const { width, height } = result.image;
  const px = Math.floor(x * result.scale);
  const py = Math.floor(y * result.scale);
  if (px < 0 || py < 0 || px >= width || py >= height) return null;
  return py * width + px;
}

/** Draws the 9 × 9 pixels around index `at` into the loupe, the centre one outlined. */
function drawLoupe(loupe: HTMLCanvasElement, result: StepResult, at: number): void {
  const ctx = loupe.getContext('2d');
  if (!ctx) return;
  const { width, height, data } = result.image;
  const cx = at % width;
  const cy = Math.floor(at / width);
  ctx.clearRect(0, 0, SIDE, SIDE);
  for (let dy = 0; dy < SPAN; dy++) {
    for (let dx = 0; dx < SPAN; dx++) {
      const x = cx + dx - 4;
      const y = cy + dy - 4;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const i = (y * width + x) * 4;
      const a = (data[i + 3] as number) / 255;
      ctx.fillStyle = `rgba(${data[i]}, ${data[i + 1]}, ${data[i + 2]}, ${a})`;
      ctx.fillRect(dx * ZOOM, dy * ZOOM, ZOOM, ZOOM);
    }
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.strokeRect(4 * ZOOM, 4 * ZOOM, ZOOM, ZOOM);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;
  ctx.strokeRect(4 * ZOOM - 1.5, 4 * ZOOM - 1.5, ZOOM + 3, ZOOM + 3);
}

export function eyedropper(o: EyedropperOptions): Eyedropper {
  const { stage } = o;
  const loupe = el('canvas', {
    class: 'pe-loupe',
    width: SIDE,
    height: SIDE,
    hidden: true,
    'aria-hidden': 'true',
  });
  document.body.append(loupe);
  let armed = false;
  let picked: number | null = null;

  const show = (event: PointerEvent): void => {
    const result = o.source();
    const p = stage.toImage(event.clientX, event.clientY);
    picked = result ? pixelAt(result, p.x, p.y) : null;
    loupe.hidden = picked === null;
    if (!result || picked === null) return;
    drawLoupe(loupe, result, picked);
    const left = Math.min(window.innerWidth - SIDE - 4, Math.max(4, event.clientX - SIDE / 2));
    // Near the top of the screen there is no room above: the loupe goes below the finger.
    const above = event.clientY - SIDE - LIFT;
    const top = above >= 4 ? above : event.clientY + LIFT;
    loupe.style.left = `${left}px`;
    loupe.style.top = `${top}px`;
  };
  const down = (event: PointerEvent): void => {
    if (!armed) return;
    // The overlay takes every press, so the stage never pans or zooms under the eyedropper.
    event.stopPropagation();
    event.preventDefault();
    // Only the first finger or the main mouse button picks; a second finger or a right click
    // does nothing.
    if (!event.isPrimary || event.button !== 0) return;
    stage.overlay.setPointerCapture(event.pointerId);
    show(event);
  };
  const move = (event: PointerEvent): void => {
    if (armed && stage.overlay.hasPointerCapture(event.pointerId)) show(event);
  };
  const up = (event: PointerEvent): void => {
    if (!armed || !stage.overlay.hasPointerCapture(event.pointerId)) return;
    event.stopPropagation();
    const result = o.source();
    loupe.hidden = true;
    if (result && picked !== null) {
      const i = picked * 4;
      const { data } = result.image;
      o.onPick(toHex(data[i] as number, data[i + 1] as number, data[i + 2] as number));
    }
    disarm();
  };
  const cancel = (): void => {
    loupe.hidden = true;
  };
  stage.overlay.addEventListener('pointerdown', down);
  stage.overlay.addEventListener('pointermove', move);
  stage.overlay.addEventListener('pointerup', up);
  stage.overlay.addEventListener('pointercancel', cancel);

  function disarm(): void {
    armed = false;
    stage.overlay.classList.remove('is-picking');
    loupe.hidden = true;
    o.onArmed(false);
  }
  return {
    arm() {
      armed = true;
      stage.overlay.classList.add('is-picking');
      o.onArmed(true);
    },
    disarm,
    dispose() {
      disarm();
      stage.overlay.removeEventListener('pointerdown', down);
      stage.overlay.removeEventListener('pointermove', move);
      stage.overlay.removeEventListener('pointerup', up);
      stage.overlay.removeEventListener('pointercancel', cancel);
      loupe.remove();
    },
  };
}
