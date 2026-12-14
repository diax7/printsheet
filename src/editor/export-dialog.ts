/**
 * The export dialog: format, colour, file size, resolution, mirror (with a preview of the file),
 * how a split job comes out, and the file name, with a summary of what will be made. Problems
 * that would spoil the print block the export with the reason.
 */
import { exportBlocker, findIssues } from '@/model/checks';
import { contentLengthMm, sheetLengthMm } from '@/model/geometry';
import { filmLengthMm, splitForExport } from '@/model/pages';
import { formatCm, formatM } from '@/model/units';
import { setMinDot } from '@/model/ops';
import type { ExportOptions, ImageAsset, Sheet } from '@/model/types';
import { download, ExportCancelled, startExport, type RunningExport } from '@/export/client';
import { defaultFileName, outputKind } from '@/export/output';
import { pngBlocker, pngSize } from '@/export/png';
import type { ExportFile, ExportRequest } from '@/export/worker';
import { byId, el, radioGroup, toast } from '@/editor/dom';
import { exportPreview, type ExportPreview } from '@/editor/export-preview';
import { openHalftoneDialog } from '@/editor/halftone-dialog';
import { findSoftAssets, preflightRows } from '@/editor/preflight';
import { renderPreflight, type PreflightActions } from '@/editor/preflight-view';
import { browserSoftCheck } from '@/editor/soft-check';
import type { Prefs } from '@/prefs';
import { renderVectorsForExport } from '@/vector/export-render';
import {
  COMPUTER_SCREEN_AREA,
  halftoneBlocker,
  halftoneDpi,
  PHONE_SCREEN_AREA,
} from '@/export/halftone-pass';
import {
  placeStrip,
  sheetWithStrip,
  stripAsset,
  STRIP_W_MM,
  type StripPlacement,
} from '@/export/test-strip';
import { vectorExportDpi } from '@/vector/render-size';
import type { AppState, Store } from '@/store/store';

/** File names keep letters, digits, spaces, dots, dashes and underscores. */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[^\p{L}\p{N} ._-]+/gu, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned.replace(/\.(pdf|png|zip)$/i, '') || 'printsheet';
}

/** "Sheet 2 is" / "Sheets 2 and 4 are": the empty sheets left out of a split export. */
function emptyText(empty: readonly number[]): string {
  if (empty.length === 0) return '';
  if (empty.length === 1) return `. Sheet ${empty[0]} is empty and is left out`;
  return `. Sheets ${empty.slice(0, -1).join(', ')} and ${empty.at(-1)} are empty and are left out`;
}

/** One line describing what will be made; `sheet` is the one exported (with any test strip). */
function summaryText(state: AppState, opts: ExportOptions, sheet: Sheet): string {
  const { assets, masks } = state;
  const count = state.sheet.designs.length;
  const designs = `${count} design${count === 1 ? '' : 's'}`;
  const { parts, empty } = splitForExport(sheet);
  let text: string;
  if (sheet.settings.layout === 'single') {
    const length = Math.max(sheetLengthMm(sheet), contentLengthMm(sheet.designs));
    text = `${formatCm(sheet.settings.sheetWidthMm)} × ${formatCm(length)} cm (${formatM(length)}), ${designs}`;
  } else {
    const sheets = `${parts.length} sheet${parts.length === 1 ? '' : 's'}`;
    text = `${sheets}, ${formatM(filmLengthMm(sheet))} of film, ${formatCm(sheet.settings.sheetWidthMm)} cm wide, ${designs}`;
  }
  if (opts.format === 'png') {
    const sizes = parts.map((p) => pngSize(p.sheet, opts.pngDpi));
    const tallest = Math.max(...sizes.map((s) => s.heightPx));
    text += `, ${parts.length > 1 ? 'each up to ' : ''}${sizes[0]?.widthPx ?? 0} × ${tallest} px`;
  }
  text += emptyText(empty);
  const warned = [...findIssues(state.sheet, assets, masks).values()].filter((l) =>
    l.some((i) => i.kind !== 'ok-dpi'),
  ).length;
  return text + (warned ? `. ${warned} with warnings.` : '.');
}

/** Phones (a coarse pointer) get the lower limit for one screened halftone bitmap. */
function halftoneAreaLimit(): number {
  return window.matchMedia('(pointer: coarse)').matches ? PHONE_SCREEN_AREA : COMPUTER_SCREEN_AREA;
}

