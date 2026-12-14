/**
 * Left panel: the film length (the number that costs money), the sheet settings with width
 * presets, and the list of designs: one row per print with its quantity, size, sharpness and
 * warnings.
 */
import { findIssues, type Issue } from '@/model/checks';
import { groupDesigns, type DesignGroup } from '@/model/groups';
import { dpiLevel, effectiveDpi, contentLengthMm } from '@/model/geometry';
import { filmLengthMm, pageLengths } from '@/model/pages';
import { formatCm } from '@/model/units';
import {
  MAX_SHEET_LENGTH_MM,
  MAX_WIDTH_MM,
  MIN_WIDTH_MM,
  type ImageAsset,
  type Settings,
  type Sheet,
  type Spacing,
} from '@/model/types';
import { readyPreview } from '@/image/previews';
import { changeQuantity } from '@/editor/actions';
import { bindNumber, byId, el, icon, revealInOwnBox, setInputValue } from '@/editor/dom';
import { PART, quantityControl } from '@/editor/quantity';
import { allPresets, type Prefs } from '@/prefs';
import type { AppState, Store } from '@/store/store';

/** What a vector design shows where a pixel image shows its DPI. */
export const VECTOR_TEXT = 'Vector, sharp at any size';

export const ISSUE_TEXT: Record<Issue['kind'], string> = {
  'low-dpi': 'Too blurry at this size (under 150 DPI). Make it smaller or use a bigger image.',
  'ok-dpi': 'Acceptable sharpness (150 to 299 DPI). 300 DPI or more looks best.',
  'no-transparency': 'No transparent background: it will print as a solid rectangle.',
  outside: 'Goes past the edge of the sheet and would be cut off.',
  'too-close': 'Closer than the cutting gap to another design.',
  'past-length': 'Goes past the fixed sheet length.',
  'off-sheet':
    'Not wholly on one sheet: it crosses a split between sheets, or is longer than a sheet.',
};

export function isSerious(kind: Issue['kind']): boolean {
  return kind === 'low-dpi' || kind === 'outside' || kind === 'past-length' || kind === 'off-sheet';
}

/** Under the metres: the sheet size, or how many sheets a split job makes. */
function sizeText(sheet: Sheet, lengthMm: number): string {
  const width = formatCm(sheet.settings.sheetWidthMm);
  if (sheet.settings.layout === 'single') return `${width} × ${formatCm(lengthMm)} cm`;
  const used = pageLengths(sheet).filter((l) => l > 0).length;
  return `${used} sheet${used === 1 ? '' : 's'} of ${width} × ${formatCm(sheet.settings.pageLengthMm)} cm`;
}

/** "3 designs", or "3 designs, 42 prints" when rows hold several copies. */
function designsText(rows: number, prints: number): string {
  if (rows === 0) return 'No designs yet';
  const designs = `${rows} design${rows === 1 ? '' : 's'}`;
  return prints === rows ? designs : `${designs}, ${prints} prints`;
}

export interface PanelHandlers {
  onPresetMenu(): void;
  /** The user chose how the gap is measured; remembered for new sheets. */
  onSpacing(spacing: Spacing): void;
}

/** The warning flag's tooltip: each warning once, and on a row how many copies have it. */
function warningTitle(
  warnings: Issue[],
  copies: number,
  byKind: Map<Issue['kind'], number>,
): string {
  return [...new Set(warnings.map((w) => w.kind))]
    .map((kind) =>
      copies > 1
        ? `${ISSUE_TEXT[kind]} (${byKind.get(kind) ?? 0} of ${copies} copies)`
        : ISSUE_TEXT[kind],
    )
    .join('\n');
}

/**
 * One row of the list: every copy of one print (same image, size and flips), with its quantity.
 * The row's button chooses all the copies; the counter adds or removes them.
 */
