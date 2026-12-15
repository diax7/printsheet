/**
 * Edges: shrink the outline by 0, 1 or 2 pixels, remove the fringe, and round the corners from
 * hard to a pill (a circle on a square). Circle crops the middle square and rounds it fully.
 */
import { el, radioGroup } from '@/editor/dom';
import { frameAt, type Frame } from '@/photo/frame';
import type { EdgeSettings } from '@/photo/ops/edges';
import type { EditStep, PixelRect } from '@/photo/types';
import { slider } from '@/photo/ui/controls';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type EdgesStep = Extract<EditStep, { tool: 'edges' }>;

const DEFAULTS: Required<EdgeSettings> = { shrink: 1, fringe: true, round: 0 };

/**
 * The biggest whole-pixel square in the middle of `frame`, in root-original pixels (the half
 * pixel left over goes to the left or top), or null when the frame is that square already.
 */
export function middleSquare(frame: Frame): PixelRect | null {
  const { region } = frame;
  const x0 = Math.ceil(region.x);
  const y0 = Math.ceil(region.y);
  const w = Math.floor(region.x + region.w) - x0;
  const h = Math.floor(region.y + region.h) - y0;
  const side = Math.max(1, Math.min(w, h));
  const square = { x: x0 + Math.floor((w - side) / 2), y: y0 + Math.floor((h - side) / 2) };
  const whole = x0 === region.x && y0 === region.y && w === region.w && h === region.h;
  return whole && w === h ? null : { ...square, w: side, h: side };
}

/** Edges settings, with no `round` key for hard corners (as files before it had). */
function edgeSettings(
  shrink: EdgeSettings['shrink'],
  fringe: boolean,
  round: number,
): EdgeSettings {
  return round > 0 ? { shrink, fringe, round } : { shrink, fringe };
}

/** Settings that change nothing: no step. */
const isNone = (s: EdgeSettings): boolean => s.shrink === 0 && !s.fringe && !s.round;

/** The radius that rounds a side fully: at least half of it (the op stops at half). */
const fullRound = (side: number): number => Math.max(1, Math.ceil(side / 2));

/**
 * Circle's steps: the middle square cropped (none when the image is square already), then an
 * Edges step with the panel's shrink and fringe that rounds it fully.
 */
function circleSteps(frame: Frame, settings: (radius: number) => EdgeSettings): EditStep[] {
  const crop = middleSquare(frame);
  const side = crop ? crop.w : Math.min(frame.region.w, frame.region.h);
  const edges: EditStep = { id: crypto.randomUUID(), tool: 'edges', ...settings(fullRound(side)) };
  return crop ? [{ id: crypto.randomUUID(), tool: 'crop', rect: crop }, edges] : [edges];
}

function openEdges(ctx: ToolContext): ToolPanel {
  const editing = ctx.editing?.tool === 'edges' ? ctx.editing : null;
  const start: Required<EdgeSettings> = { ...DEFAULTS, ...editing };
  const frame = frameAt(ctx.before, ctx.before.length, ctx.rootSize);
  const maxRound = fullRound(Math.min(frame.region.w, frame.region.h));
  let shrink = start.shrink;
  // Set once Circle commits its own steps: the panel's pending step must not go in too.
  let committed = false;
  const choices: Array<[EdgeSettings['shrink'], string]> = [
    [0, 'None'],
    [1, '1 px'],
    [2, '2 px'],
  ];
  const shrinkGroup = radioGroup('pe-edges-shrink', 'Shrink', choices, shrink, (v) => {
    shrink = v;
    ctx.requestPreview();
  });
  const fringe = el('input', { type: 'checkbox', checked: start.fringe });
  fringe.addEventListener('change', () => ctx.requestPreview());
  const round = slider({
    id: 'pe-edges-round',
    label: 'Round corners (px)',
    min: 0,
    max: maxRound,
    value: Math.min(maxRound, start.round),
    reset: DEFAULTS.round,
    onInput: (moving) => ctx.requestPreview(moving),
  });
  const settings = (radius: number): EdgeSettings => edgeSettings(shrink, fringe.checked, radius);
  const id = editing?.id ?? crypto.randomUUID();
  const step = (): EdgesStep | null => {
    const now = settings(round.value());
    return committed || isNone(now) ? null : { id, tool: 'edges', ...now };
  };
  const circle = el('button', { type: 'button', class: 'btn btn-outline', text: 'Circle' });
  circle.addEventListener('click', () => {
    // Committed alone, as one undo, and the tool closes: reopened, its defaults would add a
    // second Edges step at Done. If the recipe refuses the steps, this panel stays and applies.
    committed = true;
    ctx.commit(circleSteps(frame, settings), 'Circle', false);
    committed = false;
  });
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      el('div', { class: 'pe-field' }, el('span', { class: 'label', text: 'Shrink' }), shrinkGroup),
      el('label', { class: 'checkbox' }, fringe, 'Remove fringe'),
      round.element,
      ...(editing ? [] : [circle]),
    ),
    preview: step,
    apply: step,
    reset() {
      shrink = DEFAULTS.shrink;
      for (const b of shrinkGroup.querySelectorAll('button'))
        b.setAttribute('aria-checked', String(b.dataset['value'] === String(shrink)));
      fringe.checked = DEFAULTS.fringe;
      round.set(DEFAULTS.round);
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
