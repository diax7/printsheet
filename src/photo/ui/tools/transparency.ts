/**
 * Transparency: shows the soft pixels in magenta, then makes them solid (from a threshold) or
 * removes them. A large soft area is better printed as dots, so the tool offers Halftone then.
 */
import { checkRadio, el, radioGroup, toast } from '@/editor/dom';
import { HALFTONE_WIDE_SHARE } from '@/photo/halftone';
import { DEFAULT_THRESHOLD, type TransparencySettings } from '@/photo/ops/transparency';
import type { EditStep } from '@/photo/types';
import { slider } from '@/photo/ui/controls';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

type TransparencyStep = Extract<EditStep, { tool: 'transparency' }>;
type Fix = Exclude<TransparencySettings['mode'], 'show'>;

const percent = (share: number): string =>
  share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`;

function openTransparency(ctx: ToolContext): ToolPanel {
  const editing = ctx.editing?.tool === 'transparency' ? ctx.editing : null;
  let fix: Fix = editing && editing.mode !== 'show' ? editing.mode : 'solid';
  let soft: number | null = null;
  const readout = el('p', { class: 'pe-readout', text: 'Counting soft pixels…' });
  const halftone = el('button', {
    type: 'button',
    class: 'btn btn-outline',
    text: 'Use halftone instead',
    hidden: true,
  });
  halftone.addEventListener('click', () => ctx.openTool('halftone'));
  const highlight = el('input', { type: 'checkbox', checked: true });
  highlight.addEventListener('change', () => ctx.requestPreview());
  const threshold = slider({
    id: 'pe-transparency-threshold',
    label: 'Solid from',
    min: 1,
    max: 254,
    value: editing?.threshold ?? DEFAULT_THRESHOLD,
    reset: DEFAULT_THRESHOLD,
    onInput: (moving) => {
      highlight.checked = false;
      ctx.requestPreview(moving);
    },
  });
  const choices: Array<[Fix, string]> = [
    ['solid', 'Make solid'],
    ['remove', 'Remove'],
  ];
  const fixes = radioGroup('pe-transparency-fix', 'Fix', choices, fix, (v) => {
    fix = v;
    threshold.element.hidden = v !== 'solid';
    highlight.checked = false;
    ctx.requestPreview();
  });
  threshold.element.hidden = fix !== 'solid';
  ctx.softCount().then(
    (counted) => {
      soft = counted.soft;
      const share = counted.inked ? counted.soft / counted.inked : 0;
      readout.textContent = soft
        ? `Soft pixels: ${percent(share)} of the design`
        : 'No soft pixels.';
      // Offered for a glow or a shadow, not for the soft edge every removed background leaves.
      halftone.hidden = !counted.inked || counted.wide / counted.inked < HALFTONE_WIDE_SHARE;
      // Nothing soft at full size: the small copy's shrunk edges are not worth showing.
      if (!soft && highlight.checked) {
        highlight.checked = false;
        ctx.requestPreview();
      }
    },
    (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'error'),
  );
  const step = (mode: TransparencySettings['mode']): TransparencyStep => ({
    id: editing?.id ?? crypto.randomUUID(),
    tool: 'transparency',
    mode,
    threshold: threshold.value(),
  });
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      readout,
      halftone,
      el('label', { class: 'checkbox' }, highlight, 'Show soft pixels'),
      el('div', { class: 'pe-field' }, el('span', { class: 'label', text: 'Fix' }), fixes),
      threshold.element,
    ),
    preview: () => step(highlight.checked ? 'show' : fix),
    // Nothing to fix (or not counted yet when it was opened to edit a saved step).
    apply: () => (soft === 0 && !editing ? null : step(fix)),
    reset() {
      fix = 'solid';
      checkRadio(fixes, fix);
      threshold.element.hidden = false;
      threshold.set(DEFAULT_THRESHOLD);
      highlight.checked = true;
      ctx.requestPreview();
    },
  };
}

export const transparencyTool: Tool = {
  id: 'transparency',
  label: 'Transparency',
  icon: 'transparency',
  key: 't',
  pans: true,
  open: openTransparency,
};
