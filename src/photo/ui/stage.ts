/**
 * The Photo Editor's stage: the photo, big, over a checkerboard or a plain colour, with zoom
 * and pan. One finger (or a mouse drag) pans when the open tool allows it, two fingers pinch,
 * Ctrl+wheel zooms around the pointer, a double tap toggles Fit and 100%, and holding still on
 * the photo shows it as it was when the editor opened. Positions are given in the shown image's
 * full-size pixels, so tools never deal with the preview's smaller copy.
 */
import { el } from '@/editor/dom';
import type { Point, Size } from '@/photo/frame';
import type { StepResult } from '@/photo/types';

/** `shirt` is a colour a tool chose; `ink` shows where white ink prints, on dark gray. */
export type StageBackground = 'checker' | 'white' | 'black' | 'shirt' | 'ink';

export interface StageView {
  readonly element: HTMLElement;
  /** A layer over the photo, the same size as the stage, for a tool's handles. */
  readonly overlay: HTMLElement;
  show(result: StepResult): void;
  setBefore(result: StepResult | null): void;
  holdBefore(on: boolean): void;
  isBeforeShown(): boolean;
  /**
   * Whether one finger or a plain mouse drag pans, whether holding still compares, and whether a
   * double tap zooms (off where taps are a tool's own, as in Tap area).
   */
  setGestures(options: GestureOptions): void;
  fit(): void;
  /** Sets the zoom in percent (100 = one image pixel per screen pixel), around the centre. */
  setZoom(percent: number): void;
  /**
   * Sets exactly `scale` screen px per image px around the centre, past the zoom limits: the
   * Print size view, where a large image printed small is shown smaller than any zoom allows.
   */
  setScale(scale: number): void;
  /** Screen px per image px. */
  scale(): number;
  zoomPercent(): number;
  isFit(): boolean;
  /** The shown image's full size in pixels, once there is one. */
  imageSize(): Size | null;
  toClient(p: Point): Point;
  toImage(x: number, y: number): Point;
  /** Called after every change of the view (zoom, pan, image, resize); returns a stop call. */
  onView(listener: () => void): () => void;
  /** `colour` is the shirt's, for the `shirt` background. */
  setBackground(background: StageBackground, colour?: string): void;
  setBusy(text: string | null): void;
  destroy(): void;
}

export interface GestureOptions {
  pans: boolean;
  holdCompares: boolean;
  doubleTap?: boolean;
}

const PAD = 16;
const MAX_ZOOM = 8;
const HOLD_MS = 450;
const MOVE_SLOP = 6;
const DOUBLE_TAP_MS = 300;
/** The shirt colours the photo can be seen on, and the film the White ink view shows. */
const SHIRT = { white: '#ffffff', black: '#141414' } as const;
const INK_FILM = '#3c3f44';

interface Shown {
  canvas: HTMLCanvasElement;
  full: Size;
  /** Preview pixels per full-size pixel. */
  scale: number;
  /** The same pixels in white at their own alpha, made the first time White ink is shown. */
  ink?: HTMLCanvasElement;
}

/** Where white ink prints: every inked pixel in white, at its own alpha. */
function inkOf(shown: Shown): HTMLCanvasElement {
  if (shown.ink) return shown.ink;
  const ink = document.createElement('canvas');
  ink.width = shown.canvas.width;
  ink.height = shown.canvas.height;
  const ctx = ink.getContext('2d');
  if (ctx) {
    ctx.drawImage(shown.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ink.width, ink.height);
  }
  shown.ink = ink;
  return ink;
}

/** The result's pixels in a canvas, plus its size at full resolution. */
function toShown(result: StepResult): Shown {
  const { width, height, data } = result.image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pixels = new ImageData(width, height);
  pixels.data.set(data);
  canvas.getContext('2d')?.putImageData(pixels, 0, 0);
  return {
    canvas,
    full: { w: width / result.scale, h: height / result.scale },
    scale: result.scale,
  };
}

function checkerPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 16;
  tile.height = 16;
  const t = tile.getContext('2d');
  if (!t) return null;
  t.fillStyle = '#ffffff';
  t.fillRect(0, 0, 16, 16);
  t.fillStyle = '#e4e6e2';
  t.fillRect(0, 0, 8, 8);
  t.fillRect(8, 8, 8, 8);
  return ctx.createPattern(tile, 'repeat');
}