/** Why the export cannot run with these choices, or null. */
function blockerFor(sheet: Sheet, opts: ExportOptions): string | null {
  const blocker =
    exportBlocker(sheet) ?? halftoneBlocker(sheet.designs, halftoneDpi(opts), halftoneAreaLimit());
  if (blocker || opts.format !== 'png') return blocker;
  for (const part of splitForExport(sheet).parts) {
    const png = pngBlocker(part.sheet, opts.pngDpi);
    if (png) return png;
  }
  return null;
}

/** What the test strip does to the sheet, or null when it fits in free space. */
function stripNote(strip: StripPlacement): string | null {
  if (strip.addsSheet) return 'The test strip adds a sheet.';
  if (strip.longerMm > 0)
    return `The test strip makes the sheet ${formatCm(strip.longerMm)} cm longer.`;
  return null;
}

/** Why the strip has no place: the sheet is too narrow, or every sheet is full. */
function stripMissing(sheet: Sheet): string {
  return sheet.settings.sheetWidthMm < STRIP_W_MM
    ? `The sheet is narrower than the test strip (${formatCm(STRIP_W_MM)} cm). Turn it off to export.`
    : 'There is no room left for the test strip. Turn it off to export.';
}

/** The "Add a test strip" switch, off each time the dialog opens. */
function stripRow(onChange: (on: boolean) => void): OptionRow {
  const box = el('input', { type: 'checkbox', id: 'export-strip' });
  box.addEventListener('change', () => onChange(box.checked));
  return optionRow('Test strip', el('label', { class: 'checkbox' }, box, 'Add a test strip'));
}

/** Advice for the current choices. */
function notesText(sheet: Sheet, opts: ExportOptions, hasVectors: boolean): string {
  const notes = ['The background is always transparent, so only your designs are printed.'];
  if (hasVectors && opts.format === 'pdf' && opts.pdfMaxDpi === 'original') {
    notes.push('Vector designs are drawn at 300 DPI.');
  }
  const content = contentLengthMm(sheet.designs);
  const { layout, lengthMode, fixedLengthMm } = sheet.settings;
  if (layout === 'single' && lengthMode === 'fixed' && content > fixedLengthMm) {
    notes.push(`Designs go past the fixed length, so the file is ${formatCm(content)} cm long.`);
  }
  if (opts.format === 'pdf' && opts.color === 'cmyk') {
    notes.push(
      "CMYK uses a standard press profile (FOGRA39), not your printer's. RGB lets the print shop's software use its own printer profile, which usually gives better colour.",
    );
  }
  notes.push(
    opts.format === 'png'
      ? 'PNG files are always RGB.'
      : 'Many DTF shops prefer PNG; ask yours which they want.',
  );
  return notes.join(' ');
}

interface OptionRow {
  label: HTMLElement;
  control: HTMLElement;
  setVisible(visible: boolean): void;
}

function optionRow(label: string, ...control: Node[]): OptionRow {
  const labelEl = el('span', { class: 'label', text: label });
  const controlEl = el('div', {}, ...control);
  return {
    label: labelEl,
    control: controlEl,
    setVisible(visible) {
      labelEl.hidden = !visible;
      controlEl.hidden = !visible;
    },
  };
}

type Setter = <K extends keyof ExportOptions>(key: K) => (v: ExportOptions[K]) => void;
const hint = (text: string): HTMLElement => el('p', { class: 'hint', text });

function formatRow(opts: ExportOptions, set: Setter): OptionRow {
  const choices: Array<[ExportOptions['format'], string]> = [
    ['pdf', 'PDF'],
    ['png', 'PNG'],
  ];
  return optionRow('Format', radioGroup('format', 'Format', choices, opts.format, set('format')));
}

function colorRow(opts: ExportOptions, set: Setter): OptionRow {
  const choices: Array<[ExportOptions['color'], string]> = [
    ['rgb', 'RGB'],
    ['cmyk', 'CMYK'],
  ];
  return optionRow('Colour', radioGroup('color', 'Colour', choices, opts.color, set('color')));
}

