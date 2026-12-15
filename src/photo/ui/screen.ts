/**
 * The Photo Editor screen: one design's image, full screen, with one tool open at a time. The
 * edit is a recipe of steps on the root original; the editor keeps its own undo of that recipe,
 * and nothing touches the sheet until Done, which is one step of the sheet's undo.
 */
import { byId, confirmDialog, dismissActionToasts, el, toast } from '@/editor/dom';
import { loadPreview } from '@/image/previews';
import { setHalftone } from '@/model/ops';
import type { Design, ImageAsset, Sheet } from '@/model/types';
import { openSession, type EditorWorker } from '@/photo/client';
import { decodeTiled } from '@/photo/decode';
import { finishEdit } from '@/photo/done';
import { clearSession, loadSession, saveSession, type PhotoSession } from '@/photo/session';
import { recipeProblem, type Size } from '@/photo/frame';
import { strokesFit } from '@/photo/ops/brush';
import type { HalftoneSettings } from '@/photo/halftone';
import { MAX_EDIT_STEPS, type EditStep, type StepResult } from '@/photo/types';
import { renderHistory, stepLabel, type HistoryActions } from '@/photo/ui/history';
import { buildLayout, type EditorLayout } from '@/photo/ui/layout';
import { createStage, type StageView } from '@/photo/ui/stage';
import { calibrate, printSizeScale, toggleZoomMenu, zoomLabel } from '@/photo/ui/zoom-menu';
import type { Tool, ToolContext, ToolPanel } from '@/photo/ui/tool';
import { adjustTool } from '@/photo/ui/tools/adjust';
import { filtersTool } from '@/photo/ui/tools/filters';
import { backgroundTool } from '@/photo/ui/tools/background';
import { cropTool } from '@/photo/ui/tools/crop';
import { edgesTool } from '@/photo/ui/tools/edges';
import { halftoneTool } from '@/photo/ui/tools/halftone';
import { knockoutTool } from '@/photo/ui/tools/knockout';
import { outlineTool } from '@/photo/ui/tools/outline';
import { recolourTool } from '@/photo/ui/tools/recolour';
import { transparencyTool } from '@/photo/ui/tools/transparency';
import { upscaleTool } from '@/photo/ui/tools/upscale';
import { eraseTool } from '@/photo/ui/tools/erase';
import { fixTool } from '@/photo/ui/tools/fix-for-print';
import type { Store } from '@/store/store';

export const PHOTO_TOOLS: readonly Tool[] = [
  fixTool,
  cropTool,
  backgroundTool,
  edgesTool,
  knockoutTool,
  transparencyTool,
  eraseTool,
  adjustTool,
  recolourTool,
  filtersTool,
  outlineTool,
  halftoneTool,
  upscaleTool,
];

const ZOOM_STEP = 1.25;
const NOTICE_MS = 2000;

export interface PhotoEditorDeps {
  store: Store;
  designId: string;
  /** A session saved before a reload: its steps, halftone, upscale and the tool that was open. */
  resume?: Pick<PhotoSession, 'steps' | 'halftone' | 'upscale' | 'tool'>;
}

/** Whether a design's image opens in the Photo Editor (vector designs do not, yet). */
export function canEditPhoto(asset: ImageAsset | undefined): asset is ImageAsset {
  return asset !== undefined && asset.vector === undefined;
}

/** A slider or a button keeps the editor's keys; a text or number field takes them. */
function typing(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  if (active instanceof HTMLInputElement)
    return !['range', 'checkbox', 'radio'].includes(active.type);
  return active.isContentEditable || ['SELECT', 'TEXTAREA'].includes(active.tagName);
}

