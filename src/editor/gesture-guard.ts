/**
 * Calling off a Fabric gesture half way: when a second finger lands on a design being dragged,
 * the drag becomes a pinch. Fabric still ends its transform when the last finger lifts (it has no
 * other way out), but that end must not be saved: the store keeps where the design was, and the
 * canvas is drawn from the store again once Fabric is done.
 */
import type { Canvas } from 'fabric';

export interface GestureGuard {
  /** Calls off the running gesture: its end is not committed, and the view is redrawn after. */
  cancel(): void;
  /** True between `cancel()` and the end of that gesture. */
  suppressing(): boolean;
}

export function mountGestureGuard(canvas: Canvas, redraw: () => void): GestureGuard {
  let suppress = false;
  canvas.on('mouse:up', () => {
    if (!suppress) return;
    suppress = false;
    // After Fabric has finished its own work for this event (see the canvas's commit).
    queueMicrotask(redraw);
  });
  return {
    cancel: () => {
      suppress = true;
    },
    suppressing: () => suppress,
  };
}
