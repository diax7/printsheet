/** Adjust: brightness, contrast and saturation, each from -100 to 100. */
import { el } from '@/editor/dom';
import { slider } from '@/photo/ui/controls';
import type { Tool } from '@/photo/ui/tool';
import type { EditStep } from '@/photo/types';

type AdjustStep = Extract<EditStep, { tool: 'adjust' }>;

const FIELDS = [
  ['brightness', 'Brightness'],
  ['contrast', 'Contrast'],
  ['saturation', 'Saturation'],
] as const;

export const adjustTool: Tool = {
  id: 'adjust',
  label: 'Adjust',
  icon: 'adjust',
  key: 'a',
  pans: true,
  open(ctx) {
    const editing = ctx.editing?.tool === 'adjust' ? ctx.editing : null;
    const sliders = FIELDS.map(([key, label]) =>
      slider({
        id: `pe-${key}`,
        label,
        min: -100,
        max: 100,
        value: editing ? editing[key] : 0,
        reset: 0,
        onInput: (moving) => ctx.requestPreview(moving),
      }),
    );
    const step = (): AdjustStep | null => {
      const [brightness, contrast, saturation] = sliders.map((s) => s.value()) as [
        number,
        number,
        number,
      ];
      if (brightness === 0 && contrast === 0 && saturation === 0) return null;
      return {
        id: editing?.id ?? crypto.randomUUID(),
        tool: 'adjust',
        brightness,
        contrast,
        saturation,
      };
    };
    return {
      controls: el('div', { class: 'pe-fields' }, ...sliders.map((s) => s.element)),
      preview: step,
      apply: step,
      reset() {
        for (const s of sliders) s.set(0);
        ctx.requestPreview();
      },
    };
  },
};
