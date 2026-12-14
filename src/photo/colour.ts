/**
 * Colour maths for the pixel tools: sRGB to CIE Lab (D65) and the distance between colours
 * (Delta E 1976). The sRGB curve is a 256-entry table, so a 36 MP photo stays fast.
 */

const LINEAR = Float64Array.from({ length: 256 }, (_, c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

const labF = (t: number): number =>
  t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116;

/** sRGB (0 to 255, whole numbers) to CIE Lab (D65). */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const R = LINEAR[r] as number;
  const G = LINEAR[g] as number;
  const B = LINEAR[b] as number;
  const x = labF((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = labF(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = labF((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** "#rrggbb" to its three channels; anything else reads as black. */
export function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  const n = m ? Number.parseInt(m[1] as string, 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Three channels to "#rrggbb". */
export function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** The most colours whose distance is remembered at once. */
const DISTANCE_CACHE = 1 << 16;

/** The Lab distance of any colour from `ref`, remembered per colour seen. */
export function distanceFrom(ref: string): (r: number, g: number, b: number) => number {
  const [lr, la, lb] = toLab(...parseHex(ref));
  const seen = new Map<number, number>();
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let d = seen.get(key);
    if (d === undefined) {
      const [l, a, bb] = toLab(r, g, b);
      d = Math.hypot(l - lr, a - la, bb - lb);
      // A photo can hold millions of colours: start again rather than let the map grow.
      if (seen.size >= DISTANCE_CACHE) seen.clear();
      seen.set(key, d);
    }
    return d;
  };
}
