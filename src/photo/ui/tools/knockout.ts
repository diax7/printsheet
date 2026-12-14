/** Knockout: takes black or white out of the art; the tolerance and fade range under More. */
import { checkRadio, el, radioGroup } from '@/editor/dom';
import type { KnockoutSettings } from '@/photo/ops/knockout';
import type { EditStep } from '@/photo/types';
import { slider } from '@/photo/ui/controls';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type KnockoutStep = Extract<EditStep, { tool: 'knockout' }>;

const DEFAULTS: KnockoutSettings = { colour: 'black', tolerance: 10, fade: 30 };

function openKnockout(ctx: ToolContext): ToolPanel {
  const editing = ctx.editing?.tool === 'knockout' ? ctx.editing : null;
  let colour = editing?.colour ?? DEFAULTS.colour;
  const choices: Array<[KnockoutSettings['colour'], string]> = [
    ['black', 'Black'],
    ['white', 'White'],
  ];
  const colours = radioGroup('pe-knockout-colour', 'Knock out', choices, colour, (v) => {
    colour = v;
    ctx.requestPreview();
  });
  const make = (key: 'tolerance' | 'fade', label: string, max: number) =>
    slider({
      id: `pe-knockout-${key}`,
      label,
      min: 0,
      max,
      value: editing?.[key] ?? DEFAULTS[key],
      reset: DEFAULTS[key],
      onInput: (moving) => ctx.requestPreview(moving),
    });
  const tolerance = make('tolerance', 'Tolerance', 50);
  const fade = make('fade', 'Fade range', 100);
  const step = (): KnockoutStep => ({
    id: editing?.id ?? crypto.randomUUID(),
    tool: 'knockout',
    colour,
    tolerance: tolerance.value(),
    fade: fade.value(),
  });
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      el('div', { class: 'pe-field' }, el('span', { class: 'label', text: 'Knock out' }), colours),
      el(
        'details',
        { class: 'pe-more' },
        el('summary', { text: 'More options' }),
        tolerance.element,
        fade.element,
      ),
    ),
    preview: step,
    apply: step,
    reset() {
      colour = DEFAULTS.colour;
      checkRadio(colours, colour);
      tolerance.set(DEFAULTS.tolerance);
      fade.set(DEFAULTS.fade);
      ctx.requestPreview();
    },
  };
}

export const knockoutTool: Tool = {
  id: 'knockout',
  label: 'Knockout',
  icon: 'knockout',
  key: 'k',
  pans: true,
  open: openKnockout,
};
