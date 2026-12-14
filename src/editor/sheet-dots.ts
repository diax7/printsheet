/**
 * Halftone on the sheet: a halftoned design is shown as its dots, drawn in the design's own frame
 * with their true size in millimetres (Fabric then turns and flips the render like any image).
 *
 * Renders are keyed by image, size, look and pixels per mm, so copies of one size share one. They
 * are kept within a memory budget (smaller on a phone), oldest first out, but a render the sheet
 * shows is never dropped: dropping one would only make the sheet ask for it again. The pixels
 * per mm follow the zoom in steps (powers of two, at most a 4096 px side), and each new render
 * waits 150 ms so a resize or a zoom draws once at the end. The image is decoded here; the
 * screening runs in a worker, or here when no worker starts or the worker fails.
 */
import type { DotsJob, DotsReply } from '@/editor/dots-worker';
import type { Design, ImageAsset } from '@/model/types';
import { halftoneKey, screenInPlace } from '@/photo/halftone';

/** Bytes of finished renders kept beyond the ones on show: 256 MB, or 96 MB on a phone. */
export function dotsBudget(): number {
  const phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (phone ? 96 : 256) * 1024 * 1024;
}
const MAX_SIDE = 4096;
const MIN_PX_PER_MM = 4;
const WAIT_MS = 150;

/** A finished render, and the key it was made for (tests read it to see renders shared). */
export interface DotsRender {
  canvas: HTMLCanvasElement;
  key: string;
}

/** The pixels per mm to draw at: the next power of two at or above the screen's, within limits. */
export function dotsPxPerMm(d: Design, screenPxPerMm: number): number {
  const cap = MAX_SIDE / Math.max(d.widthMm, d.heightMm);
  let level = MIN_PX_PER_MM;
  while (level < screenPxPerMm && level * 2 <= cap) level *= 2;
  return Math.min(level, cap);
}

/** The worker stopped under a render: it is tried again on the page, not counted as failed. */
class WorkerStopped extends Error {}
const WORKER_STOPPED = 'The dots worker stopped';

type Screen = (job: Omit<DotsJob, 'id'>) => Promise<Uint8ClampedArray<ArrayBuffer>>;

/** Screening in a worker, matched by id; null when no worker can start. */
async function workerScreen(): Promise<Screen | null> {
  if (typeof Worker === 'undefined') return null;
  try {
    // oxlint-disable-next-line import/default -- Vite's ?worker import is a virtual module with a default export.
    const { default: DotsWorker } = await import('@/editor/dots-worker?worker&inline');
    const worker: Worker = new DotsWorker();
    let next = 0;
    let broken = false;
    const waiting = new Map<number, (reply: DotsReply) => void>();
    worker.addEventListener('message', (event: MessageEvent<DotsReply>) => {
      waiting.get(event.data.id)?.(event.data);
      waiting.delete(event.data.id);
    });
    // A worker that crashes or cannot start fails what it holds; later renders run here.
    const fail = (): void => {
      broken = true;
      worker.terminate();
      for (const [id, settle] of waiting) settle({ id, ok: false, error: WORKER_STOPPED });
      waiting.clear();
    };
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
    return (job) =>
      broken
        ? mainScreen(job)
        : new Promise((resolve, reject) => {
            const id = next++;
            waiting.set(id, (reply) =>
              reply.ok
                ? resolve(reply.rgba)
                : reject(
                    reply.error === WORKER_STOPPED
                      ? new WorkerStopped(reply.error)
                      : new Error(reply.error),
                  ),
            );
            worker.postMessage({ ...job, id }, [job.rgba.buffer]);
          });
  } catch (error) {
    console.warn('The dots worker did not start; screening on the page instead.', error);
    return null;
  }
}

/** The same screening on this thread, one task later. */
const mainScreen: Screen = async (job) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  screenInPlace(
    { width: job.width, height: job.height, data: job.rgba },
    job.settings,
    job.pxPerMm,
  );
  return job.rgba;
};

async function decode(asset: ImageAsset, width: number, height: number): Promise<ImageData> {
  const bitmap = await createImageBitmap(asset.blob, {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: 'high',
  });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot draw the dots here.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, width, height);
  // Sentinel against a canvas that silently came back blank: it would screen to nothing.
  if (!hasInk(pixels.data)) throw new Error('The image came back blank.');
  return pixels;
}