/** Commits a number being typed (its change event) before the editor acts on the controls. */
function commitTyping(within: HTMLElement): void {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && within.contains(active)) active.blur();
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const sameSteps = (a: readonly EditStep[], b: readonly EditStep[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** Same settings, whatever order their keys were written in. */
function sameHalftone(a: HalftoneSettings | null, b: HalftoneSettings | null): boolean {
  if (!a || !b) return a === b;
  const keys = Object.keys(a) as Array<keyof HalftoneSettings>;
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

/** "This image is on the sheet 4 times": change all of them, only this one, or go back. */
function chooseCopies(total: number): Promise<'all' | 'one' | null> {
  const dialog = byId<HTMLDialogElement>('confirm-dialog');
  dialog.replaceChildren(
    el(
      'div',
      { class: 'dialog-body' },
      el('h2', { text: `This image is on the sheet ${total} times` }),
    ),
    el(
      'form',
      { method: 'dialog', class: 'dialog-actions' },
      el('button', {
        class: 'btn btn-outline',
        value: 'one',
        type: 'submit',
        text: 'Only this one',
      }),
      el('button', {
        class: 'btn btn-primary',
        value: 'all',
        type: 'submit',
        text: `Change all ${total}`,
      }),
    ),
  );
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () =>
        resolve(
          dialog.returnValue === 'all' || dialog.returnValue === 'one' ? dialog.returnValue : null,
        ),
      { once: true },
    );
    dialog.returnValue = '';
    dialog.showModal();
  });
}

/** The upscale beside the recipe: 1 for none, 2 for Upscale 2x. */
type Upscale = 1 | 2;

interface Entry {
  steps: EditStep[];
  halftone: HalftoneSettings | null;
  upscale: Upscale;
  label: string;
}

interface OpenTool {
  tool: Tool;
  panel: ToolPanel;
  /** The History step being edited, or null for a new step at the end. */
  index: number | null;
}

/** A panel's step or steps, as a list. */
const listOf = (steps: EditStep | EditStep[] | null): EditStep[] =>
  steps === null ? [] : Array.isArray(steps) ? steps : [steps];

/** The undo name for what an open tool applies; `setting` names a setting it changed, if any. */
function appliedLabel(open: OpenTool, added: EditStep[], setting: string | null): string {
  if (open.index !== null) return `Edit ${open.tool.label}`;
  const [first] = added;
  if (first && added.length === 1 && setting === null) return stepLabel(first);
  if (added.length > 0) return open.tool.label;
  return setting ?? open.tool.label;
}

/** The undo name of a changed setting, or null when neither changed. */
function settingLabel(
  halftone: { changed: boolean; on: boolean },
  upscale: { changed: boolean; on: boolean },
): string | null {
  if (halftone.changed) return halftone.on ? 'Halftone' : 'Remove halftone';
  if (upscale.changed) return upscale.on ? 'Upscale 2x' : 'Remove upscale';
  return null;
}

let current: PhotoEditor | null = null;

class PhotoEditor {
  private readonly stage: StageView = createStage();
  private readonly ui: EditorLayout;
  private readonly rootSize: Size;
  private readonly startSteps: EditStep[];
  private steps: EditStep[];
  /** The design's halftone: settings beside the recipe, never part of it. */
  private readonly startHalftone: HalftoneSettings | null;
  private halftone: HalftoneSettings | null;
  /** Upscale 2x, like the halftone a setting beside the recipe. */
  private readonly startUpscale: Upscale;
  private upscale: Upscale;
  /** Printed millimetres per root-original pixel, so preview dots have the printed pitch. */
  private readonly mmPerRootPx: number;
  /** The stage scale of Print size once it was shown, so the label can say so. */
  private printScale: number | null = null;
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private open: OpenTool | null = null;
  private shown: number | null = null;
  private base: StepResult | null = null;
  private session: EditorWorker | null = null;
  private busy = false;
  private closed = false;
  private readonly returnFocus = document.activeElement;
  private readonly app = byId('app');

  constructor(
    private readonly store: Store,
    private readonly design: Design,
    private readonly asset: ImageAsset,
    private readonly root: ImageAsset,
    private readonly resume: PhotoEditorDeps['resume'],
  ) {
    this.rootSize = { w: root.widthPx, h: root.heightPx };
    this.startSteps = asset.edit ? [...asset.edit.steps] : [];
    this.steps = this.startSteps;
    this.startHalftone = design.halftone ?? null;
    this.halftone = this.startHalftone;
    this.startUpscale = asset.edit?.upscale ?? 1;
    this.upscale = this.startUpscale;
    // No step scales the image; only the upscale does, so it is divided out.
    this.mmPerRootPx = design.widthMm / (asset.widthPx / this.startUpscale);
    if (resume && !this.isStart(resume.steps, resume.halftone, resume.upscale)) {
      this.undoStack.push({
        steps: this.startSteps,
        halftone: this.startHalftone,
        upscale: this.startUpscale,
        label: 'Restored edit',
      });
      this.steps = resume.steps;
      this.halftone = resume.halftone;
      this.upscale = resume.upscale;
    }
    this.ui = buildLayout(design.name, this.stage, PHOTO_TOOLS);
  }

