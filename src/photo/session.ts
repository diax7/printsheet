/**
 * The open Photo Editor session, kept in the browser a moment after each change so a reload or
 * a closed tab does not lose the edit: which design, which image, its steps and the open tool.
 * It is stored beside the autosaved sheet, under its own key, which the sheet's clean-up never
 * touches; the image it edits stays stored because the sheet still uses it.
 */
import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import { parseHalftone, parseImageEdit } from '@/model/validate';
import type { HalftoneSettings } from '@/photo/halftone';
import type { ImageAsset } from '@/model/types';
import type { EditStep } from '@/photo/types';

const KEY = 'photo-session';
const DELAY_MS = 500;

export interface PhotoSession {
  designId: string;
  /** The image the design used when the editor opened. */
  assetId: string;
  steps: EditStep[];
  /** The design's halftone as the edit left it. */
  halftone: HalftoneSettings | null;
  /** The tool that was open, if any. */
  tool: string | null;
}

let db: UseStore | null = null;
const store = (): UseStore => (db ??= createStore('printsheet', 'keyval'));
let timer: number | undefined;

/** Saves the session soon; a newer call replaces one still waiting. */
export function saveSession(session: PhotoSession): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    set(KEY, session, store()).catch(() => undefined);
  }, DELAY_MS);
}

export async function clearSession(): Promise<void> {
  window.clearTimeout(timer);
  await del(KEY, store()).catch(() => undefined);
}

/**
 * The saved session if it still fits the sheet: the design is there, still on the same image,
 * and the steps are valid for that image's original. Anything else is dropped without a word.
 */
export async function loadSession(
  designImage: (designId: string) => ImageAsset | undefined,
  original: (asset: ImageAsset) => ImageAsset | undefined,
): Promise<PhotoSession | null> {
  const raw: unknown = await get(KEY, store()).catch(() => undefined);
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<PhotoSession>;
  const asset = typeof s.designId === 'string' ? designImage(s.designId) : undefined;
  const root = asset && asset.id === s.assetId ? original(asset) : undefined;
  if (!asset || !root) return null;
  const roots = new Map([
    [root.id, { widthPx: root.widthPx, heightPx: root.heightPx, edited: false, vector: false }],
  ]);
  try {
    const edit = parseImageEdit(
      { originalId: root.id, steps: s.steps, trim: { x: 0, y: 0, w: 1, h: 1 } },
      KEY,
      roots,
    );
    return {
      designId: s.designId as string,
      assetId: asset.id,
      steps: edit.steps,
      halftone: s.halftone ? parseHalftone(s.halftone, KEY) : null,
      tool: typeof s.tool === 'string' ? s.tool : null,
    };
  } catch {
    return null;
  }
}