function compressionRow(opts: ExportOptions, set: Setter): OptionRow {
  const choices: Array<[ExportOptions['pdfCompression'], string]> = [
    ['compact', 'Compact'],
    ['lossless', 'Lossless'],
  ];
  return optionRow(
    'File size',
    radioGroup('compression', 'File size', choices, opts.pdfCompression, set('pdfCompression')),
    hint(
      'Compact stores colours as high-quality JPEG and keeps every edge exact: about a quarter of the size, easy to send. Lossless keeps every pixel.',
    ),
  );
}

function qualityRow(opts: ExportOptions, set: Setter): OptionRow {
  const choices: Array<[ExportOptions['pdfMaxDpi'], string]> = [
    ['original', 'Original'],
    [600, 'Up to 600 DPI'],
    [300, 'Up to 300 DPI'],
  ];
  return optionRow(
    'Image quality',
    radioGroup('quality', 'Image quality', choices, opts.pdfMaxDpi, set('pdfMaxDpi')),
    hint('Lowering it makes big files smaller. Images already below the limit are not changed.'),
  );
}

function dpiRow(opts: ExportOptions, set: Setter): OptionRow {
  const choices: Array<[ExportOptions['pngDpi'], string]> = [
    [150, '150'],
    [300, '300'],
    [360, '360'],
    [600, '600'],
  ];
  return optionRow(
    'Resolution (DPI)',
    radioGroup('dpi', 'Resolution', choices, opts.pngDpi, set('pngDpi')),
    hint('Pixels per inch. 300 is the usual print quality.'),
  );
}

function mirrorRow(opts: ExportOptions, set: Setter, preview: ExportPreview): OptionRow {
  const choices: Array<['regular' | 'mirrored', string]> = [
    ['regular', 'Regular'],
    ['mirrored', 'Mirrored'],
  ];
  const value = opts.mirror ? 'mirrored' : 'regular';
  return optionRow(
    'Mirror',
    radioGroup('mirror', 'Mirror', choices, value, (v) => set('mirror')(v === 'mirrored')),
    hint('DTF prints mirrored, but the print shop software usually flips it. Ask your shop.'),
    preview.element,
  );
}

function splitRow(opts: ExportOptions, set: Setter): OptionRow {
  const choices: Array<[ExportOptions['splitOutput'], string]> = [
    ['zip', 'One zip'],
    ['pdf-pages', 'One PDF'],
    ['files', 'Separate files'],
  ];
  return optionRow(
    'Sheets',
    radioGroup('split', 'Sheets', choices, opts.splitOutput, set('splitOutput')),
    hint(
      'One zip holds a file per sheet. One PDF has a page per sheet. Separate files gives a download button per sheet.',
    ),
  );
}

/** PNG has no pages: hide "One PDF" and show the zip it becomes as the choice. */
function showSplitChoice(row: OptionRow, opts: ExportOptions): void {
  const png = opts.format === 'png';
  const kind = outputKind(opts, 2);
  for (const button of row.control.querySelectorAll<HTMLButtonElement>('[data-group="split"]')) {
    button.hidden = png && button.dataset['value'] === 'pdf-pages';
    button.setAttribute('aria-checked', String(button.dataset['value'] === kind));
  }
}

/** The option controls; `changed` runs after any of them changes `opts`. */
function buildOptions(
  opts: ExportOptions,
  changed: () => void,
  context: { parts: number; preview: ExportPreview },
): { rows: OptionRow[]; byFormat(): void } {
  const set: Setter = (key) => (v) => {
    opts[key] = v;
    changed();
  };
  const color = colorRow(opts, set);
  const compression = compressionRow(opts, set);
  const quality = qualityRow(opts, set);
  const dpi = dpiRow(opts, set);
  const split = splitRow(opts, set);
  const byFormat = (): void => {
    color.setVisible(opts.format === 'pdf');
    compression.setVisible(opts.format === 'pdf');
    quality.setVisible(opts.format === 'pdf');
    dpi.setVisible(opts.format === 'png');
    split.setVisible(context.parts > 1);
    showSplitChoice(split, opts);
    context.preview.update(opts.mirror);
  };
  const rows = [formatRow(opts, set), color, compression, quality, dpi, split];
  return { rows: [...rows, mirrorRow(opts, set, context.preview)], byFormat };
}