  async start(): Promise<void> {
    document.body.append(this.ui.root);
    this.app.inert = true;
    this.wire();
    this.render();
    this.ui.tools.values().next().value?.focus();
    this.stage.setBusy('Opening the photo…');
    const pixels = await decodeTiled(this.root.blob, this.root.widthPx, this.root.heightPx);
    if (this.closed) return;
    const session = await openSession(pixels);
    // Closed while the photo was opening: let the engine and its copy of the image go.
    if (this.closed) return session.close();
    this.session = session;
    this.ui.root.dataset['engine'] = session.onMainThread ? 'main' : 'worker';
    const first = await session.preview(this.startSteps);
    if (this.closed || !first) return;
    this.stage.setBefore(first);
    this.stage.setBusy(null);
    const tool = PHOTO_TOOLS.find((t) => t.id === this.resume?.tool);
    if (tool) this.openTool(tool, null);
    else if (this.steps === this.startSteps && !this.halftone) this.stage.show(first);
    else this.refresh();
  }

  /** Whether `steps`, `halftone` and `upscale` are what the editor opened with. */
  private isStart(
    steps: readonly EditStep[],
    halftone: HalftoneSettings | null,
    upscale: Upscale,
  ): boolean {
    return (
      sameSteps(steps, this.startSteps) &&
      sameHalftone(halftone, this.startHalftone) &&
      upscale === this.startUpscale
    );
  }

  private wire(): void {
    const { ui } = this;
    ui.close.addEventListener('click', () => void this.close());
    ui.undo.addEventListener('click', () => this.undo());
    ui.redo.addEventListener('click', () => this.redo());
    ui.done.addEventListener('click', () => void this.done());
    ui.compare.addEventListener('click', () => this.stage.holdBefore(!this.stage.isBeforeShown()));
    ui.history.addEventListener('click', () => {
      const on = ui.root.classList.toggle('show-history');
      ui.history.setAttribute('aria-pressed', String(on));
    });
    for (const tool of PHOTO_TOOLS) {
      ui.tools.get(tool.id)?.addEventListener('click', () => this.openTool(tool, null));
    }
    ui.toolCancel.addEventListener('click', () => this.cancelTool());
    ui.toolReset.addEventListener('click', () => this.open?.panel.reset());
    ui.toolApply.addEventListener('click', () => this.applyTool());
    ui.zoomOut.addEventListener('click', () => this.zoomBy(1 / ZOOM_STEP));
    ui.zoomIn.addEventListener('click', () => this.zoomBy(ZOOM_STEP));
    ui.zoomValue.addEventListener('click', (event) =>
      toggleZoomMenu(ui.zoomValue, event.detail === 0, {
        fit: () => this.stage.fit(),
        actual: () => this.stage.setZoom(100),
        printSize: () => void this.showPrintSize(),
        calibrate: () =>
          void calibrate().then(async (saved) => {
            if (saved !== null) await this.showPrintSize();
          }),
      }),
    );
    for (const [bg, button] of ui.backgrounds) {
      button.addEventListener('click', () => {
        this.stage.setBackground(bg);
        for (const [other, b] of ui.backgrounds)
          b.setAttribute('aria-pressed', String(other === bg));
      });
    }
    this.stage.onView(() => this.syncView());
    window.addEventListener('keydown', this.onKey, true);
    // Keys inside the editor never reach the sheet's own shortcuts.
    ui.root.addEventListener('keydown', (event) => event.stopPropagation());
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    // A dialog or a menu (the zoom menu) handles its own keys, Escape included.
    if (document.querySelector('dialog[open], #popup-menu')) return;
    if (this.busy) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const inside = event.target instanceof Node && this.ui.root.contains(event.target);
    if (this.handleKey(event)) {
      event.preventDefault();
      event.stopPropagation();
    } else if (!inside) {
      event.stopPropagation();
    }
  };

