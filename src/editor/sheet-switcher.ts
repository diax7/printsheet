/**
 * The sheet switcher: a top-bar button showing the open sheet's name. Its menu starts a new
 * sheet, lists the sheets kept in this browser (Recent sheets, `store/recent.ts`) so one click
 * switches, renames the open sheet, and opens the Recent sheets dialog for the rest. Switching
 * keeps the open sheet first (`main.ts`), so nothing is lost.
 */
import { filmLengthMm } from '@/model/pages';
import { byId, el, toast } from '@/editor/dom';
import { openMenu, SEPARATOR, type MenuEntry } from '@/editor/menu';
import { defaultName, type Recent, type RecentHeader, type RecentItem } from '@/store/recent';
import type { Store } from '@/store/store';

/** How many other sheets the menu lists; the rest are in Recent sheets. */
const LISTED = 8;
const MAX_NAME = 120;

export interface SwitcherDeps {
  store: Store;
  recent: Recent;
  /** The id the open sheet is (or will be) kept under. */
  currentId(): string;
  /** Switch to a kept sheet, keeping the open one first. */
  open(id: string): Promise<void>;
  /** Start an empty sheet, keeping the open one first. */
  newSheet(): Promise<void>;
  /** Keep the open sheet now; an error message, or null when kept. */
  keepCurrent(): Promise<string | null>;
  /** The Recent sheets dialog. */
  allSheets(): void;
  /** Kept sheets changed here (a rename): refresh what shows them elsewhere. */
  changed(): void;
}

const isHeader = (item: RecentItem): item is RecentHeader => !('damaged' in item);
const metres = (mm: number): string => `${(mm / 1000).toFixed(2)} m`;

/** Mounts the switcher on `#sheet-switcher`. `render` after a sheet change, `refresh` after a switch. */
export function mountSheetSwitcher(deps: SwitcherDeps): {
  render(): void;
  refresh(): Promise<void>;
} {
  const button = byId<HTMLButtonElement>('sheet-switcher');
  const label = byId('sheet-switcher-name');
  let headers: RecentHeader[] = [];

  const header = (): RecentHeader | undefined => headers.find((h) => h.id === deps.currentId());

  /** The name the user gave, else the default for the designs as they are now. */
  function currentName(): string {
    const kept = header();
    if (kept && kept.named !== false) return kept.name;
    const { sheet } = deps.store.get();
    return sheet.designs.length ? defaultName(sheet) : 'New sheet';
  }

  function render(): void {
    const name = currentName();
    label.textContent = name;
    button.title = `${name}: switch sheets`;
  }

  async function refresh(): Promise<void> {
    try {
      headers = (await deps.recent.list()).filter(isHeader);
    } catch (error) {
      console.warn('Recent sheets could not be read for the switcher.', error);
      headers = [];
    }
    render();
  }

  function entries(): MenuEntry[] {
    const { sheet } = deps.store.get();
    const empty = sheet.designs.length === 0;
    const others = headers.filter((h) => h.id !== deps.currentId()).slice(0, LISTED);
    return [
      { label: 'New sheet', icon: 'plus', run: () => void deps.newSheet() },
      SEPARATOR,
      {
        label: currentName(),
        icon: 'check',
        detail: empty ? '' : metres(filmLengthMm(sheet)),
        current: true,
        run: () => undefined,
      },
      ...others.map((h): MenuEntry => ({
        label: h.name,
        detail: metres(h.summary.lengthMm),
        run: () => void deps.open(h.id).then(refresh),
      })),
      SEPARATOR,
      {
        label: 'Rename…',
        icon: 'edit',
        disabled: empty && !header(),
        run: () => openRenameDialog(deps, currentName(), refresh),
      },
      { label: 'Recent sheets…', icon: 'clock', run: () => deps.allSheets() },
    ];
  }

  button.addEventListener('click', (event) => {
    void refresh().then(() => {
      button.setAttribute('aria-expanded', 'true');
      openMenu({
        label: 'Sheets',
        entries: entries(),
        at: button,
        returnFocus: button,
        // A click leaves focus where it was; Enter or Space (detail 0) focuses the first item.
        focusFirst: event.detail === 0,
        onClose: () => button.setAttribute('aria-expanded', 'false'),
      });
    });
  });

  void refresh();
  return { render, refresh };
}

/**
 * Rename the open sheet. One never kept is kept first, so the name has an entry to live on; an
 * empty sheet has nothing to keep, so Rename is disabled for it.
 */
function openRenameDialog(deps: SwitcherDeps, name: string, done: () => Promise<void>): void {
  const dialog = byId<HTMLDialogElement>('rename-dialog');
  const field = el('input', {
    type: 'text',
    id: 'rename-field',
    maxlength: String(MAX_NAME),
    value: name,
    'aria-label': 'Sheet name',
  });
  const cancel = el('button', { class: 'btn btn-outline', type: 'button', text: 'Cancel' });
  const save = el('button', { class: 'btn btn-primary', type: 'submit', text: 'Save' });
  const form = el(
    'form',
    { method: 'dialog' },
    el(
      'div',
      { class: 'dialog-body' },
      el('h2', { id: 'rename-title', text: 'Rename sheet' }),
      field,
    ),
    el('div', { class: 'dialog-actions' }, cancel, save),
  );
  cancel.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const label = field.value.trim();
    if (!label) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
      return;
    }
    dialog.close();
    void rename(deps, label).then(done);
  });
  dialog.replaceChildren(form);
  dialog.showModal();
  field.select();
}

async function rename(deps: SwitcherDeps, label: string): Promise<void> {
  const failed = await deps.keepCurrent();
  if (failed) {
    toast(failed, 'error');
    return;
  }
  try {
    await deps.recent.rename(deps.currentId(), label);
    deps.changed();
  } catch (error) {
    toast(
      `Could not rename the sheet: ${error instanceof Error ? error.message : String(error)}`,
      'error',
    );
  }
}
