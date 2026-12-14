/// <reference lib="webworker" />
/**
 * The Photo Editor worker: receives the root original once, then only recipes, so the editor
 * stays responsive while it replays them. Loaded as an inline classic worker, like the export
 * worker (a module worker failed to start from file://).
 */
import { PhotoEngine } from '@/photo/engine';
import type { EngineReply, EngineRequest } from '@/photo/client';

let engine: PhotoEngine | null = null;

async function handle(
  request: EngineRequest,
): Promise<{ result: unknown; transfer: Transferable[] }> {
  if (request.type === 'load') {
    engine = new PhotoEngine(request.root);
    return { result: null, transfer: [] };
  }
  if (!engine) throw new Error('The editor lost its image. Close the editor and open it again.');
  if (request.type === 'preview') {
    const result = engine.preview(request.steps, request.quality, request.dots);
    return { result, transfer: [result.image.data.buffer] };
  }
  if (request.type === 'count') return { result: engine.softCount(request.steps), transfer: [] };
  if (request.type === 'fixes') {
    return { result: engine.fixes(request.steps, request.facts), transfer: [] };
  }
  const result = await engine.finish(request.steps, request.upscale);
  return { result, transfer: [result.mask.cells.buffer] };
}

self.addEventListener('message', (event: MessageEvent<EngineRequest & { id: number }>) => {
  const { id } = event.data;
  handle(event.data).then(
    ({ result, transfer }) =>
      self.postMessage({ id, ok: true, result } satisfies EngineReply, { transfer }),
    (error: unknown) =>
      self.postMessage({
        id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      } satisfies EngineReply),
  );
});
