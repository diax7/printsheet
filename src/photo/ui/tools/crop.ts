/**
 * Crop: a frame over the whole image, with corner handles and a body that moves, plus Trim to
 * design (the frame snaps to the ink), Rotate 90° and Flip. The frame is kept in the shown
 * image's pixels and saved in the root original's pixels, so removing an earlier step never
 * moves it.
 */
import { el, icon } from '@/editor/dom';
import { mapFromRoot, mapToRoot, resultFrame, type Point, type Size } from '@/photo/frame';
import type { Tool, ToolContext } from '@/photo/ui/tool';
import type { EditStep, PixelRect, StepResult } from '@/photo/types';

const MIN_SIDE = 4;
const HANDLES = ['nw', 'ne', 'sw', 'se'] as const;
type Grip = (typeof HANDLES)[number] | 'move';

/** The ink box of a preview, in full-size pixels, rounded outward so no ink is cut. */
export function inkBox(result: StepResult): PixelRect | null {
  const { width, height, data } = result.image;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) === 0) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;
  const s = result.scale;
  const fullW = width / s;
  const fullH = height / s;
  const left = Math.max(0, Math.floor(x0 / s));
  const top = Math.max(0, Math.floor(y0 / s));
  const right = Math.min(fullW, Math.ceil((x1 + 1) / s));
  const bottom = Math.min(fullH, Math.ceil((y1 + 1) / s));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** The frame moved or resized by `d` image pixels, kept inside the image and at least 4 px. */
