/**
 * The game's color grade. Every piece of art (terrain, features, buildings, goods, people,
 * animals) passes through it once when its texture is made, so the whole world shares one
 * muted, earthy, slightly dark look: colors lose about a third of their saturation, greens
 * lean toward olive, blues are held back, and everything sits a little lower in value.
 * It costs nothing per frame.
 */

const SAT = 0.66;
const DARK = 0.86;

/** Grades one color given as r, g, b bytes; returns packed 0xRRGGBB. */
export function gradeRGB(r: number, g: number, b: number): number {
  // Pull bright greens toward olive: the green channel cannot run far above red.
  const top = Math.max(r, b);
  if (g > top) g -= (g - top) * 0.42;
  const l = r * 0.3 + g * 0.59 + b * 0.11;
  r = l + (r - l) * SAT;
  g = l + (g - l) * SAT;
  b = l + (b - l) * SAT;
  // Warm the shadows a touch, cool nothing.
  r = r * 1.03 * DARK + 2;
  g = g * 1.0 * DARK + 1;
  b = b * 0.9 * DARK;
  return (clamp(r) << 16) | (clamp(g) << 8) | clamp(b);
}

/** 0xRRGGBB in, graded 0xRRGGBB out. */
export function grade(c: number): number {
  return gradeRGB((c >> 16) & 255, (c >> 8) & 255, c & 255);
}

/** Grades a buffer of 0xAABBGGRR pixels (canvas byte order) in place. Pixels with alpha
 * `keepAlpha` (e.g. shadow markers) and fully clear ones are left alone. */
export function gradeBuffer(buf: Uint32Array, keepAlpha = -1): void {
  let lastIn = -1;
  let lastOut = 0;
  for (let i = 0; i < buf.length; i++) {
    const p = buf[i];
    const a = p >>> 24;
    if (a === 0 || a === keepAlpha) continue;
    if (p === lastIn) {
      buf[i] = lastOut;
      continue;
    }
    const c = gradeRGB(p & 255, (p >>> 8) & 255, (p >>> 16) & 255);
    const out = ((a << 24) | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255)) >>> 0;
    lastIn = p;
    lastOut = out;
    buf[i] = out;
  }
}

/** Grades a canvas's pixels in place. */
export function gradeCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  gradeBuffer(new Uint32Array(img.data.buffer));
  ctx.putImageData(img, 0, 0);
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}