/** After a "Separate files" export: one download button per file. */
function fileButtons(files: readonly ExportFile[]): HTMLElement {
  return el(
    'div',
    { class: 'export-files', id: 'export-files' },
    el('p', { class: 'hint', text: 'Download each sheet:' }),
    ...files.map((file, i) => {
      const button = el('button', {
        class: 'btn btn-outline',
        type: 'button',
        'data-file': String(i),
        text: `${file.name} (${(file.blob.size / 1024 / 1024).toFixed(1)} MB)`,
      });
      // Each download is its own click, so the browser never asks to allow several downloads.
      button.addEventListener('click', () => download(file.blob, file.name));
      return button;
    }),
  );
}

interface DialogParts {
  dialog: HTMLDialogElement;
  progress: HTMLProgressElement;
  progressText: HTMLElement;
  body: HTMLElement;
  exportButton: HTMLButtonElement;
  cancelButton: HTMLButtonElement;
}

/** Hands the finished files to the user: one downloads at once, several get a button each. */
function deliver(files: ExportFile[], ui: DialogParts): void {
  const first = files[0];
  if (files.length === 1 && first) {
    download(first.blob, first.name);
    ui.dialog.close();
    toast(`Exported ${first.name} (${(first.blob.size / 1024 / 1024).toFixed(1)} MB).`);
    return;
  }
  ui.progress.hidden = true;
  ui.progressText.hidden = true;
  ui.body.append(fileButtons(files));
  ui.exportButton.hidden = true;
  ui.cancelButton.textContent = 'Done';
}

/** The dialog's own elements, before they are laid out. */
function dialogElements(name: string) {
  return {
    summary: el('p', { class: 'summary-line' }),
    blockNotice: el('p', { class: 'notice danger', role: 'alert' }),
    preflight: el('ul', { class: 'preflight', 'aria-label': 'Before printing', hidden: true }),
    infoNotice: el('p', { class: 'notice' }),
    progress: el('progress', { max: '1', value: '0', hidden: true }),
    progressText: el('p', { class: 'hint', hidden: true }),
    fileName: el('input', {
      type: 'text',
      id: 'export-name',
      value: name,
      'aria-label': 'File name',
    }),
    extension: el('span', { class: 'hint' }),
    exportButton: el('button', {
      class: 'btn btn-primary',
      type: 'button',
      id: 'export-go',
      text: 'Export',
    }),
    cancelButton: el('button', { class: 'btn btn-outline', type: 'button', text: 'Cancel' }),
  };
}

/** The dialog's body: title, summary, notices, the option rows and the progress. */
function dialogBody(e: ReturnType<typeof dialogElements>, rows: OptionRow[]): HTMLElement {
  return el(
    'div',
    { class: 'dialog-body' },
    el('h2', { id: 'export-title', text: 'Export for printing' }),
    el('p', { class: 'lead', text: 'Files at the exact print size, ready for the print shop.' }),
    e.summary,
    e.blockNotice,
    e.preflight,
    el('div', { class: 'option-grid' }, ...rows.flatMap((r) => [r.label, r.control])),
    e.infoNotice,
    e.progress,
    e.progressText,
  );
}

/**
 * Cancel and Escape stop the export in progress, or close the dialog when none runs. Listeners
 * on the shared dialog element are removed when it closes, so they never pile up. Returns a
 * signal that aborts when the dialog closes.
 */
function wireCancel(
  dialog: HTMLDialogElement,
  cancelButton: HTMLButtonElement,
  running: () => { cancel(): void } | null,
): AbortSignal {
  const listeners = new AbortController();
  dialog.addEventListener('close', () => listeners.abort(), { once: true });
  dialog.addEventListener(
    'cancel',
    (event) => {
      const now = running();
      if (now) {
        event.preventDefault();
        now.cancel();
      }
    },
    { signal: listeners.signal },
  );
  cancelButton.addEventListener('click', () => {
    const now = running();
    if (now) now.cancel();
    else dialog.close();
  });
  return listeners.signal;
}

/** The file name's ending, shown beside the name field. */
function extensionText(opts: ExportOptions, parts: number): string {
  const kind = outputKind(opts, parts);
  if (kind === 'zip') return '.zip';
  return kind === 'files' ? `-sheet-1-of-${parts}.${opts.format}` : `.${opts.format}`;
}

/**
 * What the export worker gets: the sheet as it is now, its vectors drawn at the export DPI,
 * and the test strip (placed and drawn at the DPI the export screens at, so its dots reach the
 * file unresampled) when it is on.
 */
