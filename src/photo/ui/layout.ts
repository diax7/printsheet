/**
 * The Photo Editor's elements. On a computer: a top bar, the tool rail on the left, the photo in
 * the middle and the options with History on the right. On a phone the same elements become a
 * top bar, the photo, and a tool strip at the bottom that gives way to the open tool's options
 * (CSS moves them; nothing is built twice).
 */
import { el, icon } from '@/editor/dom';
import type { StageBackground, StageView } from '@/photo/ui/stage';
import type { Tool } from '@/photo/ui/tool';

export interface EditorLayout {
  root: HTMLElement;
  close: HTMLButtonElement;
  undo: HTMLButtonElement;
  redo: HTMLButtonElement;
  compare: HTMLButtonElement;
  history: HTMLButtonElement;
  done: HTMLButtonElement;
  tools: Map<string, HTMLButtonElement>;
  side: HTMLElement;
  toolPanel: HTMLElement;
  toolTitle: HTMLElement;
  toolBody: HTMLElement;
  toolCancel: HTMLButtonElement;
  toolReset: HTMLButtonElement;
  toolApply: HTMLButtonElement;
  historyPanel: HTMLElement;
  historyList: HTMLOListElement;
  zoomOut: HTMLButtonElement;
  zoomValue: HTMLButtonElement;
  zoomIn: HTMLButtonElement;
  backgrounds: Map<StageBackground, HTMLButtonElement>;
}

function iconButton(name: string, label: string, extra: Record<string, string> = {}) {
  return el(
    'button',
    { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, ...extra },
    icon(name),
  );
}

function topBar(name: string): Pick<
  EditorLayout,
  'close' | 'undo' | 'redo' | 'compare' | 'history' | 'done'
> & {
  element: HTMLElement;
} {
  const close = iconButton('close', 'Close without saving (Esc)');
  const undo = iconButton('undo', 'Undo (Ctrl+Z)');
  const redo = iconButton('redo', 'Redo (Ctrl+Shift+Z)');
  const compare = iconButton('compare', 'Compare with the photo as it was (\\)', {
    'aria-pressed': 'false',
  });
  compare.classList.add('toggle');
  const history = iconButton('history', 'History', { 'aria-pressed': 'false' });
  history.classList.add('toggle', 'pe-history-toggle');
  const done = el(
    'button',
    { type: 'button', class: 'btn btn-primary pe-done', title: 'Done (Ctrl+Enter)' },
    icon('check'),
    'Done',
  );
  const element = el(
    'header',
    { class: 'pe-top' },
    close,
    el('h2', { class: 'pe-title', id: 'pe-title', text: name }),
    el('div', { class: 'pe-top-actions' }, undo, redo, compare, history),
    done,
  );
  return { element, close, undo, redo, compare, history, done };
}

function toolRail(tools: readonly Tool[]): {
  element: HTMLElement;
  buttons: Map<string, HTMLButtonElement>;
} {
  const buttons = new Map<string, HTMLButtonElement>();
  for (const tool of tools) {
    const button = el(
      'button',
      {
        type: 'button',
        class: 'pe-tool-btn',
        'data-tool': tool.id,
        'aria-pressed': 'false',
        title: `${tool.label} (${tool.key.toUpperCase()})`,
      },
      icon(tool.icon),
      el('span', { text: tool.label }),
    );
    buttons.set(tool.id, button);
  }
  const element = el('nav', { class: 'pe-rail', 'aria-label': 'Tools' }, ...buttons.values());
  return { element, buttons };
}

function viewBar(): Pick<EditorLayout, 'zoomOut' | 'zoomValue' | 'zoomIn' | 'backgrounds'> & {
  element: HTMLElement;
} {
  const zoomOut = iconButton('minus', 'Zoom out (Ctrl+-)');
  const zoomIn = iconButton('plus', 'Zoom in (Ctrl+=)');
  const zoomValue = el('button', {
    type: 'button',
    class: 'zoom-value',
    title: 'Zoom',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    text: 'Fit',
  });
  const backgrounds = new Map<StageBackground, HTMLButtonElement>();
  const names: Array<[StageBackground, string]> = [
    ['checker', 'Transparent background'],
    ['white', 'White shirt'],
    ['black', 'Black shirt'],
    ['ink', 'White ink view'],
  ];
  for (const [bg, label] of names) {
    backgrounds.set(
      bg,
      el('button', {
        type: 'button',
        class: `pe-swatch pe-swatch-${bg}`,
        'aria-label': label,
        title: label,
        'aria-pressed': String(bg === 'checker'),
      }),
    );
  }
  const element = el(
    'div',
    { class: 'pe-view' },
    el(
      'div',
      { class: 'pe-swatches', role: 'group', 'aria-label': 'Background' },
      ...backgrounds.values(),
    ),
    el(
      'div',
      { class: 'pe-zoom', role: 'group', 'aria-label': 'Zoom' },
      zoomOut,
      zoomValue,
      zoomIn,
    ),
  );
  return { element, zoomOut, zoomValue, zoomIn, backgrounds };
}

function sidePanel(): Pick<
  EditorLayout,
  | 'side'
  | 'toolPanel'
  | 'toolTitle'
  | 'toolBody'
  | 'toolCancel'
  | 'toolReset'
  | 'toolApply'
  | 'historyPanel'
  | 'historyList'
> {
  const toolCancel = iconButton('close', 'Cancel this tool (Esc)');
  const toolTitle = el('h3', { class: 'pe-tool-title' });
  const toolReset = el('button', { type: 'button', class: 'btn btn-quiet', text: 'Reset' });
  const toolApply = el(
    'button',
    { type: 'button', class: 'btn btn-primary-soft pe-apply', title: 'Apply (Enter)' },
    icon('check'),
    'Apply',
  );
  const toolBody = el('div', { class: 'pe-tool-body' });
  const toolPanel = el(
    'section',
    { class: 'pe-tool', hidden: true, 'aria-labelledby': 'pe-tool-title' },
    el('div', { class: 'pe-tool-head' }, toolCancel, toolTitle, toolReset, toolApply),
    toolBody,
  );
  toolTitle.id = 'pe-tool-title';
  const historyList = el('ol', { class: 'pe-steps' });
  const historyPanel = el(
    'section',
    { class: 'pe-history', 'aria-labelledby': 'pe-history-title' },
    el('h3', { id: 'pe-history-title', text: 'History' }),
    historyList,
  );
  const side = el('aside', { class: 'pe-side' }, toolPanel, historyPanel);
  return {
    side,
    toolPanel,
    toolTitle,
    toolBody,
    toolCancel,
    toolReset,
    toolApply,
    historyPanel,
    historyList,
  };
}

/** Builds the editor around `stage`, titled with the design's name. */
export function buildLayout(name: string, stage: StageView, tools: readonly Tool[]): EditorLayout {
  const top = topBar(name);
  const rail = toolRail(tools);
  const view = viewBar();
  const side = sidePanel();
  const main = el('div', { class: 'pe-main' }, stage.element, view.element);
  const root = el(
    'div',
    { class: 'pe', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pe-title' },
    top.element,
    el('div', { class: 'pe-body' }, rail.element, main, side.side),
  );
  return { root, ...top, tools: rail.buttons, ...view, ...side };
}
