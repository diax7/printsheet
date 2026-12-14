/**
 * The editor's side of the pixel engine. The root original goes to the worker once; after that
 * only recipes travel. Live previews are latest-wins: while one is being made, only the newest
 * request waits, and any older one resolves with null. Without a worker (it is missing or fails
 * to start) the same engine runs on the main thread behind the same calls.
 */
import { PhotoEngine, type Finished, type PreviewDots, type PreviewQuality } from '@/photo/engine';
import type { Fix, FixFacts } from '@/photo/fix-for-print';
import type { SoftCount } from '@/photo/ops/transparency';
import type { EditStep, Rgba, StepResult } from '@/photo/types';

export type EngineRequest =
  | { type: 'load'; root: Rgba }
  | { type: 'preview'; steps: EditStep[]; quality: PreviewQuality; dots?: PreviewDots }
  | { type: 'finish'; steps: EditStep[]; upscale: 1 | 2 }
  | { type: 'count'; steps: EditStep[] }
  | { type: 'fixes'; steps: EditStep[]; facts: FixFacts };

export type EngineReply =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

export interface EditorWorker {
  /** The recipe on the small copy; null when a newer preview request replaced this one. */
  preview(
    steps: readonly EditStep[],
    quality?: PreviewQuality,
    dots?: PreviewDots,
  ): Promise<StepResult | null>;
  /** The recipe on the small copy, without dots, outside the latest-wins line (never null). */
  still(steps: readonly EditStep[]): Promise<StepResult>;
  /** Soft and inked pixels of the recipe at full size. */
  softCount(steps: readonly EditStep[]): Promise<SoftCount>;
  /** What Fix for print proposes for the recipe, read at full size. */
  fixes(steps: readonly EditStep[], facts: FixFacts): Promise<Fix[]>;
  /**
   * The recipe at full size (then upscaled when `upscale` is 2), trimmed, masked and encoded as
   * PNG, ready for the sheet.
   */
  finish(steps: readonly EditStep[], upscale?: 1 | 2): Promise<Finished>;
  close(): void;
  /** True when the engine runs on the main thread. */
  readonly onMainThread: boolean;
}

type Send = (request: EngineRequest, transfer: Transferable[]) => Promise<unknown>;

/** Requests over a worker, matched to their replies by id. */
function workerSend(worker: Worker): Send {
  let next = 0;
  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  worker.addEventListener('message', (event: MessageEvent<EngineReply>) => {
    const reply = event.data;
    const entry = waiting.get(reply.id);
    waiting.delete(reply.id);
    if (reply.ok) entry?.resolve(reply.result);
    else entry?.reject(new Error(reply.error));
  });
  worker.addEventListener('error', (event) => {
    const error = new Error(`The editor stopped: ${event.message || 'unknown error'}`);
    for (const entry of waiting.values()) entry.reject(error);
    waiting.clear();
  });
  return (request, transfer) =>
    new Promise((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ ...request, id }, transfer);
    });
}

/** The same requests answered on the main thread, one task later, like a worker would. */
function mainThreadSend(): Send {
  let engine: PhotoEngine | null = null;
  return async (request) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (request.type === 'load') {
      engine = new PhotoEngine(request.root);
      return null;
    }
    if (!engine) throw new Error('The editor lost its image. Close the editor and open it again.');
    if (request.type === 'count') return engine.softCount(request.steps);
    if (request.type === 'fixes') return engine.fixes(request.steps, request.facts);
    return request.type === 'preview'
      ? engine.preview(request.steps, request.quality, request.dots)
      : engine.finish(request.steps, request.upscale);
  };
}

async function startWorker(): Promise<Worker | null> {
  if (typeof Worker === 'undefined') return null;
  try {
    // oxlint-disable-next-line import/default -- Vite's ?worker import is a virtual module with a default export.
    const { default: PhotoWorker } = await import('@/photo/worker?worker&inline');
    return new PhotoWorker();
  } catch {
    return null;
  }
}

interface Pending {
  steps: EditStep[];
  quality: PreviewQuality;
  dots: PreviewDots | undefined;
  resolve: (result: StepResult | null) => void;
  reject: (error: Error) => void;
}

/** Latest-wins previews: one in flight, at most one waiting, older ones resolve null. */
function previews(send: Send): EditorWorker['preview'] {
  let busy = false;
  let waiting: Pending | null = null;
  let newest = 0;
  const run = (job: Pending, ticket: number): void => {
    busy = true;
    const request: EngineRequest = { type: 'preview', steps: job.steps, quality: job.quality };
    send(job.dots ? { ...request, dots: job.dots } : request, [])
      .then(
        (result) => job.resolve(ticket === newest ? (result as StepResult) : null),
        (error: unknown) =>
          ticket === newest
            ? job.reject(error instanceof Error ? error : new Error(String(error)))
            : job.resolve(null),
      )
      .finally(() => {
        busy = false;
        const next = waiting;
        waiting = null;
        if (next) run(next, newest);
      });
  };
  return (steps, quality = 'rest', dots) =>
    new Promise((resolve, reject) => {
      const job: Pending = { steps: [...steps], quality, dots, resolve, reject };
      newest++;
      if (busy) {
        waiting?.resolve(null);
        waiting = job;
      } else {
        run(job, newest);
      }
    });
}

/**
 * Starts an engine holding `root`. The buffer is transferred to the worker: `root` must not be
 * used by the caller afterwards.
 */
export async function openSession(root: Rgba): Promise<EditorWorker> {
  let worker = await startWorker();
  let send = worker ? workerSend(worker) : mainThreadSend();
  try {
    await send({ type: 'load', root }, worker ? [root.data.buffer] : []);
  } catch (error) {
    // A worker that could not take the image keeps the buffer unmoved: use the main thread.
    if (!worker || root.data.byteLength === 0) throw error;
    worker.terminate();
    worker = null;
    send = mainThreadSend();
    await send({ type: 'load', root }, []);
  }
  const running = worker;
  return {
    onMainThread: running === null,
    preview: previews(send),
    still: (steps) =>
      send({ type: 'preview', steps: [...steps], quality: 'rest' }, []) as Promise<StepResult>,
    softCount: (steps) => send({ type: 'count', steps: [...steps] }, []) as Promise<SoftCount>,
    fixes: (steps, facts) =>
      send({ type: 'fixes', steps: [...steps], facts }, []) as Promise<Fix[]>,
    finish: (steps, upscale = 1) =>
      send({ type: 'finish', steps: [...steps], upscale }, []) as ReturnType<
        EditorWorker['finish']
      >,
    close: () => running?.terminate(),
  };
}
