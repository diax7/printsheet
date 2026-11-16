/**
 * The export dialog: format, colour, resolution, mirror and file name, with a summary of what
 * will be produced. Problems that would spoil the print block the export with the reason.
 */
import { exportBlocker, findIssues } from '@/model/checks';
import { contentLengthMm, sheetLengthMm } from '@/model/geometry';
import { formatCm } from '@/model/units';
import type { ExportOptions, Sheet } from '@/model/types';
import { download, ExportCancelled, startExport, type RunningExport } from '@/export/client';
import { pngBlocker, pngSize } from '@/export/png';
import { byId, el, toast } from '@/editor/dom';
import type { Prefs } from '@/prefs';
import type { Store } from '@/store/store';

function defaultFileName(sheet: Sheet): string {
  const length = Math.max(sheetLengthMm(sheet), contentLengthMm(sheet.designs));
  const date = new Date();
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `printsheet-${formatCm(sheet.settings.sheetWidthMm).replace('.0', '')}cm-${(length / 1000).toFixed(2)}m-${day}`;
}

/** File names keep letters, digits, spaces, dots, dashes and underscores. */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[^\p{L}\p{N} ._-]+/gu, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned.replace(/\.(pdf|png)$/i, '') || 'printsheet';
}

function radioGroup<T extends string | number>(
  name: string,
  label: string,
  options: Array<[T, string]>,
  value: T,
  onChange: (v: T) => void,
): HTMLElement {
  const group = el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  for (const [v, text] of options) {
    const button = el('button', {
      type: 'button',
      role: 'radio',
      'aria-checked': String(v === value),
      'data-value': String(v),
      'data-group': name,
      text,
    });
    button.addEventListener('click', () => {
      for (const b of group.querySelectorAll('button'))
        b.setAttribute('aria-checked', String(b === button));
      onChange(v);
    });
    group.append(button);
  }
  return group;
}

