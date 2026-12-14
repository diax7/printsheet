/**
 * The preflight rows in the export dialog: one line each, with the buttons that fix it. Every
 * button closes the export dialog first; those that change the sheet or the options open it
 * again (see `openExportDialog`).
 */
import { el } from '@/editor/dom';
import { editTarget, type PreflightRow } from '@/editor/preflight';
import type { ImageAsset, Sheet } from '@/model/types';

export interface PreflightActions {
  /** Opens the Halftone dialog on `ids`. */
  halftone(ids: string[]): void;
  /** Opens the Photo Editor on the design `id`. */
  editPhoto(id: string): void;
  /** Sets the smallest dot of `ids` to the user's preference. */
  useDot(ids: string[]): void;
  /** Sets the PNG to 300 DPI. */
  use300(): void;
}

export interface PreflightContext {
  sheet: Sheet;
  assets: ReadonlyMap<string, ImageAsset>;
  smallestDotMm: number;
}

function button(text: string, run: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', class: 'btn btn-outline btn-sm', text });
  b.addEventListener('click', run);
  return b;
}

/** "0.45", never "0.45000000000000001". */
const mm = (v: number): string => String(Number(v.toFixed(2)));

function editButton(row: PreflightRow, ctx: PreflightContext, act: PreflightActions): Node[] {
  const id = editTarget(row, ctx.sheet, ctx.assets);
  return id ? [button('Edit photo', () => act.editPhoto(id))] : [];
}

function rowButtons(row: PreflightRow, ctx: PreflightContext, act: PreflightActions): Node[] {
  switch (row.kind) {
    case 'soft':
      return [button('Halftone…', () => act.halftone(row.ids)), ...editButton(row, ctx, act)];
    case 'no-transparency':
      return editButton(row, ctx, act);
    case 'small-dots':
      return [button(`Use ${mm(ctx.smallestDotMm)} mm`, () => act.useDot(row.ids))];
    case 'halftone-dpi':
      return [button('Use 300 DPI', () => act.use300())];
    default:
      return [];
  }
}

/** Fills `list` with the rows; it is hidden when there are none. */
export function renderPreflight(
  list: HTMLElement,
  rows: readonly PreflightRow[],
  ctx: PreflightContext,
  act: PreflightActions,
): void {
  list.replaceChildren(
    ...rows.map((row) =>
      el(
        'li',
        { class: `preflight-row preflight-${row.kind}` },
        el('span', { text: row.text }),
        ...rowButtons(row, ctx, act),
      ),
    ),
  );
  list.hidden = rows.length === 0;
}