function dragged(from: PixelRect, grip: Grip, d: Point, size: Size): PixelRect {
  if (grip === 'move') {
    const x = Math.min(size.w - from.w, Math.max(0, from.x + d.x));
    const y = Math.min(size.h - from.h, Math.max(0, from.y + d.y));
    return { ...from, x, y };
  }
  let left = from.x;
  let top = from.y;
  let right = from.x + from.w;
  let bottom = from.y + from.h;
  if (grip.includes('w')) left = Math.min(right - MIN_SIDE, Math.max(0, left + d.x));
  if (grip.includes('e')) right = Math.max(left + MIN_SIDE, Math.min(size.w, right + d.x));
  if (grip.includes('n')) top = Math.min(bottom - MIN_SIDE, Math.max(0, top + d.y));
  if (grip.includes('s')) bottom = Math.max(top + MIN_SIDE, Math.min(size.h, bottom + d.y));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** A frame on the shown image as a crop rectangle in the root original's whole pixels. */
function toRootRect(ctx: ToolContext, f: PixelRect): PixelRect {
  const at = ctx.before.length;
  const a = mapToRoot(ctx.before, at, { x: f.x, y: f.y }, ctx.rootSize);
  const b = mapToRoot(ctx.before, at, { x: f.x + f.w, y: f.y + f.h }, ctx.rootSize);
  const x = Math.round(Math.min(a.x, b.x));
  const y = Math.round(Math.min(a.y, b.y));
  return {
    x,
    y,
    w: Math.max(1, Math.round(Math.max(a.x, b.x)) - x),
    h: Math.max(1, Math.round(Math.max(a.y, b.y)) - y),
  };
}

function fromRootRect(ctx: ToolContext, r: PixelRect): PixelRect {
  const at = ctx.before.length;
  const a = mapFromRoot(ctx.before, at, { x: r.x, y: r.y }, ctx.rootSize);
  const b = mapFromRoot(ctx.before, at, { x: r.x + r.w, y: r.y + r.h }, ctx.rootSize);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

function frameElement(): HTMLElement {
  const frame = el('div', { class: 'pe-crop', 'data-grip': 'move' });
  for (const grip of HANDLES) {
    frame.append(el('span', { class: `pe-handle pe-handle-${grip}`, 'data-grip': grip }));
  }
  return frame;
}

function button(label: string, iconName: string, run: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', class: 'btn btn-outline' }, icon(iconName), label);
  b.addEventListener('click', run);
  return b;
}

export const cropTool: Tool = {
  id: 'crop',
  label: 'Crop',
  icon: 'crop',
  key: 'c',
  pans: false,
  open(ctx) {
    // The image the frame sits on: the result of the steps before this one.
    const full = resultFrame(ctx.before, ctx.rootSize).size;
    const size = (): Size => full;
    const editing = ctx.editing?.tool === 'crop' ? ctx.editing : null;
    const whole = (): PixelRect => ({ x: 0, y: 0, ...size() });
    let rect: PixelRect = editing ? fromRootRect(ctx, editing.rect) : whole();
    const frame = frameElement();
    const readout = el('p', { class: 'pe-readout', 'aria-live': 'polite' });
    ctx.stage.overlay.append(frame);

    function place(): void {
      const box = ctx.stage.overlay.getBoundingClientRect();
      const a = ctx.stage.toClient({ x: rect.x, y: rect.y });
      const b = ctx.stage.toClient({ x: rect.x + rect.w, y: rect.y + rect.h });
      frame.style.left = `${a.x - box.left}px`;
      frame.style.top = `${a.y - box.top}px`;
      frame.style.width = `${b.x - a.x}px`;
      frame.style.height = `${b.y - a.y}px`;
      readout.textContent = `${Math.round(rect.w)} × ${Math.round(rect.h)} px`;
    }
    const stopView = ctx.stage.onView(place);
    place();

    let drag: { grip: Grip; from: PixelRect; start: Point; id: number } | null = null;
    frame.addEventListener('pointerdown', (event) => {
      const grip = (event.target as HTMLElement).dataset['grip'] as Grip | undefined;
      if (!grip) return;
      event.stopPropagation();
      frame.setPointerCapture(event.pointerId);
      drag = {
        grip,
        from: rect,
        start: ctx.stage.toImage(event.clientX, event.clientY),
        id: event.pointerId,
      };
    });
    frame.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const now = ctx.stage.toImage(event.clientX, event.clientY);
      rect = dragged(
        drag.from,
        drag.grip,
        { x: now.x - drag.start.x, y: now.y - drag.start.y },
        size(),
      );
      place();
    });
    const end = (event: PointerEvent): void => {
      if (drag?.id === event.pointerId) drag = null;
    };
    frame.addEventListener('pointerup', end);
    frame.addEventListener('pointercancel', end);

    const trim = button('Trim to design', 'crop', () => {
      const current = ctx.current();
      const ink = current && inkBox(current);
      if (ink) rect = ink;
      place();
    });
    const turn = (step: Omit<Extract<EditStep, { tool: 'turn' }>, 'id'>, label: string): void =>
      ctx.commit([{ id: crypto.randomUUID(), ...step }], label);
    const rotate = button('Rotate 90°', 'rotate-right', () =>
      turn({ tool: 'turn', quarter: 1, flipX: false, flipY: false }, 'Rotate'),
    );
    const flip = button('Flip', 'flip-h', () =>
      turn({ tool: 'turn', quarter: 0, flipX: true, flipY: false }, 'Flip'),
    );
    const turns = editing ? [] : [rotate, flip];
    const isWhole = (): boolean => {
      const s = size();
      return rect.x < 0.5 && rect.y < 0.5 && rect.w > s.w - 0.5 && rect.h > s.h - 0.5;
    };
    return {
      controls: el(
        'div',
        { class: 'pe-fields' },
        el('div', { class: 'pe-row' }, trim, ...turns),
        readout,
      ),
      preview: () => null,
      apply: () =>
        isWhole()
          ? null
          : { id: editing?.id ?? crypto.randomUUID(), tool: 'crop', rect: toRootRect(ctx, rect) },
      reset() {
        rect = whole();
        place();
      },
      dispose() {
        stopView();
        frame.remove();
      },
    };
  },
};