export function openExportDialog(
  store: Store,
  getPrefs: () => Prefs,
  savePrefs: (p: Prefs) => void,
): void {
  const dialog = byId<HTMLDialogElement>('export-dialog');
  const { sheet, assets } = store.get();
  const prefs = getPrefs();
  const opts: ExportOptions = { ...prefs.exportOptions, fileName: defaultFileName(sheet) };
  let running: RunningExport | null = null;

  const summary = el('p', { class: 'summary-line' });
  const blockNotice = el('p', { class: 'notice danger', role: 'alert' });
  const infoNotice = el('p', { class: 'notice' });
  const progress = el('progress', { max: '1', value: '0', hidden: true });
  const progressText = el('p', { class: 'hint', hidden: true });
  const fileName = el('input', {
    type: 'text',
    id: 'export-name',
    value: opts.fileName,
    'aria-label': 'File name',
  });
  const extension = el('span', { class: 'hint' });
  const exportButton = el('button', {
    class: 'btn btn-primary',
    type: 'button',
    id: 'export-go',
    text: 'Export',
  });
  const cancelButton = el('button', { class: 'btn btn-outline', type: 'button', text: 'Cancel' });

  const colorRow = el('div', {});
  const pngRow = el('div', {});
  const pdfRow = el('div', {});

  function refresh(): void {
    const length = Math.max(sheetLengthMm(sheet), contentLengthMm(sheet.designs));
    const issues = findIssues(sheet, assets);
    const warned = [...issues.values()].filter((l) => l.some((i) => i.kind !== 'ok-dpi')).length;
    let size = `${formatCm(sheet.settings.sheetWidthMm)} × ${formatCm(length)} cm (${(length / 1000).toFixed(2)} m), ${sheet.designs.length} design${sheet.designs.length === 1 ? '' : 's'}`;
    if (opts.format === 'png') {
      const px = pngSize(sheet, opts.pngDpi);
      size += `, ${px.widthPx} × ${px.heightPx} px`;
    }
    summary.textContent = size + (warned ? `. ${warned} with warnings.` : '.');

    const blocker =
      exportBlocker(sheet) ?? (opts.format === 'png' ? pngBlocker(sheet, opts.pngDpi) : null);
    blockNotice.textContent = blocker ?? '';
    blockNotice.hidden = !blocker;
    exportButton.disabled = blocker !== null || running !== null;

    const notes: string[] = [
      'The background is always transparent, so only your designs are printed.',
    ];
    if (
      sheet.settings.lengthMode === 'fixed' &&
      contentLengthMm(sheet.designs) > sheet.settings.fixedLengthMm
    ) {
      notes.push(`Designs go past the fixed length, so the file is ${formatCm(length)} cm long.`);
    }
    if (opts.format === 'pdf' && opts.color === 'cmyk') {
      notes.push(
        "CMYK uses a standard press profile (FOGRA39), not your printer's. RGB lets the print shop's software use its own printer profile, which usually gives better colour.",
      );
    }
    if (opts.format === 'png') notes.push('Many DTF shops ask for PNG. It is always RGB.');
    infoNotice.textContent = notes.join(' ');
    colorRow.hidden = opts.format !== 'pdf';
    pdfRow.hidden = opts.format !== 'pdf';
    pngRow.hidden = opts.format !== 'png';
    extension.textContent = `.${opts.format}`;
  }

  const remember = (): void => {
    const { fileName: _ignored, ...rest } = opts;
    savePrefs({ ...getPrefs(), exportOptions: rest });
  };

  colorRow.append(
    radioGroup(
      'color',
      'Colour',
      [
        ['rgb', 'RGB'],
        ['cmyk', 'CMYK'],
      ],
      opts.color,
      (v) => {
        opts.color = v;
        refresh();
      },
    ),
  );
  pngRow.append(
    radioGroup<ExportOptions['pngDpi']>(
      'dpi',
      'Resolution',
      [
        [150, '150'],
        [300, '300'],
        [360, '360'],
        [600, '600'],
      ],
      opts.pngDpi,
      (v) => {
        opts.pngDpi = v;
        refresh();
      },
    ),
    el('p', { class: 'hint', text: 'Pixels per inch. 300 is the usual print quality.' }),
  );
  pdfRow.append(
    radioGroup<ExportOptions['pdfMaxDpi']>(
      'quality',
      'Image quality',
      [
        ['original', 'Original'],
        [600, 'Up to 600 DPI'],
        [300, 'Up to 300 DPI'],
      ],
      opts.pdfMaxDpi,
      (v) => {
        opts.pdfMaxDpi = v;
        refresh();
      },
    ),
    el('p', {
      class: 'hint',
      text: 'Lowering it makes big files smaller. Images already below the limit are not changed.',
    }),
  );
  const mirror = el('input', { type: 'checkbox', id: 'export-mirror', checked: opts.mirror });
  mirror.addEventListener('change', () => {
    opts.mirror = mirror.checked;
  });

  dialog.replaceChildren(
    el(
      'div',
      { class: 'dialog-body' },
      el('h2', { id: 'export-title', text: 'Export for printing' }),
      el('p', {
        class: 'lead',
        text: 'One file at the exact print size, ready for the print shop.',
      }),
      summary,
      blockNotice,
      el(
        'div',
        { class: 'option-grid' },
        el('span', { class: 'label', text: 'Format' }),
        radioGroup(
          'format',
          'Format',
          [
            ['pdf', 'PDF'],
            ['png', 'PNG'],
          ],
          opts.format,
          (v) => {
            opts.format = v;
            refresh();
          },
        ),
        el('span', { class: 'label', text: 'Colour' }),
        colorRow,
        el('span', { class: 'label', text: 'Image quality' }),
        pdfRow,
        el('span', { class: 'label', text: 'Resolution (DPI)' }),
        pngRow,
        el('span', { class: 'label', text: 'Mirror' }),
        el('label', { class: 'checkbox' }, mirror, 'Flip the whole sheet left to right'),
        el('span', { class: 'label', text: 'File name' }),
        el('div', { class: 'row' }, fileName, extension),
      ),
      infoNotice,
      progress,
      progressText,
    ),
    el('div', { class: 'dialog-actions' }, cancelButton, exportButton),
  );
  // Hide a label together with its row when the row does not apply to this format.
  const syncLabels = (): void => {
    for (const row of [colorRow, pdfRow, pngRow]) {
      const label = row.previousElementSibling as HTMLElement | null;
      if (label) label.hidden = row.hidden;
    }
  };

  cancelButton.addEventListener('click', () => {
    if (running) running.cancel();
    else dialog.close();
  });
  dialog.addEventListener('cancel', (event) => {
    if (running) {
      event.preventDefault();
      running.cancel();
    }
  });

  exportButton.addEventListener('click', async () => {
    opts.fileName = safeFileName(fileName.value);
    remember();
    progress.hidden = false;
    progressText.hidden = false;
    progress.removeAttribute('value');
    progressText.textContent = 'Preparing…';
    const current = store.get();
    running = startExport(
      {
        sheet: current.sheet,
        assets: [...current.assets.values()].filter((a) =>
          current.sheet.designs.some((d) => d.assetId === a.id),
        ),
        options: { ...opts },
      },
      (done, total, stage) => {
        progress.max = total;
        progress.value = done;
        progressText.textContent = `${stage}: ${Math.round((done / total) * 100)}%`;
      },
    );
    refresh();
    cancelButton.textContent = 'Stop export';
    try {
      const blob = await running.result;
      download(blob, `${opts.fileName}.${opts.format}`);
      dialog.close();
      toast(
        `Exported ${opts.fileName}.${opts.format} (${(blob.size / 1024 / 1024).toFixed(1)} MB).`,
      );
    } catch (error) {
      if (!(error instanceof ExportCancelled))
        toast(error instanceof Error ? error.message : String(error), 'error');
      progress.hidden = true;
      progressText.hidden = true;
    } finally {
      running = null;
      cancelButton.textContent = 'Cancel';
      refresh();
    }
  });

  const observer = new MutationObserver(syncLabels);
  for (const row of [colorRow, pdfRow, pngRow])
    observer.observe(row, { attributes: true, attributeFilter: ['hidden'] });
  dialog.addEventListener('close', () => observer.disconnect(), { once: true });
  refresh();
  syncLabels();
  dialog.showModal();
  exportButton.focus();
}
