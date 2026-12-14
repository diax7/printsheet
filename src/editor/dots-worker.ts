/// <reference lib="webworker" />
/**
 * Screens a design's pixels for the sheet view, off the main thread. The main thread decodes the
 * image (fast and native); this worker runs the halftone, the slow part, and sends the pixels back.
 */
import { screenInPlace, type HalftoneSettings } from '@/photo/halftone';

export interface DotsJob {
  id: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
  settings: HalftoneSettings;
  pxPerMm: number;
}

export type DotsReply =
  | { id: number; ok: true; rgba: Uint8ClampedArray<ArrayBuffer> }
  | { id: number; ok: false; error: string };

self.addEventListener('message', (event: MessageEvent<DotsJob>) => {
  const { id, rgba, width, height, settings, pxPerMm } = event.data;
  try {
    screenInPlace({ width, height, data: rgba }, settings, pxPerMm);
    self.postMessage({ id, ok: true, rgba } satisfies DotsReply, [rgba.buffer]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ id, ok: false, error: message } satisfies DotsReply);
  }
});
