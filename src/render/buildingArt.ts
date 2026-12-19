import { Texture } from 'pixi.js';
import { hash2 } from '../core/rng';
import type { Facing, HouseLayout, Rect, Rotation } from '../sim/colony';
import { TILE } from './tileArt';

/**
 * Detailed pixel art for buildings, drawn pixel by pixel in code: plank floors with grain and
 * nails, timber walls with stone corner posts, beds turned to face their wall, a stone hearth,
 * a table with stools on a woven rug, and crops in their furrows.
 */

/** A pixel canvas. Colors are 0xRRGGBB; alpha is separate. */
export class Pix {
  readonly data: Uint32Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint32Array(w * h);
  }
  set(x: number, y: number, c: number, a = 255): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.data[y * this.w + x] = ((a << 24) | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255)) >>> 0;
  }
  get(x: number, y: number): number {
    const p = this.data[y * this.w + x];
    return ((p & 255) << 16) | (p & 0xff00) | ((p >> 16) & 255);
  }
  alpha(x: number, y: number): number {
    return this.data[y * this.w + x] >>> 24;
  }
  /** Darkens (k < 1) or lightens (k > 1) an existing pixel. */
  shade(x: number, y: number, k: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const a = this.alpha(x, y);
    if (!a) return;
    this.set(x, y, mul(this.get(x, y), k), a);
  }
  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c);
  }
  toTexture(): Texture {
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(this.w, this.h);
    new Uint32Array(img.data.buffer).set(this.data);
    ctx.putImageData(img, 0, 0);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'nearest';
    return tex;
  }
}

export function mul(c: number, k: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((c >> 16) & 255) * k)));
  const g = Math.min(255, Math.max(0, Math.round(((c >> 8) & 255) * k)));
  const b = Math.min(255, Math.max(0, Math.round((c & 255) * k)));
  return (r << 16) | (g << 8) | b;
}

const BLANKETS = [0x8a3a32, 0x3a5a8a, 0x5a7a3a, 0x8a6a2a, 0x6a3a7a, 0x2e6a6a, 0x9a5a2a];
export const WALL_T = 4; // wall thickness in pixels

// ---------------------------------------------------------------- floors

function plankFloor(p: Pix, ox: number, oy: number, w: number, h: number, vertical: boolean, seed: number, base = 0x8a6842): void {
  const L = vertical ? h : w; // along the boards
  const A = vertical ? w : h; // across
  for (let a = 0; a < A; a++) {
    const board = Math.floor(a / 4);
    const row = a % 4;
    // Each board is cut into lengths that start at different places.
    let start = -Math.floor(hash2(board, 7, seed) * 22);
    while (start < L) {
      const len = 12 + Math.floor(hash2(board, start, seed + 1) * 22);
      const tone = 0.86 + hash2(board, start, seed + 2) * 0.24;
      const warm = hash2(board, start, seed + 3) < 0.3 ? 0x8f6a40 : base;
      for (let u = Math.max(0, start); u < Math.min(L, start + len); u++) {
        let c = mul(warm, tone);
        if (row === 0) c = mul(c, 1.1);
        if (row === 3) c = mul(c, 0.6); // the gap between boards
        if (u === start + len - 1 && row !== 3) c = mul(c, 0.62); // board end
        else if (row !== 3 && hash2(u, a, seed + 4) < 0.07) c = mul(c, 0.86); // grain
        if ((u === start + 1 || u === start + len - 2) && row === 1 && hash2(board, start, seed + 5) < 0.3) c = mul(c, 0.55); // nail heads
        const x = vertical ? a : u;
        const y = vertical ? u : a;
        p.set(ox + x, oy + y, c);
      }
      start += len;
    }
  }
}

function rug(p: Pix, x: number, y: number, w: number, h: number, seed: number): void {
  const palettes = [
    [0x7a2a22, 0xb04a32, 0xd8a050],
    [0x2a3a6a, 0x4a6a9a, 0xd0b070],
    [0x4a5a2a, 0x7a8a3a, 0xc89048],
  ];
  const [edge, field, motif] = palettes[Math.floor(hash2(x, y, seed) * palettes.length)];
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const border = xx < 2 || yy < 2 || xx >= w - 2 || yy >= h - 2;
      let c = border ? edge : field;
      if (!border && (xx + yy) % 6 === 0) c = motif;
      if (!border && (xx - yy + 600) % 6 === 0) c = motif;
      if ((xx === 2 || yy === 2 || xx === w - 3 || yy === h - 3) && !border) c = mul(motif, 0.85);
      if (hash2(x + xx, y + yy, seed + 9) < 0.08) c = mul(c, 0.88);
      p.set(x + xx, y + yy, c);
    }
    // Fringe on the short ends.
    if (yy % 2 === 0) {
      p.set(x - 1, y + yy, mul(motif, 0.9));
      p.set(x + w, y + yy, mul(motif, 0.9));
    }
  }
}