function renderRow(
  store: Store,
  group: DesignGroup,
  asset: ImageAsset | undefined,
  issues: ReadonlyMap<string, Issue[]>,
  marks: { selected: ReadonlySet<string>; locked: ReadonlySet<string> },
): HTMLLIElement {
  const { selected } = marks;
  const d = group.top;
  const copies = group.ids.length;
  const chosen = group.ids.filter((id) => selected.has(id)).length;
  const preview = readyPreview(d.assetId);
  const thumb = preview
    ? el('img', { class: 'thumb', src: preview.thumbUrl, alt: '' })
    : el('span', { class: 'thumb' });
  const flags = el('span', { class: 'design-flags' });
  if (asset?.vector) {
    flags.append(el('span', { class: 'dpi dpi-good', text: 'Vector', title: VECTOR_TEXT }));
  } else if (asset) {
    const level = dpiLevel(effectiveDpi(d, asset));
    flags.append(
      el('span', {
        class: `dpi dpi-${level}`,
        text: `${Math.round(effectiveDpi(d, asset))} DPI`,
        title: level === 'good' ? 'Sharp' : ISSUE_TEXT[level === 'ok' ? 'ok-dpi' : 'low-dpi'],
      }),
    );
  }
  const byKind = new Map<Issue['kind'], number>();
  const warnings: Issue[] = [];
  for (const id of group.ids) {
    const own = (issues.get(id) ?? []).filter((i) => i.kind !== 'ok-dpi' && i.kind !== 'low-dpi');
    warnings.push(...own);
    for (const kind of new Set(own.map((i) => i.kind)))
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
  }
  if (warnings.length) {
    const serious = warnings.some((i) => isSerious(i.kind));
    flags.append(
      el(
        'span',
        {
          class: `flag${serious ? ' danger' : ''}`,
          title: warningTitle(warnings, copies, byKind),
        },
        icon('warning'),
      ),
    );
  }
  const anyLocked = group.ids.some((id) => marks.locked.has(id));
  const box = el('input', {
    type: 'checkbox',
    class: 'design-check',
    [PART]: 'check',
    'aria-label': `Select ${d.name}`,
    checked: chosen === copies,
  });
  box.indeterminate = chosen > 0 && chosen < copies;
  const state = chosen === copies ? ' selected' : chosen > 0 ? ' partial' : '';
  return el(
    'li',
    { class: `design-item${state}`, 'data-id': d.id, 'data-key': group.key },
    // Ticks this row in or out of a multi-selection; shown on a phone only (phone-shell.ts),
    // where there is no Ctrl+click. The label around it is the finger-sized target.
    el('label', { class: 'design-check-hit' }, box),
    el(
      'button',
      {
        type: 'button',
        class: 'design-pick',
        [PART]: 'pick',
        // A plain click replaces the selection, so this is a button, not a toggle; the label
        // says how many copies the row holds and whether they are chosen.
        'aria-label': [
          d.name,
          copies > 1 ? `${copies} copies` : '',
          chosen === copies ? 'selected' : '',
        ]
          .filter(Boolean)
          .join(', '),
      },
      thumb,
      el(
        'span',
        { class: 'design-text' },
        el('span', { class: 'design-name', text: d.name }),
        el(
          'span',
          { class: 'design-meta' },
          fileBadge(asset),
          `${formatCm(d.widthMm)} × ${formatCm(d.heightMm)} cm${anyLocked ? ', locked' : ''}`,
        ),
      ),
    ),
    flags,
    quantityControl(store, group, true),
  );
}

/**
 * A small label with the kind of file a design came from (PNG, SVG...). Images added before file
 * types were kept have none.
 */
export function fileBadge(asset: ImageAsset | undefined): HTMLElement | null {
  return asset?.format
    ? el('span', { class: 'file-type', text: asset.format.toUpperCase() })
    : null;
}