function hasInk(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i]) return true;
  return false;
}

export class SheetDots {
  private readonly done = new Map<string, DotsRender>();
  private readonly queued = new Set<string>();
  /** Renders that failed: not tried again, so a broken image does not retry on every redraw. */
  private readonly failed = new Set<string>();
  private screen: Promise<Screen> | null = null;
  private timer: number | undefined;
  private readonly jobs = new Map<string, () => Promise<void>>();

  /**
   * Args:
   *   onReady: Runs after each finished render, so the sheet can show it.
   *   onError: Runs once for a render that failed, with the image's name.
   *   shown: The keys of the renders the sheet shows now; these are never dropped.
   *   budget: Bytes of renders to keep beyond the ones on show (`dotsBudget`).
   */
  constructor(
    private readonly onReady: () => void,
    private readonly onError: (name: string) => void,
    private readonly shown: () => Iterable<string>,
    private readonly budget = dotsBudget(),
  ) {}

  /** The keys of the finished renders, oldest first (tests read it). */
  keys(): string[] {
    return [...this.done.keys()];
  }

  /** Drops the oldest renders the sheet does not show until the rest fit the budget. */
  private trim(landed: string): void {
    const keep = new Set(this.shown());
    keep.add(landed);
    let bytes = 0;
    for (const r of this.done.values()) bytes += r.canvas.width * r.canvas.height * 4;
    for (const [key, r] of this.done) {
      if (bytes <= this.budget) return;
      if (keep.has(key)) continue;
      this.done.delete(key);
      bytes -= r.canvas.width * r.canvas.height * 4;
      // Free the backing store now; Fabric no longer holds it.
      r.canvas.width = 0;
      r.canvas.height = 0;
    }
  }

  /**
   * The render for this design at this zoom, or null while it is being made (`onReady` follows).
   *
   * Args:
   *   d: A halftoned design.
   *   asset: Its image.
   *   screenPxPerMm: Screen pixels per mm at the current zoom.
   */
  get(d: Design, asset: ImageAsset, screenPxPerMm: number): DotsRender | null {
    if (!d.halftone) return null;
    const pxPerMm = dotsPxPerMm(d, screenPxPerMm);
    const width = Math.max(1, Math.round(d.widthMm * pxPerMm));
    const height = Math.max(1, Math.round(d.heightMm * pxPerMm));
    const key = `${asset.id}|${width}|${height}|${halftoneKey(d.halftone)}`;
    const found = this.done.get(key);
    if (found) {
      // Most recently used goes last, so the oldest is first to go.
      this.done.delete(key);
      this.done.set(key, found);
      return found;
    }
    if (!this.queued.has(key) && !this.failed.has(key)) {
      this.queued.add(key);
      const settings = d.halftone;
      this.jobs.set(key, () => this.render(key, asset, { width, height, settings, pxPerMm }));
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.runJobs(), WAIT_MS);
    }
    return null;
  }

  private runJobs(): void {
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of jobs) void job();
  }

  private async render(
    key: string,
    asset: ImageAsset,
    job: Omit<DotsJob, 'id' | 'rgba'>,
  ): Promise<void> {
    try {
      this.screen ??= workerScreen().then((s) => s ?? mainScreen);
      const pixels = await decode(asset, job.width, job.height);
      const rgba = await (await this.screen)({ ...job, rgba: pixels.data });
      const canvas = document.createElement('canvas');
      canvas.width = job.width;
      canvas.height = job.height;
      canvas.getContext('2d')?.putImageData(new ImageData(rgba, job.width, job.height), 0, 0);
      this.done.set(key, { canvas, key });
    } catch (error) {
      this.failedRender(key, asset, error);
      return;
    } finally {
      this.queued.delete(key);
    }
    // After the sheet has swapped to it, so the render it replaced can go too.
    this.onReady();
    this.trim(key);
  }

  /**
   * A render that failed: the design keeps showing its plain preview (the export screens it on
   * its own). When the worker stopped under it, the sheet asks again and it runs on the page.
   */
  private failedRender(key: string, asset: ImageAsset, error: unknown): void {
    if (error instanceof WorkerStopped) {
      queueMicrotask(() => this.onReady());
      return;
    }
    console.warn(`The dots of "${asset.name}" could not be made.`, error);
    this.failed.add(key);
    this.onError(asset.name);
  }
}
