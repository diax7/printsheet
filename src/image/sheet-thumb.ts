/**
 * A small picture of a sheet for Recent sheets, drawn from the screen previews already in memory
 * (so it must run before they are evicted). It frames the designs, not the empty film around them,
 * so a sheet of small logos is still recognisable; a very long layout shows its top part, so a
 * 10 m roll never becomes a sliver.
 */
import { unionFootprint } from '@/model/geometry';
import type { Sheet } from '@/model/types';
import { readyPreview } from '@/image/previews';

const THUMB_SIDE = 240;
/** The tallest a thumbnail gets, as a multiple of its width. */
const MAX_RATIO = 2.5;
/** The narrowest a thumbnail gets, in px. */
const MIN_WIDTH = 96;
/** Room around the designs, as a share of the framed size. */
const MARGIN = 0.04;

export async function sheetThumb(sheet: Sheet): Promise<Blob> {
  const box = unionFootprint(sheet.designs) ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * MARGIN;
  const frameW = box.maxX - box.minX + pad * 2;
  const frameH = box.maxY - box.minY + pad * 2;
  // Fit 240 x 600 px, but never narrower than 96 px: a longer layout shows its top part.
  const scale = Math.min(
    THUMB_SIDE / frameW,
    Math.max((THUMB_SIDE * MAX_RATIO) / frameH, MIN_WIDTH / frameW),
  );
  const width = Math.max(1, Math.round(frameW * scale));
  const height = Math.max(1, Math.round(Math.min(frameH * scale, THUMB_SIDE * MAX_RATIO)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.translate(-(box.minX - pad) * scale, -(box.minY - pad) * scale);
    for (const d of sheet.designs) {
      const preview = readyPreview(d.assetId);
      if (!preview) continue;
      ctx.save();
      ctx.translate(d.xMm * scale, d.yMm * scale);
      ctx.rotate((d.angleDeg * Math.PI) / 180);
      ctx.scale(d.flipX ? -1 : 1, d.flipY ? -1 : 1);
      const w = d.widthMm * scale;
      const h = d.heightMm * scale;
      ctx.drawImage(preview.canvas, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }
  // A picture that cannot be made must never stop a sheet from being kept: an empty one is shown
  // as a blank box.
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? new Blob([], { type: 'image/png' })), 'image/png');
  });
}