  /** Ctrl (or Cmd) shortcuts, by key. */
  private readonly modifiedKeys: Record<string, (shift: boolean) => void> = {
    z: (shift) => (shift ? this.redo() : this.undo()),
    y: () => this.redo(),
    enter: () => void this.done(),
    '0': () => this.stage.fit(),
    '1': () => this.stage.setZoom(100),
    '2': () => void this.showPrintSize(),
    '=': () => this.zoomBy(ZOOM_STEP),
    '+': () => this.zoomBy(ZOOM_STEP),
    '-': () => this.zoomBy(1 / ZOOM_STEP),
  };

  private handleModifiedKey(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();
    if ((key === 'z' || key === 'y') && typing()) return false;
    const run = this.modifiedKeys[key];
    run?.(event.shiftKey);
    return run !== undefined;
  }

  private escape(): void {
    if (this.open) this.cancelTool();
    else if (this.shown !== null) this.showStep(null);
    else void this.close();
  }

  private handleKey(event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey) return this.handleModifiedKey(event);
    if (event.altKey) return false;
    if (event.key === 'Escape') {
      this.escape();
      return true;
    }
    if (typing()) return false;
    if (event.key === 'Enter' && this.open && !(event.target instanceof HTMLButtonElement)) {
      this.applyTool();
      return true;
    }
    if (event.key === '\\') {
      this.stage.holdBefore(!this.stage.isBeforeShown());
      return true;
    }
    const tool = PHOTO_TOOLS.find((t) => t.key === event.key.toLowerCase());
    if (!tool) return false;
    this.openTool(tool, null);
    return true;
  }

  /** Shows the design at its printed size, asking for the calibration the first time. */
  private async showPrintSize(): Promise<void> {
    const scale = await printSizeScale(this.mmPerRootPx);
    if (scale === null || this.closed) return;
    this.printScale = scale;
    this.stage.setScale(scale);
  }

  private zoomBy(factor: number): void {
    this.stage.setZoom(this.stage.zoomPercent() * factor);
  }

  private syncView(): void {
    const { ui, stage } = this;
    ui.zoomValue.textContent = zoomLabel(stage.isFit(), stage.scale(), this.printScale);
    ui.compare.setAttribute('aria-pressed', String(stage.isBeforeShown()));
  }

  // The recipe

  /** The steps a tool works on: those before the step it edits, or all of them. */
  private before(): EditStep[] {
    const index = this.open?.index;
    return index === null || index === undefined ? this.steps : this.steps.slice(0, index);
  }

  private valid(next: readonly EditStep[], upscale = this.upscale): boolean {
    if (next.length > MAX_EDIT_STEPS) {
      toast(`An edit holds at most ${MAX_EDIT_STEPS} steps. Remove some in History.`, 'error');
      return false;
    }
    if (!strokesFit(next, this.rootSize.w, this.rootSize.h)) {
      toast('This edit has as many brush strokes as it can hold. Remove some in History.', 'error');
      return false;
    }
    try {
      const problem = recipeProblem(next, this.rootSize, upscale);
      if (problem) toast(problem, 'error');
      return problem === null;
    } catch (error) {
      toast(messageOf(error), 'error');
      return false;
    }
  }

  /** Replaces the recipe (and the settings) as one undoable change named `label`. */
  private change(
    next: EditStep[],
    label: string,
    halftone = this.halftone,
    upscale = this.upscale,
  ): boolean {
    if (!this.valid(next, upscale)) return false;
    this.undoStack.push({
      steps: this.steps,
      halftone: this.halftone,
      upscale: this.upscale,
      label,
    });
    this.redoStack = [];
    this.steps = next;
    this.halftone = halftone;
    this.upscale = upscale;
    this.shown = null;
    this.render();
    this.refresh();
    return true;
  }

  /** Whether the open tool holds a change not applied yet. */
  private pending(): boolean {
    const panel = this.open?.panel;
    if (!panel) return false;
    if (listOf(panel.apply()).length > 0) return true;
    if (panel.upscale && panel.upscale() !== this.upscale) return true;
    return panel.halftone ? !sameHalftone(panel.halftone(), this.halftone) : false;
  }

  private undo(): void {
    // Inside a tool, undo first drops what the tool has not applied yet.
    if (this.open && this.pending()) {
      const label = this.open.tool.label;
      this.cancelTool();
      toast(`Undid: ${label}`, 'info', NOTICE_MS);
      return;
    }
    this.travel(this.undoStack, this.redoStack, 'Undid');
  }

  private redo(): void {
    this.travel(this.redoStack, this.undoStack, 'Redid');
  }

  private travel(from: Entry[], to: Entry[], verb: string): void {
    const entry = from.pop();
    if (!entry) return;
    if (this.open) this.closeTool();
    to.push({
      steps: this.steps,
      halftone: this.halftone,
      upscale: this.upscale,
      label: entry.label,
    });
    this.steps = entry.steps;
    this.halftone = entry.halftone;
    this.upscale = entry.upscale;
    this.shown = null;
    this.render();
    this.refresh();
    toast(`${verb}: ${entry.label}`, 'info', NOTICE_MS);
  }

  /** Shows the steps on screen: a History step, the open tool's pending step, or the recipe. */
  private refresh(draft = false): void {
    const session = this.session;
    if (!session) return;
    let list = this.steps;
    let isBase = false;
    if (this.shown !== null) {
      list = this.steps.slice(0, this.shown);
    } else if (this.open) {
      const pending = listOf(this.open.panel.preview());
      list = [...this.before(), ...pending];
      isBase = pending.length === 0;
    }
    // Dots show with the finished recipe and in Halftone; a pixel tool works on the plain photo.
    const settings = this.shown === null ? this.shownHalftone() : null;
    const dots = settings ? { settings, mmPerRootPx: this.mmPerRootPx } : undefined;
    session.preview(list, draft ? 'draft' : 'rest', dots).then(
      (result) => {
        if (!result || this.closed) return;
        this.stage.show(result);
        if (isBase) this.base = result;
      },
      (error: unknown) => toast(messageOf(error), 'error'),
    );
  }

  /** The halftone the photo shows: the Halftone tool's while it is open, none in other tools. */
  private shownHalftone(): HalftoneSettings | null {
    const panel = this.open?.panel;
    if (!panel) return this.halftone;
    return panel.halftone ? panel.halftone() : null;
  }

  private render(): void {
    const { ui } = this;
    renderHistory(ui.historyList, this.steps, this.shown, this.historyActions, {
      halftone: this.halftone,
      upscale: this.upscale,
    });
    ui.undo.disabled = this.undoStack.length === 0;
    ui.redo.disabled = this.redoStack.length === 0;
    for (const [id, button] of ui.tools) {
      button.setAttribute('aria-pressed', String(this.open?.tool.id === id));
    }
    if (this.closed) return;
    if (this.isStart(this.steps, this.halftone, this.upscale)) {
      void clearSession();
    } else {
      saveSession({
        designId: this.design.id,
        assetId: this.asset.id,
        steps: this.steps,
        halftone: this.halftone,
        upscale: this.upscale,
        tool: this.open?.tool.id ?? null,
      });
    }
  }

  private showStep(count: number | null): void {
    this.shown = count;
    this.render();
    this.refresh();
  }

  private readonly historyActions: HistoryActions = {
    preview: (count) => {
      if (this.open && !this.applyTool()) return;
      this.showStep(count);
    },
    edit: (index) =>
      this.withStep(index, (at, step) => {
        const tool = PHOTO_TOOLS.find((t) => t.id === step.tool || t.edits?.includes(step.tool));
        if (tool) this.openTool(tool, at);
      }),
    remove: (index) =>
      this.withStep(index, (at, step) => {
        this.change(this.steps.toSpliced(at, 1), `Remove ${stepLabel(step)}`);
      }),
    backToOriginal: () => {
      if (this.open) this.closeTool();
      this.change([], 'Back to original');
    },
    editHalftone: () => {
      if (this.open && !this.applyTool()) return;
      this.openTool(halftoneTool, null);
    },
    removeHalftone: () => {
      if (this.open && !this.applyTool()) return;
      this.change(this.steps, 'Remove halftone', null);
    },
    editUpscale: () => {
      if (this.open && !this.applyTool()) return;
      this.openTool(upscaleTool, null);
    },
    removeUpscale: () => {
      if (this.open && !this.applyTool()) return;
      this.change(this.steps, 'Remove upscale', this.halftone, 1);
    },
  };

  /** Runs `then` on History step `index` after the open tool is applied (which may move it). */
  private withStep(index: number, then: (at: number, step: EditStep) => void): void {
    const id = this.steps[index]?.id;
    if (this.open && !this.applyTool()) return;
    const at = this.steps.findIndex((s) => s.id === id);
    const step = this.steps[at];
    if (step) then(at, step);
  }

  // Tools

  private openTool(tool: Tool, index: number | null): void {
    if (this.open?.tool === tool && this.open.index === index) return;
    if (this.open && !this.applyTool()) return;
    this.shown = null;
    this.base = null;
    const before = index === null ? this.steps : this.steps.slice(0, index);
    // Null while the tool opens: a late answer from a closed tool must not touch the next one.
    let opened: ToolPanel | null = null;
    const ctx: ToolContext = {
      before,
      editing: index === null ? null : (this.steps[index] ?? null),
      rootSize: this.rootSize,
      mmPerRootPx: this.mmPerRootPx,
      stage: this.stage,
      requestPreview: (draft) => this.refresh(draft),
      current: () => this.base,
      commit: (added, label, reopen = true) => this.commitFromTool(added, label, reopen),
      halftone: this.halftone,
      upscale: this.upscale,
      plain: () =>
        this.session
          ? this.session.still(before)
          : Promise.reject(new Error('The photo is still opening.')),
      softCount: () =>
        this.session
          ? this.session.softCount(before)
          : Promise.reject(new Error('The photo is still opening.')),
      fixes: () =>
        this.session
          ? this.session.fixes(before, {
              pxPerMm: 1 / this.mmPerRootPx,
              halftone: this.halftone !== null,
            })
          : Promise.reject(new Error('The photo is still opening.')),
      showShirt: (hex) => this.showShirt(hex),
      setApplyReady: (ready) => {
        if (opened === null || this.open?.panel === opened) this.ui.toolApply.disabled = !ready;
      },
      openTool: (id) => this.switchTool(id),
    };
    opened = tool.open(ctx);
    this.open = { tool, panel: opened, index };
    const { ui } = this;
    ui.toolTitle.textContent = index === null ? tool.label : `Edit ${tool.label}`;
    ui.toolBody.replaceChildren(this.open.panel.controls);
    ui.toolPanel.hidden = false;
    ui.root.classList.add('has-tool');
    this.stage.setGestures({
      pans: tool.pans,
      holdCompares: tool.pans,
      doubleTap: tool.doubleTap !== false,
    });
    this.render();
    this.refresh();
  }

  /** Closes the open tool without applying it and opens tool `id`. */
  private switchTool(id: string): void {
    const tool = PHOTO_TOOLS.find((t) => t.id === id);
    if (!tool) return;
    this.closeTool();
    this.openTool(tool, null);
  }

  /** The photo on a shirt of this colour; no background swatch is pressed then. */
  private showShirt(hex: string): void {
    this.stage.setBackground('shirt', hex);
    for (const button of this.ui.backgrounds.values()) button.setAttribute('aria-pressed', 'false');
  }

  private closeTool(): void {
    this.open?.panel.dispose?.();
    this.open = null;
    this.base = null;
    this.ui.toolApply.disabled = false;
    this.ui.toolPanel.hidden = true;
    this.ui.toolBody.replaceChildren();
    this.ui.root.classList.remove('has-tool');
    this.stage.setGestures({ pans: true, holdCompares: true });
    this.render();
  }

  private cancelTool(): void {
    this.closeTool();
    this.refresh();
  }

  /**
   * Adds (or puts back) the open tool's steps, with its halftone if it has one, as one undoable
   * change; false when the result would be refused.
   */
  private applyTool(): boolean {
    const open = this.open;
    if (!open) return true;
    commitTyping(this.ui.toolBody);
    const added = listOf(open.panel.apply());
    const { halftone, upscale, setting } = this.panelSettings(open.panel);
    const next = this.withApplied(open.index, added);
    if (!this.valid(next, upscale)) return false;
    this.closeTool();
    if (next === this.steps && setting === null) this.refresh();
    else this.change(next, appliedLabel(open, added, setting), halftone, upscale);
    return true;
  }

  /** The settings an open tool shows (its own, or the edit's), and the name of one it changed. */
  private panelSettings(panel: ToolPanel) {
    const halftone = panel.halftone ? panel.halftone() : this.halftone;
    const upscale = panel.upscale ? panel.upscale() : this.upscale;
    const setting = settingLabel(
      { changed: !sameHalftone(halftone, this.halftone), on: halftone !== null },
      { changed: upscale !== this.upscale, on: upscale === 2 },
    );
    return { halftone, upscale, setting };
  }

  /** The recipe with `added` at the end, or for a History edit its first step in place. */
  private withApplied(index: number | null, added: EditStep[]): EditStep[] {
    if (index === null) return added.length > 0 ? [...this.steps, ...added] : this.steps;
    const [step] = added;
    return step ? this.steps.with(index, step) : this.steps.toSpliced(index, 1);
  }

  /** A tool's own button (Rotate, Flip): its pending step first, then the new steps. */
  private commitFromTool(added: EditStep[], label: string, reopen: boolean): void {
    const open = this.open;
    if (!open) return;
    const pending = open.index === null ? listOf(open.panel.apply()) : [];
    const next = [...this.steps, ...pending, ...added];
    if (!this.valid(next)) return;
    this.closeTool();
    this.change(next, label);
    if (reopen) this.openTool(open.tool, null);
  }

  // Leaving

  private changeCount(): number {
    const pending = this.pending() ? 1 : 0;
    if (this.isStart(this.steps, this.halftone, this.upscale)) return pending;
    return Math.max(1, this.undoStack.length + pending);
  }

  private async close(): Promise<void> {
    if (this.busy) return;
    const count = this.changeCount();
    if (count > 0) {
      const title = `Discard ${count} change${count === 1 ? '' : 's'}?`;
      if (!(await confirmDialog(title, '', 'Discard', true, 'Keep editing'))) return;
    }
    this.destroy();
  }

  /** The designs Done changes: this one, or every copy of its image if the user says so. */
  private async chosenDesigns(): Promise<string[] | null> {
    // Locked copies keep their size and place, so they stay on the old image.
    const copies = this.store
      .get()
      .sheet.designs.filter(
        (d) => d.assetId === this.asset.id && (d.id === this.design.id || !d.locked),
      )
      .map((d) => d.id);
    if (copies.length < 2) return [this.design.id];
    const choice = await chooseCopies(copies.length);
    if (choice === null) return null;
    return choice === 'all' ? copies : [this.design.id];
  }

  private async done(): Promise<void> {
    if (this.busy || !this.session) return;
    commitTyping(this.ui.root);
    if (this.open && !this.applyTool()) return;
    if (this.isStart(this.steps, this.halftone, this.upscale)) return this.destroy();
    const ids = await this.chosenDesigns();
    if (!ids) return;
    this.setBusy('Saving the edit…');
    try {
      this.store.commit(await this.editedSheet(ids), { selection: [this.design.id] });
      this.destroy();
    } catch (error) {
      toast(messageOf(error), 'error');
      this.setBusy(null);
    }
  }

  /** The sheet with the edit on `ids`: a new image when the pixels changed, then the halftone. */
  private async editedSheet(ids: string[]): Promise<Sheet> {
    // The edit as it is now: nothing can change it while it is saved (the editor is inert).
    const { steps, halftone, upscale } = this;
    let { sheet } = this.store.get();
    // A change of upscale is a pixel change: it makes a new image like a step does.
    const pixels = !sameSteps(steps, this.startSteps) || upscale !== this.startUpscale;
    if (pixels) sheet = await this.finishPixels(sheet, ids, steps, upscale);
    // A halftone-only change keeps the image: Done is then a settings change, no new image.
    if (!sameHalftone(halftone, this.startHalftone)) sheet = setHalftone(sheet, ids, halftone);
    return sheet;
  }

  /** The recipe at full size as a new image, and the sheet with `ids` moved onto it. */
  private async finishPixels(
    sheet: Sheet,
    ids: string[],
    steps: EditStep[],
    upscale: Upscale,
  ): Promise<Sheet> {
    if (!this.session) throw new Error('The photo is still opening.');
    // Only an empty recipe with no upscale goes back to the original.
    const made = steps.length > 0 || upscale === 2;
    const finished = made ? await this.session.finish(steps, upscale) : null;
    const out = await finishEdit({
      sheet,
      assets: this.store.get().assets,
      designIds: ids,
      root: this.root,
      steps,
      finished,
      ...(upscale === 2 ? { upscale: 2 as const } : {}),
    });
    // As for added images, the preview is ready before the commit, or the old picture stays.
    await previewFirst(out.asset, this.root);
    if (out.asset) this.store.addAssets([out.asset]);
    if (out.asset && out.mask) this.store.addMasks(new Map([[out.asset.id, out.mask]]));
    return out.sheet;
  }

  private setBusy(text: string | null): void {
    this.busy = text !== null;
    this.ui.done.disabled = this.busy;
    // While Done saves, no control and no key may change the recipe.
    this.ui.root.inert = this.busy;
    this.stage.setBusy(text);
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.open?.panel.dispose?.();
    window.removeEventListener('keydown', this.onKey, true);
    this.session?.close();
    this.stage.destroy();
    this.ui.root.remove();
    this.app.inert = false;
    void clearSession();
    current = null;
    const back = this.returnFocus instanceof HTMLElement && this.returnFocus.isConnected;
    (back ? (this.returnFocus as HTMLElement) : byId('scroller')).focus();
  }
}