// ---------------------------------------------------------------- furniture

/** Draws a 10 x 14 bed whose head points toward `facing`, centered in a tile, head against the wall. */
function bed(p: Pix, tileX: number, tileY: number, facing: Facing, color: number, seed: number): void {
  const BW = 10;
  const BH = 14;
  const wood = 0x5a3820;
  const dark = 0x3a2414;
  const art = (u: number, v: number): number | -1 => {
    // u across (0..9), v from head (0) to foot (13)
    if (u === 0 || u === BW - 1) return v === 0 ? dark : mul(wood, 0.85);
    if (v <= 1) return v === 0 ? dark : mul(wood, 1.15); // headboard
    if (v === BH - 1) return dark; // footboard
    if (v >= 2 && v <= 4 && u >= 2 && u <= 7) return v === 4 ? 0xc0b8a2 : u === 2 || u === 7 ? 0xd8d0bc : 0xeee8d8; // pillow
    if (v <= 4) return 0xd8d0bc; // sheet showing beside the pillow
    if (v === 5) return 0xe8e2d2; // turned-down sheet
    let c = color;
    if (v === 6) c = mul(color, 1.18);
    if ((v - 6) % 4 === 3) c = mul(color, 0.78); // woven stripes
    if (u === BW - 2) c = mul(c, 0.82);
    if (u === 1) c = mul(c, 1.08);
    if (hash2(u, v, seed) < 0.06) c = mul(c, 0.9);
    return c;
  };
  // Place so the head touches the wall.
  const cx = tileX * TILE + TILE / 2;
  const cy = tileY * TILE + TILE / 2;
  for (let v = 0; v < BH; v++) {
    for (let u = 0; u < BW; u++) {
      const c = art(u, v);
      if (c < 0) continue;
      let x: number;
      let y: number;
      if (facing === 0) {
        x = cx - BW / 2 + u;
        y = tileY * TILE + WALL_T + v;
      } else if (facing === 2) {
        x = cx + BW / 2 - 1 - u;
        y = (tileY + 1) * TILE - WALL_T - 1 - v;
      } else if (facing === 3) {
        x = tileX * TILE + WALL_T + v;
        y = cy + BW / 2 - 1 - u;
      } else {
        x = (tileX + 1) * TILE - WALL_T - 1 - v;
        y = cy - BW / 2 + u;
      }
      p.set(x, y, c);
    }
  }
  // A soft shadow on the floor along one side.
  for (let k = 0; k < BH; k++) {
    if (facing === 0) p.shade(cx + BW / 2, tileY * TILE + WALL_T + k, 0.75);
    else if (facing === 2) p.shade(cx + BW / 2, (tileY + 1) * TILE - WALL_T - 1 - k, 0.75);
    else if (facing === 3) p.shade(tileX * TILE + WALL_T + k, cy + BW / 2, 0.75);
    else p.shade((tileX + 1) * TILE - WALL_T - 1 - k, cy + BW / 2, 0.75);
  }
}

function hearth(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  // Drawn as if against the top wall, then turned.
  const W = 14;
  const D = 9;
  const put = (u: number, v: number, c: number): void => {
    let x: number;
    let y: number;
    const bx = tileX * TILE + 1;
    const by = tileY * TILE;
    if (facing === 2) {
      x = bx + u;
      y = by + WALL_T - 1 + v;
    } else if (facing === 0) {
      x = bx + W - 1 - u;
      y = by + TILE - WALL_T - v;
    } else if (facing === 3) {
      x = tileX * TILE + WALL_T - 1 + v;
      y = by + 1 + u;
    } else {
      x = tileX * TILE + TILE - WALL_T - v;
      y = by + 1 + W - 1 - u;
    }
    p.set(x, y, c);
  };
  for (let v = 0; v < D; v++) {
    for (let u = 0; u < W; u++) {
      const du = (u - (W - 1) / 2) / (W / 2);
      const dv = v / D;
      if (du * du + dv * dv > 1.05) continue;
      // Stones with mortar between them.
      const sx = Math.floor((u + (Math.floor(v / 3) % 2) * 2) / 4);
      const mortar = v % 3 === 2 || (u + (Math.floor(v / 3) % 2) * 2) % 4 === 3;
      let c = mortar ? 0x4a4642 : mul(0x8a857c, 0.85 + hash2(sx, Math.floor(v / 3), seed) * 0.3);
      if (v === 0) c = mul(c, 1.15);
      // The fire box in the middle.
      if (Math.abs(du) < 0.45 && v >= 1 && v <= 5) {
        const h = hash2(u, v, seed + 3);
        c = v >= 4 ? 0x1a1210 : h < 0.35 ? 0xe86a1a : h < 0.6 ? 0xf0b040 : h < 0.8 ? 0xa83010 : 0x3a2214;
      }
      put(u, v, c);
    }
  }
}