async function exportRequest(
  current: AppState,
  opts: ExportOptions,
  addStrip: boolean,
  drawing: { signal: AbortSignal; onProgress: (done: number, total: number) => void },
): Promise<ExportRequest> {
  const used = [...current.assets.values()].filter((a) =>
    current.sheet.designs.some((d) => d.assetId === a.id),
  );
  const drawn = await renderVectorsForExport(
    current.sheet.designs,
    used,
    vectorExportDpi(opts),
    drawing.signal,
    drawing.onProgress,
  );
  for (const note of drawn.notes) toast(note, 'error');
  const place = addStrip ? placeStrip(current.sheet, halftoneDpi(opts)) : null;
  const stripAssets = place ? [await stripAsset(halftoneDpi(opts))] : [];
  return {
    sheet: place ? sheetWithStrip(current.sheet, place) : current.sheet,
    assets: [...drawn.assets, ...stripAssets],
    options: { ...opts },
    halftoneAreaLimit: halftoneAreaLimit(),
  };
}

/** Shows the progress bar at "Preparing…" and returns the call that moves it on. */
function startProgress(
  progress: HTMLProgressElement,
  text: HTMLElement,
): (done: number, total: number, stage: string) => void {
  progress.hidden = false;
  text.hidden = false;
  progress.removeAttribute('value');
  text.textContent = 'Preparing…';
  return (done, total, stage) => {
    progress.max = total;
    progress.value = done;
    text.textContent = `${stage}: ${Math.round((done / total) * 100)}%`;
  };
}

/** What the export dialog needs from the app. */
export interface ExportDialogDeps {
  store: Store;
  getPrefs: () => Prefs;
  savePrefs: (p: Prefs) => void;
  /** Opens the Photo Editor on a design. */
  editPhoto: (designId: string) => void;
}

/** The raster images of designs without halftone: the only ones a soft row can be about. */
function softCandidates(state: AppState): ImageAsset[] {
  const found = new Map<string, ImageAsset>();
  for (const d of state.sheet.designs) {
    const asset = state.assets.get(d.assetId);
    if (asset && !asset.vector && !d.halftone) found.set(asset.id, asset);
  }
  return [...found.values()];
}

/**
 * The preflight rows' actions. Each closes the export dialog first; a change to the sheet or the
 * options opens it again with `reopen`, so the dialog never shows a sheet older than the store.
 */
function preflightActions(
  deps: ExportDialogDeps,
  opts: ExportOptions,
  reopen: (next: ExportOptions) => void,
): PreflightActions {
  const dialog = byId<HTMLDialogElement>('export-dialog');
  const { store } = deps;
  return {
    halftone: (ids) => {
      const keep = { ...opts };
      dialog.close();
      openHalftoneDialog(store, ids, () => reopen(keep));
    },
    editPhoto: (id) => {
      dialog.close();
      deps.editPhoto(id);
    },
    useDot: (ids) => {
      store.commit(setMinDot(store.get().sheet, ids, deps.getPrefs().smallestDotMm));
      reopen({ ...opts });
    },
    use300: () => reopen({ ...opts, pngDpi: 300 }),
  };
}

/**
 * Draws the preflight list now and each time a soft image is found, until `closed` aborts.
 * Returns the draw call, for a change of options.
 */
function mountPreflight(
  list: HTMLElement,
  deps: ExportDialogDeps,
  opts: ExportOptions,
  reopen: (next: ExportOptions) => void,
  closed: AbortSignal,
): () => void {
  const opened = deps.store.get();
  const actions = preflightActions(deps, opts, reopen);
  let softAssets: ReadonlySet<string> = new Set();
  const draw = (): void => {
    if (closed.aborted) return;
    const { sheet, assets, masks } = opened;
    const smallestDotMm = deps.getPrefs().smallestDotMm;
    const input = { sheet, assets, masks, options: opts, smallestDotMm, softAssets };
    renderPreflight(list, preflightRows(input), { sheet, assets, smallestDotMm }, actions);
  };
  void findSoftAssets(softCandidates(opened), browserSoftCheck, closed, (found) => {
    softAssets = new Set(found);
    draw();
  });
  return draw;
}

