/**
 * Recolour: the whole design in one colour (a black logo made white for dark shirts), or its
 * colours inverted. Alpha is kept exactly either way, so a soft edge stays as soft as it was.
 */
import { checkRadio, el, radioGroup, toast } from '@/editor/dom';
import type { RecolourSettings } from '@/photo/ops/colour';
import type { EditStep, StepResult } from '@/photo/types';
import { colourPicker } from '@/photo/ui/colour-picker';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type RecolourStep = Extract<EditStep, { tool: 'recolour' }>;
type Mode = RecolourSettings['mode'];

const DEFAULTS: RecolourSettings = { mode: 'colour', colour: '#ffffff' };

function openRecolour(ctx: ToolContext): ToolPanel {
  const editing = ctx.editing?.tool === 'recolour' ? ctx.editing : null;
  const start = editing ?? DEFAULTS;
  let mode: Mode = start.mode;
  let plain: StepResult | null = null;
  const colour = colourPicker({
    label: 'Colour',
    start: start.colour,
    onChange: () => ctx.requestPreview(),
    pickFrom: { stage: ctx.stage, source: () => plain },
  });
  const choices: Array<[Mode, string]> = [
    ['colour', 'One colour'],
    ['invert', 'Invert'],
  ];
  const modes = radioGroup('pe-recolour-mode', 'Recolour', choices, mode, (v) => {
    mode = v;
    colour.element.hidden = mode !== 'colour';
    ctx.requestPreview();
  });
  colour.element.hidden = mode !== 'colour';
  ctx.plain().then(
    (result) => (plain = result),
    (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'error'),
  );
  const id = editing ? editing.id : crypto.randomUUID();
  const step = (): RecolourStep => ({ id, tool: 'recolour', mode, colour: colour.colour() });
  return {
    controls: el('div', { class: 'pe-fields' }, modes, colour.element),
    preview: step,
    apply: step,
    reset() {
      mode = DEFAULTS.mode;
      checkRadio(modes, mode);
      colour.set(DEFAULTS.colour);
      colour.element.hidden = false;
      ctx.requestPreview();
    },
    dispose: () => colour.dispose(),
  };
}

export const recolourTool: Tool = {
  id: 'recolour',
  label: 'Recolour',
  icon: 'recolour',
  key: 'r',
  pans: true,
  open: openRecolour,
};
