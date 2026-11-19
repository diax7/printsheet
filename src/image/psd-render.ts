/// <reference lib="webworker" />
/**
 * Drawing what was chosen from a PSD, in the import worker: a layer with its mask, opacity and
 * the layers clipped to it, a folder merged bottom to top, or the whole image. Positions are in
 * document pixels; every drawing is cut to its own box, and the import trims it like any image.
 *
 * As in Photoshop: a clipped layer shows only where its base layer has pixels, at the base's own
 * alpha (before the base's fill opacity); fill opacity applies to the base's pixels alone; a
 * layer's mask applies to it, and a folder's mask and opacity to its merged result. Effects and
 * adjustment layers are not drawn (the list says so).
 */
import type { Layer, LayerMaskData, PixelData, Psd } from 'ag-psd';
import { blendOperation, clippedTo, contentBox, layerAt, layerBox, type Box } from '@/image/psd';

interface Drawn {
  canvas: OffscreenCanvas;
  box: Box;
}

function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot process images here.');
  return ctx;
}

function fromPixels(pixels: PixelData): OffscreenCanvas {
  const canvas = new OffscreenCanvas(pixels.width, pixels.height);
  // ImageData needs 8-bit values on a plain ArrayBuffer; an 8-bit PSD's layers already are.
  const data = new Uint8ClampedArray(pixels.width * pixels.height * 4);
  data.set(pixels.data);
  context(canvas).putImageData(new ImageData(data, pixels.width, pixels.height), 0, 0);
  return canvas;
}

/** Scale each pixel's alpha by the mask: its grey value inside the mask's box, its default outside. */
function applyMask(drawn: Drawn, mask: LayerMaskData | undefined): void {
  if (!mask || mask.disabled) return;
  const ctx = context(drawn.canvas);
  const image = ctx.getImageData(0, 0, drawn.box.w, drawn.box.h);
  const outside = mask.defaultColor ?? 255;
  const left = mask.left ?? 0;
  const top = mask.top ?? 0;
  const values = mask.imageData;
  const mw = values?.width ?? 0;
  const mh = values?.height ?? 0;
  for (let py = 0; py < drawn.box.h; py++) {
    const my = drawn.box.y + py - top;
    for (let px = 0; px < drawn.box.w; px++) {
      const mx = drawn.box.x + px - left;
      const inside = values && mx >= 0 && my >= 0 && mx < mw && my < mh;
      const m = inside ? (values.data[(my * mw + mx) * 4] ?? 255) : outside;
      const a = (py * drawn.box.w + px) * 4 + 3;
      image.data[a] = Math.round(((image.data[a] ?? 0) * m) / 255);
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** A layer's own pixels with its mask applied, or null when it has none. */
function ownPixels(layer: Layer): Drawn | null {
  const box = layerBox(layer);
  if (!layer.imageData || box.w === 0 || box.h === 0) return null;
  const drawn = { canvas: fromPixels(layer.imageData), box };
  applyMask(drawn, layer.mask);
  return drawn;
}

/** Draw `drawn` onto `target` (whose top-left is at `at`), with an opacity and blend mode. */
function drawOnto(target: Drawn, drawn: Drawn, opacity: number, layer: Layer): void {
  const ctx = context(target.canvas);
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = blendOperation(layer.blendMode).op;
  ctx.drawImage(drawn.canvas, drawn.box.x - target.box.x, drawn.box.y - target.box.y);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/** A layer and the layers clipped to it, before its own opacity and blend mode. */
function clipGroup(siblings: readonly Layer[], index: number): Drawn | null {
  const base = siblings[index];
  const own = base && ownPixels(base);
  if (!base || !own) return null;
  const group: Drawn = { canvas: new OffscreenCanvas(own.box.w, own.box.h), box: own.box };
  const ctx = context(group.canvas);
  ctx.globalAlpha = base.fillOpacity ?? 1;
  ctx.drawImage(own.canvas, 0, 0);
  ctx.globalAlpha = 1;
  const clipped = clippedTo(siblings, index).filter((l) => !l.hidden && !l.adjustment);
  if (clipped.length) {
    const inside: Drawn = { canvas: new OffscreenCanvas(own.box.w, own.box.h), box: own.box };
    for (const layer of clipped) {
      const drawn = ownPixels(layer);
      if (drawn) drawOnto(inside, drawn, (layer.opacity ?? 1) * (layer.fillOpacity ?? 1), layer);
    }
    // Keep the clipped layers only where the base has pixels, at the base's full alpha.
    const ictx = context(inside.canvas);
    ictx.globalCompositeOperation = 'destination-in';
    ictx.drawImage(own.canvas, 0, 0);
    ctx.drawImage(inside.canvas, 0, 0);
  }
  return group;
}

/** A folder's visible layers merged bottom to top, with its own mask (not its opacity). */
function mergedFolder(folder: Layer): Drawn | null {
  const box = contentBox(folder);
  if (!box) return null;
  const merged: Drawn = { canvas: new OffscreenCanvas(box.w, box.h), box };
  const children = folder.children ?? [];
  children.forEach((child, index) => {
    if (child.hidden || child.adjustment || child.clipping) return;
    const drawn = child.children ? mergedFolder(child) : clipGroup(children, index);
    if (drawn) drawOnto(merged, drawn, child.opacity ?? 1, child);
  });
  applyMask(merged, folder.mask);
  return merged;
}

/** Copy `drawn` at an opacity, so a chosen layer or folder carries its own opacity. */
function atOpacity(drawn: Drawn, opacity: number): OffscreenCanvas {
  if (opacity >= 1) return drawn.canvas;
  const out: Drawn = { canvas: new OffscreenCanvas(drawn.box.w, drawn.box.h), box: drawn.box };
  const ctx = context(out.canvas);
  ctx.globalAlpha = opacity;
  ctx.drawImage(drawn.canvas, 0, 0);
  return out.canvas;
}

/** The drawing for a row of the list (`whole` for the composite), or null when it is empty. */
export function renderPsdNode(psd: Psd, id: string): OffscreenCanvas | null {
  if (id === 'whole') return psd.imageData ? fromPixels(psd.imageData) : null;
  const found = layerAt(psd, id);
  if (!found) return null;
  const { layer, siblings, index } = found;
  const drawn = layer.children ? mergedFolder(layer) : clipGroup(siblings, index);
  return drawn ? atOpacity(drawn, layer.opacity ?? 1) : null;
}