/**
 * Opens the export dialog, with the remembered options or, when it opens again after a
 * preflight fix, with `keep`.
 */
export function openExportDialog(deps: ExportDialogDeps, keep?: ExportOptions): void {
  const { store, getPrefs, savePrefs } = deps;
  const dialog = byId<HTMLDialogElement>('export-dialog');
  const opened = store.get();
  const { sheet } = opened;
  const opts: ExportOptions = keep ?? {
    ...getPrefs().exportOptions,
    fileName: defaultFileName(sheet, new Date()),
  };
  let parts = splitForExport(sheet).parts.length;
  // The strip's place for the notes, worked out once: the sheet cannot change while the dialog is
  // open, and a change of DPI moves it by under a pixel (the export works it out again).
  const strip = placeStrip(sheet, halftoneDpi(opts));
  let addStrip = false;
  const exported = (): Sheet => (addStrip && strip ? sheetWithStrip(sheet, strip) : sheet);
  const hasVectors = sheet.designs.some((d) => opened.assets.get(d.assetId)?.vector);
  // The export in progress (drawing vectors, then the export worker), or null.
  let running: { cancel(): void } | null = null;
  const view = dialogElements(opts.fileName);
  const { summary, blockNotice, infoNotice, progress, progressText, fileName, extension } = view;
  const { exportButton, cancelButton } = view;

  const refresh = (): void => {
    const out = exported();
    parts = splitForExport(out).parts.length;
    context.parts = parts;
    summary.textContent = summaryText(opened, opts, out);
    const blocker = addStrip && !strip ? stripMissing(sheet) : blockerFor(out, opts);
    blockNotice.textContent = blocker ?? '';
    blockNotice.hidden = !blocker;
    exportButton.disabled = blocker !== null || running !== null;
    const note = addStrip && strip ? stripNote(strip) : null;
    infoNotice.textContent = [note, notesText(sheet, opts, hasVectors)].filter(Boolean).join(' ');
    extension.textContent = extensionText(opts, parts);
    options.byFormat();
    drawPreflight?.();
  };
  let drawPreflight: (() => void) | null = null;
  const context = { parts, preview: exportPreview(sheet) };
  const options = buildOptions(opts, refresh, context);
  const fileRow = optionRow('File name', el('div', { class: 'row' }, fileName, extension));
  const testStrip = stripRow((on) => {
    addStrip = on;
    refresh();
  });
  const body = dialogBody(view, [...options.rows, testStrip, fileRow]);
  dialog.replaceChildren(body, el('div', { class: 'dialog-actions' }, cancelButton, exportButton));
  const ui: DialogParts = { dialog, progress, progressText, body, exportButton, cancelButton };
  const closed = wireCancel(dialog, cancelButton, () => running);
  const reopen = (next: ExportOptions): void => {
    dialog.close();
    openExportDialog(deps, { ...next, fileName: fileName.value });
  };
  drawPreflight = mountPreflight(view.preflight, deps, opts, reopen, closed);

  exportButton.addEventListener('click', async () => {
    opts.fileName = safeFileName(fileName.value);
    const { fileName: _name, ...remembered } = opts;
    savePrefs({ ...getPrefs(), exportOptions: remembered });
    const showProgress = startProgress(progress, progressText);
    // One busy state from drawing the vectors to the finished file: Stop ends whichever runs.
    const drawing = new AbortController();
    let worker: RunningExport | null = null;
    running = {
      cancel: () => {
        drawing.abort();
        worker?.cancel();
      },
    };
    refresh();
    cancelButton.textContent = 'Stop export';
    try {
      const request = await exportRequest(store.get(), opts, addStrip, {
        signal: drawing.signal,
        onProgress: (done, total) => showProgress(done, total, 'Drawing vectors'),
      });
      worker = startExport(request, showProgress);
      if (drawing.signal.aborted) worker.cancel();
      deliver(await worker.result, ui);
    } catch (error) {
      if (!(error instanceof ExportCancelled))
        toast(error instanceof Error ? error.message : String(error), 'error');
      progress.hidden = true;
      progressText.hidden = true;
      cancelButton.textContent = 'Cancel';
    } finally {
      running = null;
      if (cancelButton.textContent === 'Stop export') cancelButton.textContent = 'Cancel';
      refresh();
    }
  });

  refresh();
  dialog.showModal();
  exportButton.focus();
}
