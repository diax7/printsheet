/**
 * Recent sheets on screen: the dialog (File → Recent sheets…) and the latest three on the empty
 * sheet. A tap on a card opens that sheet; More holds Open a copy, Rename and Delete. The sheet
 * that is open now is marked and cannot be opened or deleted from here.
 */
import { formatM } from '@/model/units';
import type { Recent, RecentHeader, RecentItem } from '@/store/recent';
import { byId, el, icon, toast } from '@/editor/dom';

export interface RecentDeps {
  recent: Recent;
  /** The id of the sheet that is open now. */
  currentId(): string;
  /** Open an entry; with `copy`, under a fresh id so the entry stays as it was. */
  open(id: string, copy: boolean): Promise<void>;
  /** The list changed in the dialog (a rename or a delete): refresh what shows it elsewhere. */
  changed(): void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "14 Dec 2026, 3:40 PM". */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  const hour = d.getHours() % 12 || 12;
  const minute = String(d.getMinutes()).padStart(2, '0');
  const half = d.getHours() < 12 ? 'AM' : 'PM';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hour}:${minute} ${half}`;
}

function summaryText(h: RecentHeader): string {
  const { lengthMm, designs, prints } = h.summary;
  const rows = `${designs} design${designs === 1 ? '' : 's'}`;
  return `${formatM(lengthMm)} · ${prints === designs ? rows : `${rows}, ${prints} prints`}`;
}

const isHeader = (item: RecentItem): item is RecentHeader => !('damaged' in item);

/** Object URLs made for thumbnails, revoked when the list they belong to goes away. */
const urls = new Set<string>();
function revokeAll(): void {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
}

/** The thumbnail; an empty one (it could not be drawn) leaves a blank box, never a broken image. */
function thumbBox(url: string): HTMLElement {
  const img = el('img', { src: url, alt: '' });
  img.addEventListener('error', () => img.remove(), { once: true });
  return el('span', { class: 'recent-thumb' }, img);
}

function damagedCard(deps: RecentDeps, id: string, redraw: () => void): HTMLElement {
  const remove = el('button', { class: 'btn btn-quiet', type: 'button', text: 'Delete' });
  remove.addEventListener('click', () => void deps.recent.remove(id).then(redraw, report));
  return el(
    'li',
    { class: 'recent-card recent-damaged' },
    el('span', { class: 'recent-text' }, el('strong', { text: 'Damaged sheet' })),
    remove,
  );
}

function report(error: unknown): void {
  toast(error instanceof Error ? error.message : String(error), 'error');
}

function renameRow(deps: RecentDeps, h: RecentHeader, redraw: () => void): HTMLElement {
  const name = el('input', {
    type: 'text',
    maxlength: '120',
    value: h.name,
    'aria-label': `New name for ${h.name}`,
  });
  const save = el('button', { class: 'btn btn-primary', type: 'button', text: 'Save name' });
  const commit = (): void => void deps.recent.rename(h.id, name.value).then(redraw, report);
  save.addEventListener('click', commit);
  name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  });
  queueMicrotask(() => name.select());
  return el('div', { class: 'recent-actions' }, name, save);
}

function actionsRow(
  deps: RecentDeps,
  h: RecentHeader,
  isOpen: boolean,
  redraw: () => void,
  close: () => void,
): HTMLElement {
  const copy = el('button', { class: 'btn btn-outline', type: 'button', text: 'Open a copy' });
  copy.addEventListener('click', () => {
    close();
    void deps.open(h.id, true);
  });
  const rename = el('button', { class: 'btn btn-outline', type: 'button', text: 'Rename' });
  const remove = el('button', {
    class: 'btn btn-outline',
    type: 'button',
    text: 'Delete',
    disabled: isOpen,
  });
  remove.addEventListener('click', () => void deps.recent.remove(h.id).then(redraw, report));
  const row = el('div', { class: 'recent-actions' }, copy, rename, remove);
  rename.addEventListener('click', () => row.replaceWith(renameRow(deps, h, redraw)));
  return row;
}

function card(
  deps: RecentDeps,
  h: RecentHeader,
  redraw: () => void,
  close: () => void,
): HTMLElement {
  const isOpen = h.id === deps.currentId();
  const url = URL.createObjectURL(h.thumb);
  urls.add(url);
  const open = el(
    'button',
    {
      class: 'recent-open',
      type: 'button',
      disabled: isOpen,
      'aria-label': isOpen ? `${h.name}, open now` : `Open ${h.name}`,
    },
    thumbBox(url),
    el(
      'span',
      { class: 'recent-text' },
      el('strong', { text: h.name }),
      el('span', { class: 'hint', text: formatDate(h.savedAt) }),
      el('span', { class: 'hint', text: summaryText(h) }),
      isOpen ? el('span', { class: 'recent-badge', text: 'Open now' }) : null,
    ),
  );
  open.addEventListener('click', () => {
    close();
    void deps.open(h.id, false);
  });
  const more = el(
    'button',
    {
      class: 'icon-btn recent-more',
      type: 'button',
      'aria-expanded': 'false',
      'aria-label': `More for ${h.name}`,
    },
    icon('more'),
  );
  const item = el(
    'li',
    { class: `recent-card${isOpen ? ' is-open' : ''}`, 'data-id': h.id },
    open,
    more,
  );
  more.addEventListener('click', () => {
    const shown = item.querySelector('.recent-actions');
    if (shown) shown.remove();
    else item.append(actionsRow(deps, h, isOpen, redraw, close));
    more.setAttribute('aria-expanded', String(!shown));
  });
  return item;
}

async function storageLine(): Promise<string> {
  let used = '';
  try {
    const estimate = await navigator.storage?.estimate?.();
    const mb = (estimate?.usage ?? -1) / 1e6;
    if (mb >= 0) used = ` Using ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB.`;
  } catch {
    // Not available here; the line just leaves the figure out.
  }
  return `Kept in this browser only, which can clear them. Save keeps a project file.${used}`;
}

/** File → Recent sheets…: every entry, newest first. */
export async function openRecentDialog(deps: RecentDeps): Promise<void> {
  const dialog = byId<HTMLDialogElement>('recent-dialog');
  const closeButton = el('button', { class: 'btn btn-outline', type: 'button', text: 'Close' });
  const close = (): void => dialog.close();
  closeButton.addEventListener('click', close);
  dialog.addEventListener(
    'close',
    () => {
      revokeAll();
      deps.changed();
    },
    { once: true },
  );
  const draw = async (): Promise<void> => {
    revokeAll();
    const items = await deps.recent.list();
    const list = items.length
      ? el(
          'ul',
          { class: 'recent-list', 'aria-label': 'Recent sheets' },
          ...items.map((item) =>
            isHeader(item)
              ? card(deps, item, () => void draw(), close)
              : damagedCard(deps, item.id, () => void draw()),
          ),
        )
      : el('p', { class: 'hint', text: 'No recent sheets yet.' });
    dialog.replaceChildren(
      el(
        'div',
        { class: 'dialog-body' },
        el('h2', { id: 'recent-title', text: 'Recent sheets' }),
        list,
        el('p', { class: 'hint recent-foot', text: await storageLine() }),
      ),
      el('div', { class: 'dialog-actions' }, closeButton),
    );
  };
  try {
    await draw();
  } catch (error) {
    report(error);
    return;
  }
  if (!dialog.open) dialog.showModal();
}

/** The latest three on the empty sheet, with a way to the rest; hidden when there are none. */
export async function renderRecentStart(deps: RecentDeps): Promise<void> {
  const host = byId('recent-start');
  let items: RecentItem[] = [];
  try {
    items = (await deps.recent.list()).filter(isHeader).slice(0, 3);
  } catch {
    items = [];
  }
  host.hidden = items.length === 0;
  if (!items.length) {
    host.replaceChildren();
    return;
  }
  const all = el('button', { class: 'btn btn-quiet', type: 'button', text: 'All recent sheets' });
  all.addEventListener('click', () => void openRecentDialog(deps));
  host.replaceChildren(
    el('p', { class: 'label', text: 'Recent sheets' }),
    el(
      'ul',
      { class: 'recent-list recent-list-small', 'aria-label': 'Latest recent sheets' },
      ...items.filter(isHeader).map((h) => {
        const url = URL.createObjectURL(h.thumb);
        const open = el(
          'button',
          { class: 'recent-open', type: 'button', 'aria-label': `Open ${h.name}` },
          thumbBox(url),
          el(
            'span',
            { class: 'recent-text' },
            el('strong', { text: h.name }),
            el('span', { class: 'hint', text: summaryText(h) }),
          ),
        );
        open
          .querySelector('img')
          ?.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
        open.addEventListener('click', () => void deps.open(h.id, false));
        return el('li', { class: 'recent-card' }, open);
      }),
    ),
    all,
  );
}