interface View {
  scale: number;
  ox: number;
  oy: number;
  fit: boolean;
}

function fitView(box: Size, full: Size): View {
  const scale = Math.min((box.w - PAD * 2) / full.w, (box.h - PAD * 2) / full.h, MAX_ZOOM);
  return { scale, ox: (box.w - full.w * scale) / 2, oy: (box.h - full.h * scale) / 2, fit: true };
}

/** The lowest and highest offset that keep the image (or the gap around it) in view. */
const lowest = (size: number, image: number): number => Math.min(PAD, size - image - PAD);
const highest = (size: number, image: number): number => Math.max(PAD, size - image - PAD);

function clampView(box: Size, v: View, full: Size): View {
  const iw = full.w * v.scale;
  const ih = full.h * v.scale;
  return {
    ...v,
    ox: Math.min(highest(box.w, iw), Math.max(lowest(box.w, iw), v.ox)),
    oy: Math.min(highest(box.h, ih), Math.max(lowest(box.h, ih), v.oy)),
  };
}

interface Paint {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  pattern: CanvasPattern | null;
  box: Size;
  shown: Shown | null;
  view: View;
  background: StageBackground;
  shirt: string;
}

function fillOf({ background, pattern, shirt }: Paint): string | CanvasPattern | null {
  if (background === 'checker') return pattern;
  if (background === 'ink') return INK_FILM;
  return background === 'shirt' ? shirt : SHIRT[background];
}

/** Draws `shown` at `view` (the canvas matches the stage at the screen's pixel ratio). */
function paint(p: Paint): void {
  const { canvas, ctx, box, shown, view } = p;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(box.w * dpr) || canvas.height !== Math.round(box.h * dpr)) {
    canvas.width = Math.round(box.w * dpr);
    canvas.height = Math.round(box.h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, box.w, box.h);
  if (!shown) return;
  const iw = shown.full.w * view.scale;
  const ih = shown.full.h * view.scale;
  const fill = fillOf(p);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(view.ox, view.oy, iw, ih);
  }
  // Crisp pixels once a preview pixel covers a screen pixel or more.
  ctx.imageSmoothingEnabled = iw / shown.canvas.width < 1;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(p.background === 'ink' ? inkOf(shown) : shown.canvas, view.ox, view.oy, iw, ih);
}

/** The stage: draws the shown result at the current view and keeps the view in bounds. */
class Stage implements StageView {
  readonly element: HTMLElement;
  readonly overlay = el('div', { class: 'pe-overlay' });
  private readonly canvas = el('canvas', { class: 'pe-canvas', 'aria-hidden': 'true' });
  private readonly busy = el('div', { class: 'pe-busy', role: 'status', hidden: true });
  private readonly ctx = this.canvas.getContext('2d');
  private readonly pattern = this.ctx ? checkerPattern(this.ctx) : null;
  private readonly listeners: Array<() => void> = [];
  private current: Shown | null = null;
  private before: Shown | null = null;
  private showingBefore = false;
  private background: StageBackground = 'checker';
  private shirt: string = SHIRT.black;
  private view: View = { scale: 1, ox: 0, oy: 0, fit: true };
  private frame = 0;
  private readonly resize: ResizeObserver;
  private readonly gestures: Gestures;

  constructor() {
    this.element = el(
      'div',
      { class: 'pe-stage', 'data-bg': 'checker' },
      this.canvas,
      this.overlay,
      this.busy,
    );
    this.resize = new ResizeObserver(() => this.onResize());
    this.resize.observe(this.element);
    this.gestures = new Gestures(this.element, {
      pan: (dx, dy) =>
        this.setView({ ...this.view, ox: this.view.ox + dx, oy: this.view.oy + dy, fit: false }),
      pinch: (scale, at) => this.zoomAround(scale, at),
      scale: () => this.view.scale,
      hold: (on) => this.holdBefore(on),
      doubleTap: (at) => (this.view.fit ? this.zoomAround(1, at) : this.fit()),
      local: (event) => {
        const r = this.element.getBoundingClientRect();
        return { x: event.clientX - r.left, y: event.clientY - r.top };
      },
    });
  }

  private box(): Size {
    return { w: this.element.clientWidth, h: this.element.clientHeight };
  }

