/**
 * Writes the three large images for the owner's iPhone measurement: 25, 50 and 100 MP, each a
 * colour blob with a soft edge on a clear background, inside a thin solid frame so the import's
 * trim of clear margins keeps every pixel. He opens each in the Photo Editor,
 * applies Upscale 2x where it is allowed, presses Done, and reports which come back; the size
 * limits are set from that. Run with `npm run fixtures:iphone`. The files go to
 * tests/fixtures/out/iphone (git-ignored) and are not part of CI: the largest takes a while.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encode } from 'fast-png';

const OUT = join(process.cwd(), 'tests', 'fixtures', 'out', 'iphone');

/**
 * 3:2 images just under each pixel count. The 25 MP one doubled is just under 100 MP, so it is the
 * one Upscale 2x allows.
 */
const SIZES: ReadonlyArray<{ name: string; width: number; height: number }> = [
  { name: '25mp', width: 6120, height: 4080 },
  { name: '50mp', width: 8660, height: 5774 },
  { name: '100mp', width: 12247, height: 8165 },
];

/** The frame's width in pixels. */
const FRAME = 4;

/** An ellipse filling most of the image: solid inside, fading to clear over its outer fifth. */
function blob(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    const dy = (y - cy) / (height * 0.45);
    for (let x = 0; x < width; x++) {
      const dx = (x - cx) / (width * 0.45);
      const r = Math.sqrt(dx * dx + dy * dy);
      const i = (y * width + x) * 4;
      const edge = x < FRAME || y < FRAME || x >= width - FRAME || y >= height - FRAME;
      if (edge) data.set([30, 30, 30, 255], i);
      if (edge || r >= 1) continue;
      const alpha = r < 0.8 ? 255 : Math.round(((1 - r) / 0.2) * 255);
      data[i] = Math.round((x / width) * 255);
      data[i + 1] = 90;
      data[i + 2] = Math.round((y / height) * 255);
      data[i + 3] = alpha;
    }
  }
  return data;
}

mkdirSync(OUT, { recursive: true });
for (const { name, width, height } of SIZES) {
  const png = encode({ width, height, data: blob(width, height), channels: 4, depth: 8 });
  writeFileSync(join(OUT, `${name}.png`), png);
  console.log(`${name}.png: ${width} × ${height} px, ${(png.length / 1e6).toFixed(1)} MB`);
}
console.log(`Written to ${OUT}`);
