/**
 * What every Photo Editor tool provides, so all of them open, preview, apply and reset the same
 * way (principle 1: one tool at a time, same frame every time).
 */
import type { Fix } from '@/photo/fix-for-print';
import type { Size } from '@/photo/frame';
import type { HalftoneSettings } from '@/photo/halftone';
import type { SoftCount } from '@/photo/ops/transparency';
import type { StageView } from '@/photo/ui/stage';
import type { EditStep, StepResult } from '@/photo/types';

export interface ToolContext {
  /** The steps the tool works on top of: those before its own place in the recipe. */
  readonly before: readonly EditStep[];
  /** The step being edited from History, if any (its settings fill the controls). */
  readonly editing: EditStep | null;
  readonly rootSize: Size;
  /** The design's print size of one root-original pixel, in mm. */
  readonly mmPerRootPx: number;
  readonly stage: StageView;
  /** The controls changed: show the pending step live. `draft` while a control moves. */
  requestPreview(draft?: boolean): void;
  /** The newest preview of `before` (with no pending step), once one has been made. */
  current(): StepResult | null;
  /**
   * Adds steps to the recipe at once (one undo), then reopens the tool on top of them, or
   * leaves it closed when `reopen` is false (a one-tap result such as Circle).
   */
  commit(steps: EditStep[], label: string, reopen?: boolean): void;
  /** The design's halftone as the edit stands, or null for none. */
  readonly halftone: HalftoneSettings | null;
  /** The edit's upscale as it stands: 1 for none, 2 for Upscale 2x. */
  readonly upscale: 1 | 2;
  /** `before` on the small copy without dots, for a tool's own thumbnails. */
  plain(): Promise<StepResult>;
  /** Soft and inked pixels of `before` at full size (the small copy would show false ones). */
  softCount(): Promise<SoftCount>;
  /** What Fix for print proposes for `before`, read at full size. */
  fixes(): Promise<Fix[]>;
  /** Shows the photo on a shirt of this colour. */
  showShirt(hex: string): void;
  /** Turns the Apply button off while the tool has nothing ready to apply (back on at close). */
  setApplyReady(ready: boolean): void;
  /** Closes this tool without applying it and opens the tool `id`. */
  openTool(id: string): void;
}

export interface ToolPanel {
  /** The tool's options, shown in the options panel under its title. */
  controls: HTMLElement;
  /**
   * The pending step to show live, or null to show `before` as it is. A list is for new steps
   * only (a tool opened from History edits one step).
   */
  preview(): EditStep | EditStep[] | null;
  /** The step to add (or to put in place of the edited one); null or an empty list adds nothing. */
  apply(): EditStep | EditStep[] | null;
  reset(): void;
  /** Called when the tool closes, applied or not. */
  dispose?(): void;
  /**
   * Only the Halftone and Fix for print tools have this: the halftone they show and apply (null
   * for none), with their steps, as one change. It is the design's, not a step, so it never
   * enters the recipe.
   */
  halftone?(): HalftoneSettings | null;
  /** Only the Upscale tool has this: the upscale it applies, a setting like the halftone. */
  upscale?(): 1 | 2;
}

export interface Tool {
  id: string;
  label: string;
  icon: string;
  /** Other step tools this tool opens from History (Filters edits grunge steps too). */
  edits?: readonly string[];
  /** Single-letter key that opens it on a computer. */
  key: string;
  /** False when one finger must not pan the photo while it is open (it drags on the photo). */
  pans: boolean;
  /** False when a double tap must not zoom while it is open (taps are the tool's own). */
  doubleTap?: boolean;
  open(ctx: ToolContext): ToolPanel;
}