function table(p: Pix, tx: number, ty: number, tw: number, th: number, seed: number): void {
  const x0 = tx * TILE + 3;
  const y0 = ty * TILE + 3;
  const w = tw * TILE - 6;
  const h = th * TILE - 6;
  // Stools first, half under the table.
  const stool = (x: number, y: number): void => {
    for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) if (!((xx === 0 || xx === 3) && (yy === 0 || yy === 3))) p.set(x + xx, y + yy, yy === 0 ? 0x7a5432 : 0x5a3a22);
  };
  for (let k = 0; k < Math.max(1, tw); k++) {
    stool(x0 + 3 + k * TILE, y0 - 3);
    stool(x0 + 3 + k * TILE, y0 + h - 1);
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = 0x7a5232;
      if (y === 0 || x === 0) c = 0x9a7048;
      if (y === h - 1 || x === w - 1) c = 0x4a3020;
      if (y % 3 === 1 && hash2(x >> 2, y, seed) < 0.4) c = mul(c, 0.9);
      p.set(x0 + x, y0 + y, c);
    }
  }
  // A bowl and a cup.
  const bx = x0 + 3;
  const by = y0 + 2;
  for (const [dx, dy, c] of [[1, 0, 0x8a6a4a], [2, 0, 0x8a6a4a], [0, 1, 0x8a6a4a], [1, 1, 0xd8b060], [2, 1, 0xc89848], [3, 1, 0x6a4a2a], [1, 2, 0x6a4a2a], [2, 2, 0x6a4a2a]] as const) p.set(bx + dx, by + dy, c);
  p.set(x0 + w - 4, y0 + 3, 0xb8b0a0);
  p.set(x0 + w - 4, y0 + 4, 0x8a8478);
}

// ---------------------------------------------------------------- walls

export interface WallSeg extends Rect {}

/** Wall pieces of a house in world pixels, leaving a gap at the door. */
export function wallSegments(r: Rect, door: { x: number; y: number }, rot: Rotation): WallSeg[] {
  const X = r.x * TILE;
  const Y = r.y * TILE;
  const W = r.w * TILE;
  const H = r.h * TILE;
  const T = WALL_T;
  const segs: WallSeg[] = [];
  const gapA = (rot === 0 || rot === 2 ? door.x : door.y) * TILE + 3;
  const gapB = gapA + TILE - 6;
  const horiz = (y: number, gap: boolean): void => {
    if (!gap) segs.push({ x: X, y, w: W, h: T });
    else {
      segs.push({ x: X, y, w: gapA - X, h: T });
      segs.push({ x: gapB, y, w: X + W - gapB, h: T });
    }
  };
  const vert = (x: number, gap: boolean): void => {
    if (!gap) segs.push({ x, y: Y + T, w: T, h: H - 2 * T });
    else {
      segs.push({ x, y: Y + T, w: T, h: gapA - Y - T });
      segs.push({ x, y: gapB, w: T, h: Y + H - T - gapB });
    }
  };
  horiz(Y, rot === 2);
  horiz(Y + H - T, rot === 0);
  vert(X, rot === 1);
  vert(X + W - T, rot === 3);
  return segs.filter((s) => s.w > 0 && s.h > 0);
}