  private onResize(): void {
    if (this.current && this.view.fit) this.view = fitView(this.box(), this.current.full);
    else if (this.current) this.view = clampView(this.box(), this.view, this.current.full);
    this.redraw();
  }

  private draw(): void {
    this.frame = 0;
    if (!this.ctx) return;
    const shown = this.showingBefore && this.before ? this.before : this.current;
    const view = shown && shown !== this.current ? fitView(this.box(), shown.full) : this.view;
    paint({
      canvas: this.canvas,
      ctx: this.ctx,
      pattern: this.pattern,
      box: this.box(),
      shown,
      view,
      background: this.background,
      shirt: this.shirt,
    });
  }

  private redraw(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.draw());
    for (const listener of this.listeners) listener();
  }

  private setView(next: View): void {
    this.view = this.current ? clampView(this.box(), next, this.current.full) : next;
    this.redraw();
  }

  private zoomAround(scale: number, at: Point): void {
    if (!this.current) return;
    const min = Math.min(fitView(this.box(), this.current.full).scale, 1) / 2;
    this.zoomTo(Math.min(MAX_ZOOM, Math.max(min, scale)), at);
  }

  /** Zooms to exactly `s` screen px per image px, keeping the image point under `at` there. */
  private zoomTo(s: number, at: Point): void {
    const ix = (at.x - this.view.ox) / this.view.scale;
    const iy = (at.y - this.view.oy) / this.view.scale;
    this.setView({ scale: s, ox: at.x - ix * s, oy: at.y - iy * s, fit: false });
  }

  show(result: StepResult): void {
    const next = toShown(result);
    const old = this.current;
    // The draft and the full preview round their sizes apart by up to one preview pixel each.
    const slack = 1 / Math.min(next.scale, old?.scale ?? 1) + 0.5;
    const sameSize =
      old &&
      Math.abs(old.full.w - next.full.w) < slack &&
      Math.abs(old.full.h - next.full.h) < slack;
    this.current = next;
    if (!sameSize || this.view.fit) this.view = fitView(this.box(), next.full);
    this.redraw();
  }

  setBefore(result: StepResult | null): void {
    this.before = result ? toShown(result) : null;
  }

  holdBefore(on: boolean): void {
    if (this.showingBefore === on) return;
    this.showingBefore = on && this.before !== null;
    this.element.classList.toggle('is-before', this.showingBefore);
    this.redraw();
  }

  isBeforeShown(): boolean {
    return this.showingBefore;
  }

  setGestures(options: GestureOptions): void {
    this.gestures.set(options);
  }

  fit(): void {
    if (this.current) this.setView(fitView(this.box(), this.current.full));
  }

  setZoom(percent: number): void {
    const { w, h } = this.box();
    this.zoomAround(percent / 100, { x: w / 2, y: h / 2 });
  }

  setScale(scale: number): void {
    if (!this.current) return;
    const { w, h } = this.box();
    this.zoomTo(scale, { x: w / 2, y: h / 2 });
  }

  scale(): number {
    return this.view.scale;
  }

  zoomPercent(): number {
    return Math.round(this.view.scale * 100);
  }

  isFit(): boolean {
    return this.view.fit;
  }

  imageSize(): Size | null {
    return this.current ? { ...this.current.full } : null;
  }

  toClient(p: Point): Point {
    const r = this.element.getBoundingClientRect();
    const { ox, oy, scale } = this.view;
    return { x: r.left + ox + p.x * scale, y: r.top + oy + p.y * scale };
  }

  toImage(x: number, y: number): Point {
    const r = this.element.getBoundingClientRect();
    const { ox, oy, scale } = this.view;
    return { x: (x - r.left - ox) / scale, y: (y - r.top - oy) / scale };
  }

  onView(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      const at = this.listeners.indexOf(listener);
      if (at >= 0) this.listeners.splice(at, 1);
    };
  }

  setBackground(next: StageBackground, colour?: string): void {
    this.background = next;
    if (colour) this.shirt = colour;
    this.element.dataset['bg'] = next;
    this.redraw();
  }

  setBusy(text: string | null): void {
    this.busy.hidden = text === null;
    this.busy.textContent = text ?? '';
  }

  destroy(): void {
    this.resize.disconnect();
    this.gestures.destroy();
    if (this.frame) cancelAnimationFrame(this.frame);
  }
}

export function createStage(): StageView {
  return new Stage();
}