/** Opens the Photo Editor on a design's image. Does nothing while one is already open. */
export async function openPhotoEditor(deps: PhotoEditorDeps): Promise<void> {
  if (current) return;
  const { sheet, assets } = deps.store.get();
  const design = sheet.designs.find((d) => d.id === deps.designId);
  const asset = design ? assets.get(design.assetId) : undefined;
  if (!design || !canEditPhoto(asset)) return;
  const root = asset.edit ? assets.get(asset.edit.originalId) : asset;
  if (!root) {
    toast('The original of this image is missing, so it cannot be edited.', 'error');
    return;
  }
  dismissActionToasts();
  const editor = new PhotoEditor(deps.store, design, asset, root, deps.resume);
  current = editor;
  try {
    await editor.start();
  } catch (error) {
    editor.destroy();
    toast(messageOf(error), 'error');
  }
}

/**
 * Loads the preview of the image designs move onto (the edited one, or the root original for an
 * emptied recipe) before the commit: the sheet and the design
 * list only draw previews that are ready. One that fails never blocks the edit: the sheet then
 * shows its placeholder and says so.
 */
async function previewFirst(edited: ImageAsset | null, root: ImageAsset): Promise<void> {
  const asset = edited ?? root;
  await loadPreview(asset).catch((error: unknown) => {
    console.warn(`The preview of "${asset.name}" could not be made.`, error);
  });
}

/**
 * After a reload: if an edit was open, offer to go on with it. The saved session is cleared
 * at once; going on saves it again.
 */
export async function offerPhotoSession(store: Store): Promise<void> {
  const designOf = (id: string): Design | undefined =>
    store.get().sheet.designs.find((d) => d.id === id);
  const session = await loadSession(
    (id) => {
      const d = designOf(id);
      const asset = d ? store.get().assets.get(d.assetId) : undefined;
      return canEditPhoto(asset) ? asset : undefined;
    },
    (asset) => (asset.edit ? store.get().assets.get(asset.edit.originalId) : asset),
  );
  await clearSession();
  const design = session && designOf(session.designId);
  if (!session || !design || design.locked) return;
  toast(`Continue editing "${design.name}"?`, 'info', 20_000, {
    label: 'Continue',
    run: () => void openPhotoEditor({ store, designId: design.id, resume: session }),
  });
}