function drawWalls(p: Pix, r: Rect, lay: HouseLayout, rot: Rotation, seed: number): void {
  const segs = wallSegments(r, lay.door, rot);
  const X = r.x * TILE;
  const Y = r.y * TILE;
  for (const s of segs) {
    const horiz = s.w >= s.h;
    for (let yy = 0; yy < s.h; yy++) {
      for (let xx = 0; xx < s.w; xx++) {
        const u = horiz ? s.x + xx : s.y + yy; // along the wall
        const v = horiz ? yy : xx; // across, 0..3
        // A squared timber beam seen from above, lit from the top-left.
        let c = [0xa8825a, 0x8c6842, 0x7a5836, 0x553a22][v];
        if (hash2(u, v, seed) < 0.12) c = mul(c, 0.88);
        if (u % TILE === 0) c = mul(c, 0.7); // joints between beams
        if (hash2(Math.floor(u / 5), v, seed + 1) < 0.05) c = 0x4a3020; // knot
        p.set(s.x - X + xx, s.y - Y + yy, c);
      }
    }
    // Windows: a pane of glass every few tiles in long walls.
    const len = horiz ? s.w : s.h;
    if (len >= TILE * 3) {
      for (let k = Math.floor(TILE * 1.5); k < len - TILE; k += TILE * 3) {
        for (let d = -3; d <= 3; d++) {
          for (let v = 1; v <= 2; v++) {
            const c = d === 0 ? 0x553a22 : v === 1 ? 0xb8d0d8 : 0x7a98a8;
            if (horiz) p.set(s.x - X + k + d, s.y - Y + v, c);
            else p.set(s.x - X + v, s.y - Y + k + d, c);
          }
        }
      }
    }
  }
  // Stone posts at the corners and beside the door.
  const post = (px: number, py: number): void => {
    for (let yy = -1; yy < WALL_T + 1; yy++) {
      for (let xx = -1; xx < WALL_T + 1; xx++) {
        let c = 0x8a857c;
        if (yy === -1 || xx === -1) c = 0xb0aba0;
        if (yy === WALL_T || xx === WALL_T) c = 0x5a5650;
        p.set(px - X + xx, py - Y + yy, c);
      }
    }
  };
  const W = r.w * TILE;
  const H = r.h * TILE;
  post(X + 1, Y + 1);
  post(X + W - WALL_T - 1, Y + 1);
  post(X + 1, Y + H - WALL_T - 1);
  post(X + W - WALL_T - 1, Y + H - WALL_T - 1);
  // Door: posts either side, a stone threshold, and the door swung open inward.
  const d = lay.door;
  const gx = d.x * TILE;
  const gy = d.y * TILE;
  if (rot === 0 || rot === 2) {
    const wy = rot === 0 ? Y + H - WALL_T : Y;
    post(gx + 1, wy);
    post(gx + TILE - WALL_T - 1, wy);
    for (let xx = 4; xx < TILE - 4; xx++) for (let v = 0; v < WALL_T; v++) p.set(gx - X + xx, wy - Y + v, v === 0 || v === 3 ? 0x6a665e : 0x8a8478);
    const dir = rot === 0 ? -1 : 1;
    const base = rot === 0 ? wy - 1 : wy + WALL_T;
    for (let k = 0; k < 8; k++) for (let t = 0; t < 2; t++) p.set(gx - X + 4 + t, base - Y + dir * k, t === 0 ? 0x9a7048 : 0x6a4a2a);
  } else {
    const wx = rot === 1 ? X : X + W - WALL_T;
    post(wx, gy + 1);
    post(wx, gy + TILE - WALL_T - 1);
    for (let yy = 4; yy < TILE - 4; yy++) for (let v = 0; v < WALL_T; v++) p.set(wx - X + v, gy - Y + yy, v === 0 || v === 3 ? 0x6a665e : 0x8a8478);
    const dir = rot === 1 ? 1 : -1;
    const base = rot === 1 ? wx + WALL_T : wx - 1;
    for (let k = 0; k < 8; k++) for (let t = 0; t < 2; t++) p.set(base - X + dir * k, gy - Y + 4 + t, t === 0 ? 0x9a7048 : 0x6a4a2a);
  }
}

/** Floor with furniture, and walls on their own layer (above shadows), for one house. */
export function houseTextures(r: Rect, lay: HouseLayout, rot: Rotation, seed: number): { floor: Texture; walls: Texture } {
  const W = r.w * TILE;
  const H = r.h * TILE;
  const floor = new Pix(W, H);
  plankFloor(floor, 0, 0, W, H, rot === 1 || rot === 3, seed);
  // Darker floor near the walls, where feet seldom go.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const e = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (e < WALL_T + 2) floor.shade(x, y, 0.82 + (e / (WALL_T + 2)) * 0.18);
    }
  }
  const local = (tx: number, ty: number): [number, number] => [tx - r.x, ty - r.y];
  if (lay.table) {
    const [tx, ty] = local(lay.table.x, lay.table.y);
    rug(floor, tx * TILE - 2, ty * TILE - 5, lay.table.w * TILE + 4, lay.table.h * TILE + 10, seed);
    table(floor, tx, ty, lay.table.w, lay.table.h, seed);
  }
  if (lay.hearth) {
    const [hx, hy] = local(lay.hearth.x, lay.hearth.y);
    hearth(floor, hx, hy, lay.hearth.facing, seed);
  }
  lay.beds.forEach((b, k) => {
    const [bx, by] = local(Math.floor(b.x), Math.floor(b.y));
    bed(floor, bx, by, b.facing, BLANKETS[Math.floor(hash2(k, seed, 5) * BLANKETS.length)], seed + k);
  });
  const walls = new Pix(W, H);
  drawWalls(walls, r, lay, rot, seed);
  return { floor: floor.toTexture(), walls: walls.toTexture() };
}

