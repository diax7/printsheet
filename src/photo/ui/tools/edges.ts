/** Edges: shrink the outline by 0, 1 or 2 pixels, and remove the fringe. */
import { el, radioGroup } from '@/editor/dom';
import type { EdgeSettings } from '@/photo/ops/edges';
import type { EditStep } from '@/photo/types';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type EdgesStep = Extract<EditStep, { tool: 'edges' }>;

const DEFAULTS: EdgeSettings = { shrink: 1, fringe: true };

function openEdges(ctx: ToolContext): ToolPanel {
  const editing = ctx.editing?.tool === 'edges' ? ctx.editing : null;
  let shrink = editing?.shrink ?? DEFAULTS.shrink;
  const choices: Array<[EdgeSettings['shrink'], string]> = [
    [0, 'None'],
    [1, '1 px'],
    [2, '2 px'],
  ];
  const shrinkGroup = radioGroup('pe-edges-shrink', 'Shrink', choices, shrink, (v) => {
    shrink = v;
    ctx.requestPreview();
  });
  const fringe = el('input', { type: 'checkbox', checked: editing?.fringe ?? DEFAULTS.fringe });
  fringe.addEventListener('change', () => ctx.requestPreview());
  const step = (): EdgesStep | null =>
    shrink === 0 && !fringe.checked
      ? null
      : { id: editing?.id ?? crypto.randomUUID(), tool: 'edges', shrink, fringe: fringe.checked };
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      el('div', { class: 'pe-field' }, el('span', { class: 'label', text: 'Shrink' }), shrinkGroup),
      el('label', { class: 'checkbox' }, fringe, 'Remove fringe'),
    ),
    preview: step,
    apply: step,
    reset() {
      shrink = DEFAULTS.shrink;
      for (const b of shrinkGroup.querySelectorAll('button'))
        b.setAttribute('aria-checked', String(b.dataset['value'] === String(shrink)));
      fringe.checked = DEFAULTS.fringe;
      ctx.requestPreview();
    },
  };
}

export const edgesTool: Tool = {
  id: 'edges',
  label: 'Edges',
  icon: 'edges',
  key: 'e',
  pans: true,
  open: openEdges,
};
