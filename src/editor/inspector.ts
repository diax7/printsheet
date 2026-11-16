/**
 * Right panel: everything about the selection. One design: name, exact size in cm (typed),
 * angle, flips, lock, copies, layer order, alignment to the sheet. Several: align, distribute,
 * duplicate, arrange, delete. Nothing selected: what to do next and the keyboard shortcuts.
 */
import { align, distribute, type AlignEdge } from '@/model/align';
import { autoArrange, placeCopies, MAX_COPIES } from '@/model/arrange';
import { findIssues } from '@/model/checks';
import { dpiLevel, effectiveDpi, unionFootprint } from '@/model/geometry';
import {
  duplicateDesigns,
  moveOntoSheet,
  normalizeAngle,
  removeDesigns,
  reorder,
  resizeKeepingCorner,
  rotateBy,
  updateDesign,
  updateDesigns,
} from '@/model/ops';
import { formatCm } from '@/model/units';
import type { Design } from '@/model/types';
import { readyPreview } from '@/image/previews';
import { byId, el, icon, readNumber, setInputValue, toast } from '@/editor/dom';
import { ISSUE_TEXT, isSerious } from '@/editor/panel';
import type { Store } from '@/store/store';

export const newId = (): string => `d-${crypto.randomUUID().slice(0, 8)}`;

function iconButton(
  name: string,
  label: string,
  onClick: () => void,
  disabled = false,
): HTMLButtonElement {
  const button = el(
    'button',
    { class: 'icon-btn', type: 'button', 'aria-label': label, title: label, disabled },
    icon(name),
  );
  button.addEventListener('click', onClick);
  return button;
}

function textButton(
  name: string,
  label: string,
  onClick: () => void,
  cls = 'btn btn-outline',
): HTMLButtonElement {
  const button = el('button', { class: cls, type: 'button' }, icon(name), label);
  button.addEventListener('click', onClick);
  return button;
}

