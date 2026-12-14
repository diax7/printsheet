/**
 * Outline: a solid border around the art, chosen in mm (Thin, Medium, Thick, or any width), in
 * white by default. The design grows by the width on every side and the art stays where it was.
 */
import { checkRadio, el, radioGroup, toast } from '@/editor/dom';
import { outlineWidth } from '@/photo/ops/outline';
import type { EditStep, StepResult } from '@/photo/types';
import { colourPicker } from '@/photo/ui/colour-picker';
import { slider } from '@/photo/ui/controls';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type OutlineStep = Extract<EditStep, { tool: 'outline' }>;

const PRESETS: Array<[number, string]> = [
  [1, 'Thin'],
  [2, 'Medium'],
  [4, 'Thick'],
];
const DEFAULT_MM = 2;
const DEFAULT_COLOUR = '#ffffff';
/** Islands of the shape smaller than this get no outline: a stray pixel, not a real dot. */
const MIN_ISLAND_MM2 = 0.05;

function openOutline(ctx: ToolContext): ToolPanel {
  const editing = ctx.editing?.tool === 'outline' ? ctx.editing : null;
  const mmPerPx = ctx.mmPerRootPx;
  let plain: StepResult | null = null;
  const width = slider({
    id: 'pe-outline-width',
    label: 'Width (mm)',
    min: 0.5,
    max: 10,
    value: editing ? editing.width * mmPerPx : DEFAULT_MM,
    reset: DEFAULT_MM,
    decimals: 1,
    onInput: (moving) => {
      checkRadio(presets, width.value());
      ctx.requestPreview(moving);
    },
  });
  const presets = radioGroup('pe-outline-preset', 'Width', PRESETS, width.value(), (mm) => {
    width.set(mm);
    ctx.requestPreview();
  });
  const colour = colourPicker({
    label: 'Colour',
    start: editing?.colour ?? DEFAULT_COLOUR,
    onChange: () => ctx.requestPreview(),
    pickFrom: { stage: ctx.stage, source: () => plain },
  });
  ctx.plain().then(
    (result) => (plain = result),
    (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'error'),
  );
  const id = editing ? editing.id : crypto.randomUUID();
  const step = (): OutlineStep => ({
    id,
    tool: 'outline',
    width: outlineWidth(width.value(), mmPerPx),
    colour: colour.colour(),
    minArea: MIN_ISLAND_MM2 / (mmPerPx * mmPerPx),
  });
  return {
    controls: el('div', { class: 'pe-fields' }, presets, width.element, colour.element),
    preview: step,
    apply: step,
    reset() {
      width.set(DEFAULT_MM);
      checkRadio(presets, DEFAULT_MM);
      colour.set(DEFAULT_COLOUR);
      ctx.requestPreview();
    },
    dispose: () => colour.dispose(),
  };
}

export const outlineTool: Tool = {
  id: 'outline',
  label: 'Outline',
  icon: 'outline',
  key: 'o',
  pans: true,
  open: openOutline,
};
