/**
 * Upscale 2x: twice the pixels at the same printed size, so small art prints at twice the DPI.
 * It is a setting of the edit, like the halftone: Done replays the steps at the root's size and
 * upscales the result last, so every step and Restore stay exact. The preview does not show it
 * (it would only show at 100% zoom); the readout shows the size now and after.
 */
import { el, toast } from '@/editor/dom';
import { clearFaintPixels, trimBounds } from '@/image/trim';
import { recipeProblem, sizeProblem } from '@/photo/frame';
import type { StepResult } from '@/photo/types';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';

/** The art's size in root pixels, read from the preview with its haze cleared as Done clears it. */
function artSize(result: StepResult): { w: number; h: number } | null {
  const data = result.image.data.slice();
  clearFaintPixels(data);
  const box = trimBounds(data, result.image.width, result.image.height);
  if (!box) return null;
  return { w: Math.round(box.w / result.scale), h: Math.round(box.h / result.scale) };
}

/** "1200 × 800 px · 10.2 × 6.8 cm · 300 DPI" for `factor` pixels per root pixel. */
function sizeLine(size: { w: number; h: number }, mmPerRootPx: number, factor: number): string {
  const cm = (px: number): string => ((px * mmPerRootPx) / 10).toFixed(1);
  const dpi = Math.round((25.4 / mmPerRootPx) * factor);
  return `${size.w * factor} × ${size.h * factor} px · ${cm(size.w)} × ${cm(size.h)} cm · ${dpi} DPI`;
}

function openUpscale(ctx: ToolContext): ToolPanel {
  const on = el('input', { type: 'checkbox', checked: true });
  const now = el('p', { class: 'pe-readout' });
  const after = el('p', { class: 'pe-readout' });
  const problem = recipeProblem(ctx.before, ctx.rootSize, 2);
  const refusal = el('p', {
    class: 'pe-refusal',
    role: 'alert',
    text: problem ?? '',
    hidden: !problem,
  });
  const ready = (): void => ctx.setApplyReady(!(on.checked && problem));
  on.addEventListener('change', () => {
    after.hidden = !on.checked;
    refusal.hidden = !(on.checked && problem);
    ready();
  });
  ready();
  ctx.plain().then(
    (result) => {
      const size = artSize(result);
      if (!size) return;
      now.textContent = `Now: ${sizeLine(size, ctx.mmPerRootPx, 1)}`;
      after.textContent = `After: ${sizeLine(size, ctx.mmPerRootPx, 2)}`;
      // The check is on the whole image; when only its clear margin is in the way, say so.
      if (problem && !sizeProblem({ w: size.w * 2, h: size.h * 2 })) {
        refusal.textContent = `${problem} Crop the clear margin first.`;
      }
    },
    (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'error'),
  );
  return {
    controls: el(
      'div',
      { class: 'pe-fields' },
      el('label', { class: 'checkbox' }, on, 'Upscale 2x'),
      now,
      after,
      refusal,
    ),
    preview: () => null,
    apply: () => null,
    upscale: () => (on.checked ? 2 : 1),
    reset() {
      on.checked = true;
      on.dispatchEvent(new Event('change'));
    },
  };
}

export const upscaleTool: Tool = {
  id: 'upscale',
  label: 'Upscale',
  icon: 'upscale',
  key: 'u',
  pans: true,
  open: openUpscale,
};