export function mountInspector(
  store: Store,
  getAllowRotate: () => boolean,
  setAllowRotate: (v: boolean) => void,
): { render(): void } {
  const host = byId('inspector');
  let lastKey = '';

  const commit = (next: ReturnType<typeof updateDesign>, selection?: string[]): void =>
    store.commit(next, selection ? { selection } : {});

  function alignRow(ids: string[], single: boolean): HTMLElement {
    const edges: Array<[AlignEdge, string, string]> = [
      ['left', 'align-left', 'Align left'],
      ['center', 'align-center', 'Centre horizontally'],
      ['right', 'align-right', 'Align right'],
      ['top', 'align-top', 'Align top'],
      ['middle', 'align-middle', 'Centre vertically'],
      ['bottom', 'align-bottom', 'Align bottom'],
    ];
    const row = el('div', { class: 'tool-row' });
    for (const [edge, iconName, label] of edges) {
      row.append(
        iconButton(iconName, `${label}${single ? ' on the sheet' : ''}`, () =>
          commit(align(store.get().sheet, ids, edge)),
        ),
      );
    }
    return row;
  }

  function sizeFields(d: Design): HTMLElement {
    const w = el('input', {
      type: 'number',
      step: '0.1',
      min: '0.1',
      inputmode: 'decimal',
      id: 'insp-width',
      'aria-label': 'Width in cm',
    });
    const h = el('input', {
      type: 'number',
      step: '0.1',
      min: '0.1',
      inputmode: 'decimal',
      id: 'insp-height',
      'aria-label': 'Height in cm',
    });
    const a = el('input', {
      type: 'number',
      step: '1',
      inputmode: 'decimal',
      id: 'insp-angle',
      'aria-label': 'Angle in degrees',
    });
    setInputValue(w, formatCm(d.widthMm));
    setInputValue(h, formatCm(d.heightMm));
    setInputValue(a, String(Math.round(d.angleDeg * 10) / 10));
    const keep = el('input', { type: 'checkbox', id: 'insp-ratio', checked: true });
    const apply = (which: 'w' | 'h'): void => {
      const input = which === 'w' ? w : h;
      const cm = readNumber(input);
      if (cm === null || cm <= 0 || cm > 10000) {
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      const current = store.get().sheet.designs.find((x) => x.id === d.id);
      if (!current) return;
      const mm = cm * 10;
      const ratio = current.heightMm / current.widthMm;
      const [w2, h2] =
        which === 'w'
          ? [mm, keep.checked ? mm * ratio : current.heightMm]
          : [keep.checked ? mm / ratio : current.widthMm, mm];
      commit(resizeKeepingCorner(store.get().sheet, d.id, w2, h2));
    };
    w.addEventListener('change', () => apply('w'));
    h.addEventListener('change', () => apply('h'));
    a.addEventListener('change', () => {
      const deg = readNumber(a);
      if (deg === null) {
        a.setAttribute('aria-invalid', 'true');
        return;
      }
      commit(updateDesign(store.get().sheet, d.id, { angleDeg: normalizeAngle(deg) }));
    });
    return el(
      'div',
      {},
      el(
        'div',
        { class: 'grid-2' },
        el('label', { class: 'field' }, el('span', { text: 'Width (cm)' }), w),
        el('label', { class: 'field' }, el('span', { text: 'Height (cm)' }), h),
      ),
      el('label', { class: 'checkbox' }, keep, 'Keep proportions'),
      el(
        'label',
        { class: 'field', style: 'margin-top:10px' },
        el('span', { text: 'Angle (degrees)' }),
        a,
      ),
    );
  }

  function renderSingle(d: Design): void {
    const { sheet, assets } = store.get();
    const asset = assets.get(d.assetId);
    const issues = findIssues(sheet, assets).get(d.id) ?? [];
    const preview = readyPreview(d.assetId);
    const name = el('input', {
      type: 'text',
      id: 'insp-name',
      maxlength: '120',
      'aria-label': 'Design name',
    });
    setInputValue(name, d.name);
    name.addEventListener('change', () => {
      const value = name.value.trim();
      if (value) commit(updateDesign(store.get().sheet, d.id, { name: value.slice(0, 120) }));
    });
    const dpi = asset ? effectiveDpi(d, asset) : 0;
    const level = dpiLevel(dpi);
    const copies = el('input', {
      type: 'number',
      min: '1',
      max: String(MAX_COPIES),
      step: '1',
      value: '1',
      id: 'insp-copies',
      'aria-label': 'Number of copies',
    });

    host.replaceChildren(
      el(
        'div',
        { class: 'inspector' },
        el(
          'section',
          { class: 'inspector-section' },
          el(
            'div',
            { class: 'preview-box' },
            preview ? el('img', { src: preview.thumbUrl, alt: `Preview of ${d.name}` }) : null,
          ),
          el('p', {
            class: 'big-size',
            text: `${formatCm(d.widthMm)} × ${formatCm(d.heightMm)} cm`,
          }),
          asset
            ? el('p', {
                class: `hint dpi-text-${level}`,
                text: `${Math.round(dpi)} DPI at this size, from a ${asset.widthPx} × ${asset.heightPx} px image`,
              })
            : null,
          issues.length
            ? el(
                'ul',
                { class: 'issues' },
                ...[...new Set(issues.map((i) => i.kind))].map((k) =>
                  el('li', { class: isSerious(k) ? 'danger' : '', text: ISSUE_TEXT[k] }),
                ),
              )
            : null,
          issues.some((i) => i.kind === 'outside')
            ? textButton(
                'arrange',
                'Move onto the sheet',
                () => commit(moveOntoSheet(store.get().sheet, [d.id])),
                'btn btn-primary-soft',
              )
            : null,
        ),
        el(
          'section',
          { class: 'inspector-section' },
          el('label', { class: 'field' }, el('span', { text: 'Name' }), name),
          sizeFields(d),
        ),
        el(
          'section',
          { class: 'inspector-section' },
          el('h2', { text: 'Arrange' }),
          el(
            'div',
            { class: 'tool-row' },
            iconButton(
              'rotate-left',
              'Rotate 90° left',
              () => commit(rotateBy(store.get().sheet, [d.id], -90)),
              d.locked,
            ),
            iconButton(
              'rotate-right',
              'Rotate 90° right',
              () => commit(rotateBy(store.get().sheet, [d.id], 90)),
              d.locked,
            ),
            iconButton('flip-h', 'Flip horizontally', () =>
              commit(updateDesign(store.get().sheet, d.id, { flipX: !d.flipX })),
            ),
            iconButton('flip-v', 'Flip vertically', () =>
              commit(updateDesign(store.get().sheet, d.id, { flipY: !d.flipY })),
            ),
            iconButton('forward', 'Bring forward', () =>
              commit(reorder(store.get().sheet, d.id, 'forward')),
            ),
            iconButton('back', 'Send backward', () =>
              commit(reorder(store.get().sheet, d.id, 'back')),
            ),
          ),
          el('p', { class: 'label', style: 'margin:10px 0 6px', text: 'Align on the sheet' }),
          alignRow([d.id], true),
          el(
            'div',
            { class: 'lock-row' },
            textButton(
              d.locked ? 'unlock' : 'lock',
              d.locked ? 'Unlock' : 'Lock position',
              () => commit(updateDesign(store.get().sheet, d.id, { locked: !d.locked })),
              'btn btn-quiet',
            ),
          ),
        ),
        el(
          'section',
          { class: 'inspector-section' },
          el('h2', { text: 'Copies' }),
          el(
            'div',
            { class: 'row' },
            copies,
            textButton('copies', 'Add copies', () => {
              const n = Math.floor(readNumber(copies) ?? 0);
              if (n < 1 || n > MAX_COPIES) {
                copies.setAttribute('aria-invalid', 'true');
                toast(`Enter a number of copies from 1 to ${MAX_COPIES}.`, 'error');
                return;
              }
              const result = placeCopies(store.get().sheet, d.id, n, newId);
              commit(result.sheet, [d.id, ...result.newIds]);
              toast(`Added ${n} ${n === 1 ? 'copy' : 'copies'} of "${d.name}".`);
            }),
          ),
          el('p', {
            class: 'hint',
            text: 'Copies go into free space on the sheet, keeping the cutting gap.',
          }),
        ),
        el(
          'section',
          { class: 'inspector-section' },
          el(
            'div',
            { class: 'tool-row' },
            textButton('duplicate', 'Duplicate', () => {
              const result = duplicateDesigns(store.get().sheet, [d.id], newId);
              commit(result.sheet, result.newIds);
            }),
            textButton(
              'delete',
              'Delete',
              () => commit(removeDesigns(store.get().sheet, [d.id]), []),
              'btn btn-outline',
            ),
          ),
        ),
      ),
    );
  }

  function renderMany(ids: string[]): void {
    const { sheet } = store.get();
    const chosen = sheet.designs.filter((d) => ids.includes(d.id));
    const box = unionFootprint(chosen);
    const allowRotate = el('input', { type: 'checkbox', checked: getAllowRotate() });
    allowRotate.addEventListener('change', () => setAllowRotate(allowRotate.checked));
    const anyLocked = chosen.some((d) => d.locked);
    host.replaceChildren(
      el(
        'div',
        { class: 'inspector' },
        el(
          'section',
          { class: 'inspector-section' },
          el('p', { class: 'big-size', text: `${chosen.length} designs` }),
          box
            ? el('p', {
                class: 'hint',
                text: `Together ${formatCm(box.maxX - box.minX)} × ${formatCm(box.maxY - box.minY)} cm`,
              })
            : null,
        ),
        el(
          'section',
          { class: 'inspector-section' },
          el('h2', { text: 'Align' }),
          alignRow(ids, false),
          el('p', {
            class: 'label',
            style: 'margin:10px 0 6px',
            text: 'Distribute evenly (3 or more)',
          }),
          el(
            'div',
            { class: 'tool-row' },
            iconButton(
              'distribute-h',
              'Distribute horizontally',
              () => commit(distribute(store.get().sheet, ids, 'horizontal')),
              ids.length < 3,
            ),
            iconButton(
              'distribute-v',
              'Distribute vertically',
              () => commit(distribute(store.get().sheet, ids, 'vertical')),
              ids.length < 3,
            ),
          ),
        ),
        el(
          'section',
          { class: 'inspector-section' },
          el('h2', { text: 'Pack these designs' }),
          el(
            'label',
            { class: 'checkbox', style: 'margin-bottom:8px' },
            allowRotate,
            'Allow turning 90° to save film',
          ),
          textButton('arrange', 'Arrange selection', () =>
            commit(autoArrange(store.get().sheet, ids, { allowRotate: getAllowRotate() })),
          ),
        ),
        el(
          'section',
          { class: 'inspector-section' },
          el(
            'div',
            { class: 'tool-row' },
            textButton('duplicate', 'Duplicate', () => {
              const result = duplicateDesigns(store.get().sheet, ids, newId);
              commit(result.sheet, result.newIds);
            }),
            textButton(anyLocked ? 'unlock' : 'lock', anyLocked ? 'Unlock all' : 'Lock all', () =>
              commit(
                updateDesigns(
                  store.get().sheet,
                  new Map(ids.map((id) => [id, { locked: !anyLocked }])),
                ),
              ),
            ),
            textButton('delete', 'Delete', () => commit(removeDesigns(store.get().sheet, ids), [])),
          ),
        ),
      ),
    );
  }

  function renderNone(): void {
    const shortcuts: Array<[string, string]> = [
      ['Ctrl+V', 'Paste an image'],
      ['Ctrl+A', 'Select all'],
      ['Ctrl+D', 'Duplicate'],
      ['Delete', 'Remove'],
      ['Arrows', 'Move 1 mm (Shift: 1 cm)'],
      ['Ctrl+Z', 'Undo'],
      ['Ctrl+Shift+Z', 'Redo'],
      ['Ctrl+wheel', 'Zoom'],
      ['Ctrl+S', 'Save project'],
    ];
    host.replaceChildren(
      el(
        'div',
        { class: 'inspector inspector-empty' },
        el('h2', { text: 'Nothing selected' }),
        el('p', {
          text: 'Click a design to see and change its exact size. Drag across the sheet to select several.',
        }),
        el('h2', { text: 'Shortcuts' }),
        el(
          'dl',
          { class: 'kbd-list' },
          ...shortcuts.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]),
        ),
      ),
    );
  }

  function render(): void {
    const { sheet, selection, assets } = store.get();
    const chosen = sheet.designs.filter((d) => selection.includes(d.id));
    const key = JSON.stringify([
      chosen,
      selection.length,
      [...findIssues(sheet, assets).entries()].filter(([id]) => selection.includes(id)),
      sheet.settings,
    ]);
    if (key === lastKey) return;
    // Re-rendering replaces the inputs; put focus back in the field that had it.
    const active = document.activeElement;
    const focusedId = active instanceof HTMLElement && host.contains(active) ? active.id : '';
    lastKey = key;
    const first = chosen[0];
    if (chosen.length === 1 && first) renderSingle(first);
    else if (chosen.length > 1) renderMany(chosen.map((d) => d.id));
    else renderNone();
    if (focusedId) document.getElementById(focusedId)?.focus();
  }

  return { render };
}
