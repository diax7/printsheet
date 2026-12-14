/**
 * Fix for print: reads the photo at full size, lists the fixes a DTF print needs, all on, and
 * applies the ones left on as one change. Each fix is ordinary steps afterwards (or halftone).
 */
import { el, toast } from '@/editor/dom';
import type { Fix } from '@/photo/fix-for-print';
import { lookSettings } from '@/photo/halftone';
import { DEFAULT_SHIRT } from '@/photo/shirts';
import type { EditStep } from '@/photo/types';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';
import { loadPrefs } from '@/prefs';

interface Choice {
  fix: Fix;
  input: HTMLInputElement;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function openFix(ctx: ToolContext): ToolPanel {
  let choices: Choice[] = [];
  const status = el('p', { class: 'pe-readout', role: 'status', text: 'Checking…' });
  const list = el('div', { class: 'pe-fields' });
  const dots = lookSettings('clean-fades', DEFAULT_SHIRT, loadPrefs().smallestDotMm);
  const chosen = (): Choice[] => choices.filter((c) => c.input.checked && !c.input.disabled);
  // A fix that follows another (the edge after the background) is off while that one is off.
  const follow = (): void => {
    for (const c of choices) {
      const needed = choices.find((n) => n.fix.id === c.fix.needs);
      c.input.disabled = needed ? !needed.input.checked : false;
    }
  };
  const steps = (): EditStep[] => chosen().flatMap((c) => c.fix.steps);
  ctx.setApplyReady(false);

  // The check can outlast the tool: once it is closed, its answer must not touch the next one.
  let closed = false;

  const show = (fixes: Fix[]): void => {
    if (closed) return;
    choices = fixes.map((fix) => {
      const input = el('input', { type: 'checkbox', checked: true });
      input.addEventListener('change', () => {
        follow();
        ctx.requestPreview();
      });
      return { fix, input };
    });
    status.textContent = 'Nothing to fix';
    status.hidden = fixes.length > 0;
    list.replaceChildren(
      ...choices.map((c) => el('label', { class: 'checkbox' }, c.input, c.fix.label)),
    );
    // Clean fades screens only the soft parts; the shirt shows what the dots will look like.
    if (fixes.some((f) => f.id === 'halftone')) ctx.showShirt(DEFAULT_SHIRT);
    ctx.setApplyReady(true);
    ctx.requestPreview();
  };
  ctx.fixes().then(show, (error: unknown) => {
    if (closed) return;
    status.textContent = 'Could not check the photo.';
    toast(messageOf(error), 'error');
  });

  return {
    controls: el('div', { class: 'pe-fields' }, status, list),
    preview: steps,
    apply: steps,
    halftone: () => (chosen().some((c) => c.fix.id === 'halftone') ? dots : ctx.halftone),
    reset() {
      for (const c of choices) c.input.checked = true;
      follow();
      ctx.requestPreview();
    },
    dispose() {
      closed = true;
    },
  };
}

export const fixTool: Tool = {
  id: 'fix',
  label: 'Fix for print',
  icon: 'fix',
  key: 'f',
  pans: true,
  open: openFix,
};
