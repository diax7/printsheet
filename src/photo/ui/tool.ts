/**
 * What every Photo Editor tool provides, so all of them open, preview, apply and reset the same
 * way (principle 1: one tool at a time, same frame every time).
 */
import type { Size } from '@/photo/frame';
import type { StageView } from '@/photo/ui/stage';
import type { EditStep, StepResult } from '@/photo/types';

export interface ToolContext {
  /** The steps the tool works on top of: those before its own place in the recipe. */
  readonly before: readonly EditStep[];
  /** The step being edited from History, if any (its settings fill the controls). */
  readonly editing: EditStep | null;
  readonly rootSize: Size;
  readonly stage: StageView;
  /** The controls changed: show the pending step live. `draft` while a control moves. */
  requestPreview(draft?: boolean): void;
  /** The newest preview of `before` (with no pending step), once one has been made. */
  current(): StepResult | null;
  /** Adds steps to the recipe at once (each undoable), then reopens the tool on top of them. */
  commit(steps: EditStep[], label: string): void;
}

export interface ToolPanel {
  /** The tool's options, shown in the options panel under its title. */
  controls: HTMLElement;
  /** The pending step to show live, or null to show `before` as it is. */
  preview(): EditStep | null;
  /** The step to add (or to put in place of the edited one); null adds nothing. */
  apply(): EditStep | null;
  reset(): void;
  /** Called when the tool closes, applied or not. */
  dispose?(): void;
}

export interface Tool {
  id: EditStep['tool'];
  label: string;
  icon: string;
  /** Single-letter key that opens it on a computer. */
  key: string;
  /** False when one finger must not pan the photo while it is open (it drags on the photo). */
  pans: boolean;
  open(ctx: ToolContext): ToolPanel;
}