export function mountPanel(
  store: Store,
  getPrefs: () => Prefs,
  handlers: PanelHandlers,
): { render(): void } {
  const meters = byId('film-meters');
  const size = byId('film-size');
  const counts = byId('film-counts');
  const preset = byId<HTMLSelectElement>('preset');
  const width = byId<HTMLInputElement>('sheet-width');
  const gap = byId<HTMLInputElement>('gap');
  const fixedLength = byId<HTMLInputElement>('fixed-length');
  const lengthButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-length]')];
  const spacingButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-spacing]')];
  const list = byId<HTMLUListElement>('design-list');
  const designCount = byId('design-count');

  const setSettings = (patch: Partial<Settings>): void => {
    const sheet = store.get().sheet;
    store.commit({ ...sheet, settings: { ...sheet.settings, ...patch } });
  };

  bindNumber(width, MIN_WIDTH_MM / 10, MAX_WIDTH_MM / 10, (cm) =>
    setSettings({ sheetWidthMm: Math.round(cm * 10 * 10) / 10 }),
  );
  bindNumber(gap, 0, 100, (mm) => setSettings({ gapMm: mm }));
  bindNumber(fixedLength, 1, MAX_SHEET_LENGTH_MM / 10, (cm) =>
    setSettings({ fixedLengthMm: cm * 10 }),
  );
  preset.addEventListener('change', () => {
    const chosen = allPresets(getPrefs()).find((p) => p.id === preset.value);
    if (chosen) setSettings({ sheetWidthMm: chosen.widthMm });
  });
  byId('preset-menu').addEventListener('click', handlers.onPresetMenu);
  for (const button of spacingButtons) {
    button.addEventListener('click', () => {
      const spacing: Spacing = button.dataset['spacing'] === 'box' ? 'box' : 'shape';
      if (spacing === store.get().sheet.settings.spacing) return;
      setSettings({ spacing });
      handlers.onSpacing(spacing);
    });
  }
  for (const button of lengthButtons) {
    button.addEventListener('click', () => {
      const mode = button.dataset['length'] === 'fixed' ? 'fixed' : 'auto';
      const sheet = store.get().sheet;
      // Switching to Fixed starts from the current content length, rounded up to 10 cm.
      const fixed =
        mode === 'fixed' && sheet.settings.lengthMode === 'auto'
          ? Math.max(100, Math.ceil(contentLengthMm(sheet.designs) / 100) * 100)
          : sheet.settings.fixedLengthMm;
      setSettings({ lengthMode: mode, fixedLengthMm: Math.min(fixed, MAX_SHEET_LENGTH_MM) });
    });
  }

  /** The ids of the copies in the row an event happened in. */
  const rowIds = (target: EventTarget | null): string[] => {
    const key = (target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset['key'];
    if (!key) return [];
    return groupDesigns(store.get().sheet.designs).find((g) => g.key === key)?.ids ?? [];
  };
  list.addEventListener('click', (event) => {
    const ids = rowIds(event.target);
    if (ids.length === 0) return;
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      const current = store.get().selection;
      const all = ids.every((id) => current.includes(id));
      store.setSelection(
        all ? current.filter((s) => !ids.includes(s)) : [...new Set([...current, ...ids])],
      );
    } else {
      store.setSelection(ids);
    }
  });
  list.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>('[data-key]');
    // The counter's own keys (arrows step the number, Enter sets it) are not the list's.
    if (!row || target.closest('.qty')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      // Not also the sheet's arrow keys, which would nudge the selected designs.
      event.stopPropagation();
      const next = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
      next?.querySelector<HTMLElement>('.design-pick')?.focus();
    } else if (
      !(event.ctrlKey || event.metaKey || event.altKey) &&
      (event.key === '+' || event.key === '=' || event.key === '-')
    ) {
      event.preventDefault();
      // The quantity, not the sheet's zoom keys.
      event.stopPropagation();
      const key = row.dataset['key'] ?? '';
      const ids = rowIds(row);
      changeQuantity(store, key, ids.length + (event.key === '-' ? -1 : 1));
    }
  });

  let lastListKey = '';

  function render(): void {
    const state: AppState = store.get();
    const { sheet, assets, selection } = state;
    const { settings } = sheet;
    const issues = findIssues(sheet, assets, state.masks);
    const length = sheet.designs.length ? filmLengthMm(sheet) : 0;

    meters.textContent = (length / 1000).toFixed(2);
    size.textContent = sizeText(sheet, length);
    const groups = groupDesigns(sheet.designs);
    const rowsWith = (test: (found: Issue[]) => boolean): number =>
      groups.filter((g) => g.ids.some((id) => test(issues.get(id) ?? []))).length;
    const serious = rowsWith((found) => found.some((i) => isSerious(i.kind)));
    const warned = rowsWith(
      (found) => !found.some((i) => isSerious(i.kind)) && found.some((i) => i.kind !== 'ok-dpi'),
    );
    counts.replaceChildren(
      designsText(groups.length, sheet.designs.length),
      ...(serious
        ? [
            ', ',
            el('span', {
              class: 'danger',
              text: `${serious} need${serious === 1 ? 's' : ''} attention`,
            }),
          ]
        : []),
      ...(warned ? [', ', el('span', { class: 'warn', text: `${warned} with warnings` })] : []),
    );

    const presets = allPresets(getPrefs());
    const match = presets.find((p) => Math.abs(p.widthMm - settings.sheetWidthMm) < 0.05);
    const options = [
      ...presets.map((p) => [p.id, `${p.name} (${formatCm(p.widthMm)} cm)`]),
      ['custom', 'Custom width'],
    ];
    if (
      preset.options.length !== options.length ||
      [...preset.options].some((o, i) => o.textContent !== options[i]?.[1])
    ) {
      preset.replaceChildren(
        ...options.map(([value, label]) => el('option', { value: value ?? '', text: label ?? '' })),
      );
    }
    preset.value = match?.id ?? 'custom';
    setInputValue(width, formatCm(settings.sheetWidthMm));
    setInputValue(gap, String(settings.gapMm));
    setInputValue(fixedLength, formatCm(settings.fixedLengthMm));
    for (const button of lengthButtons) {
      button.setAttribute('aria-checked', String(button.dataset['length'] === settings.lengthMode));
    }
    for (const button of spacingButtons) {
      button.setAttribute('aria-checked', String(button.dataset['spacing'] === settings.spacing));
    }

    designCount.textContent = String(groups.length);
    const listKey = JSON.stringify([sheet.designs, selection, [...issues], [...assets.keys()]]);
    if (listKey === lastListKey) return;
    lastListKey = listKey;
    // Drawing again replaces the row's controls; put the focus back on the same one.
    const active = document.activeElement as HTMLElement | null;
    const focusedKey = list.contains(active)
      ? active?.closest('[data-key]')?.getAttribute('data-key')
      : null;
    const focusedPart = active?.getAttribute(PART) ?? 'pick';
    const selected = new Set(selection);
    const locked = new Set(sheet.designs.filter((d) => d.locked).map((d) => d.id));
    // Top of the stack first, like layers in a design tool.
    const rows = groups.map((g) =>
      renderRow(store, g, assets.get(g.top.assetId), issues, { selected, locked }),
    );
    list.replaceChildren(
      ...(rows.length
        ? rows
        : [el('li', { class: 'list-empty', text: 'Designs you add appear here.' })]),
    );
    if (focusedKey) {
      const row = list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`);
      const part = row?.querySelector<HTMLElement>(`[${PART}="${focusedPart}"]`);
      (part && !(part as HTMLButtonElement).disabled
        ? part
        : row?.querySelector<HTMLElement>('.design-pick')
      )?.focus({ preventScroll: true });
    }
    const selectedRow = list.querySelector<HTMLElement>(
      '.design-item.selected, .design-item.partial',
    );
    if (selectedRow) revealInOwnBox(selectedRow);
  }

  return { render };
}