interface GestureHandlers {
  pan(dx: number, dy: number): void;
  pinch(scale: number, at: Point): void;
  scale(): number;
  hold(on: boolean): void;
  doubleTap(at: Point): void;
  local(event: { clientX: number; clientY: number }): Point;
}

/** Pointer and wheel handling on the stage; tool handles in the overlay stop their own events. */
class Gestures {
  private pans = true;
  private holdCompares = true;
  private doubleTaps = true;
  private readonly points = new Map<number, Point>();
  private start: { at: Point; time: number; moved: boolean } | null = null;
  private pinch: { distance: number; scale: number; middle: Point } | null = null;
  private holdTimer = 0;
  private holding = false;
  private lastTap = 0;

  constructor(
    private readonly element: HTMLElement,
    private readonly h: GestureHandlers,
  ) {
    element.addEventListener('pointerdown', this.down);
    element.addEventListener('pointermove', this.move);
    element.addEventListener('pointerup', this.up);
    element.addEventListener('pointercancel', this.up);
    element.addEventListener('wheel', this.wheel, { passive: false });
  }

  set(options: GestureOptions): void {
    this.pans = options.pans;
    this.holdCompares = options.holdCompares;
    this.doubleTaps = options.doubleTap ?? true;
    if (!this.holdCompares) this.stopHold();
  }

  destroy(): void {
    this.stopHold();
    this.element.removeEventListener('wheel', this.wheel);
  }

  private stopHold(): void {
    window.clearTimeout(this.holdTimer);
    if (this.holding) this.h.hold(false);
    this.holding = false;
  }

  private spread(): { distance: number; middle: Point } {
    const [a, b] = [...this.points.values()] as [Point, Point];
    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  }

  private readonly down = (event: PointerEvent): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    this.element.setPointerCapture(event.pointerId);
    this.points.set(event.pointerId, this.h.local(event));
    if (this.points.size === 2) {
      this.stopHold();
      const { distance, middle } = this.spread();
      this.pinch = { distance, scale: this.h.scale(), middle };
      this.start = null;
      return;
    }
    this.start = { at: this.h.local(event), time: event.timeStamp, moved: false };
    if (this.holdCompares) {
      this.holdTimer = window.setTimeout(() => {
        this.holding = true;
        this.h.hold(true);
      }, HOLD_MS);
    }
  };

  private readonly move = (event: PointerEvent): void => {
    const previous = this.points.get(event.pointerId);
    if (!previous) return;
    const at = this.h.local(event);
    this.points.set(event.pointerId, at);
    if (this.pinch && this.points.size === 2) {
      // Two fingers zoom and pan together, so any edge can be reached with any tool open.
      const now = this.spread();
      this.h.pan(now.middle.x - this.pinch.middle.x, now.middle.y - this.pinch.middle.y);
      this.pinch.middle = now.middle;
      this.h.pinch(
        (this.pinch.scale * now.distance) / Math.max(1, this.pinch.distance),
        now.middle,
      );
      return;
    }
    const start = this.start;
    if (!start) return;
    if (!start.moved && Math.hypot(at.x - start.at.x, at.y - start.at.y) > MOVE_SLOP) {
      start.moved = true;
      this.stopHold();
    }
    if (start.moved && this.pans) this.h.pan(at.x - previous.x, at.y - previous.y);
  };

  private readonly up = (event: PointerEvent): void => {
    if (!this.points.delete(event.pointerId)) return;
    if (this.points.size < 2) this.pinch = null;
    const start = this.start;
    const tap = start && !start.moved && !this.holding && event.timeStamp - start.time < HOLD_MS;
    this.stopHold();
    if (tap && start) this.tapped(start.at, event.timeStamp);
    this.start = null;
  };

  /** A tap ended at `time`: a second one soon after the first zooms, unless the tool's own. */
  private tapped(at: Point, time: number): void {
    if (!this.doubleTaps) return;
    if (time - this.lastTap < DOUBLE_TAP_MS) {
      this.h.doubleTap(at);
      this.lastTap = 0;
    } else {
      this.lastTap = time;
    }
  }

  private readonly wheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      this.h.pinch(this.h.scale() * Math.exp(-event.deltaY * 0.01), this.h.local(event));
    } else {
      this.h.pan(-event.deltaX, -event.deltaY);
    }
  };
}