// ---------------------------------------------------------------- torch

/** A torch on an iron stand: 16 x 16, stand only (the flame is animated separately). */
export function torchTexture(): Texture {
  const p = new Pix(16, 16);
  // Stone footing, iron pole seen from above, and the basket.
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 9.5);
      if (d < 4.2) p.set(x, y, d < 3 ? mul(0x8a857c, 0.9 + hash2(x, y, 3) * 0.2) : 0x5a5650);
    }
  }
  p.rect(7, 3, 2, 7, 0x3a3634);
  p.set(7, 3, 0x6a6460);
  for (let x = 5; x <= 10; x++) {
    p.set(x, 2, 0x2a2624);
    p.set(x, 4, 0x2a2624);
  }
  return p.toTexture();
}

/** Flame frames, 8 x 10. */
export function flameTextures(): Texture[] {
  const out: Texture[] = [];
  for (let f = 0; f < 4; f++) {
    const p = new Pix(8, 10);
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 8; x++) {
        const t = y / 9; // 0 tip .. 1 base
        const wob = Math.sin(y * 1.3 + f * 1.7) * 0.8 * (1 - t);
        const half = 0.6 + t * 2.6;
        const d = Math.abs(x - 3.5 - wob);
        if (d > half) continue;
        const k = d / half;
        const c = k < 0.35 && t > 0.3 ? 0xfff0b0 : k < 0.7 ? 0xf8b030 : 0xd85a18;
        if (hash2(x, y, f + 20) < 0.15 && k > 0.6) continue;
        p.set(x, y, c);
      }
    }
    out.push(p.toTexture());
  }
  return out;
}

// ---------------------------------------------------------------- crops

/**
 * Farm tile art. Stage 0 is tilled soil; 1..4 are growing crops (sprouts to green to
 * yellowing); 5 is ripe grain. Three variants each.
 */
export function cropTextures(): Texture[][] {
  const stages: Texture[][] = [];
  for (let stage = 0; stage <= 5; stage++) {
    const vs: Texture[] = [];
    for (let v = 0; v < 3; v++) {
      const p = new Pix(16, 16);
      const seed = stage * 31 + v * 7;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          let c = [0x7e5a38, 0x6a4a2e, 0x583c24, 0x3e2a18][y % 4];
          c = mul(c, 0.9 + hash2(x, y, seed) * 0.2);
          if (hash2(x, y, seed + 1) < 0.05) c = 0x8a6a48; // clods
          p.set(x, y, c);
        }
      }
      if (stage > 0) {
        const greens = [0, 0x4a8a2a, 0x4a9030, 0x3e7a24, 0x9aa03a, 0xd8b048];
        const height = [0, 1, 3, 5, 6, 6][stage];
        for (let row = 0; row < 4; row++) {
          const by = row * 4 + 2; // plants stand on the ridges
          for (let x = 0; x < 16; x += stage <= 1 ? 3 : 2) {
            const jx = x + Math.floor(hash2(x, row, seed + 2) * 2);
            const hgt = Math.max(1, height - Math.floor(hash2(x, row, seed + 3) * 2));
            for (let k = 0; k < hgt; k++) {
              const yy = by - k;
              let c = greens[stage];
              if (k === hgt - 1) c = mul(c, 1.2);
              if (k === 0) c = mul(c, 0.75);
              p.set(jx, yy, c);
              if (stage >= 3 && k === hgt - 2 && hash2(jx, row, seed + 4) < 0.5) p.set(jx + 1, yy, mul(c, 0.9)); // leaf
            }
            if (stage === 5) {
              // Heavy ears of grain.
              p.set(jx, by - hgt, 0xf0d070);
              p.set(jx, by - hgt - 1, 0xe8c060);
              p.set(jx + 1, by - hgt, 0xc89838);
            }
          }
        }
      }
      vs.push(p.toTexture());
    }
    stages.push(vs);
  }
  return stages;
}

