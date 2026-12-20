import { Texture } from 'pixi.js';
import { grade } from '../core/palette';
import { hash2 } from '../core/rng';
import type { Facing, HouseLayout, Rect, Rotation } from '../sim/colony';
import type { Furn, RoomPlan } from '../sim/rooms';
import { TILE } from './tileArt';

/**
 * Pixel art for buildings, drawn pixel by pixel in code at twice the world resolution
 * (32 texture pixels per tile, shown at half scale) so furniture can be small and fine:
 * narrow plank floors, dark-outlined timber walls, beds turned to face their wall, a stone
 * hearth, a set table, storage corners, fences and troughs for pens, and crops in furrows.
 * Every texture passes through the shared color grade.
 */

/** Texture pixels per world pixel. Sprites using these textures are drawn at 1 / ART_SCALE. */
export const ART_SCALE = 2;
const T = TILE * ART_SCALE; // texture pixels per tile
const OUTLINE = 0x1a130e;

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
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[y * this.w + x] >>> 24;
  }
  /** Darkens (k < 1) or lightens (k > 1) an existing pixel. */
  shade(x: number, y: number, k: number): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const a = this.alpha(x, y);
    if (!a) return;
    this.set(x, y, mul(this.get(x, y), k), a);
  }
  rect(x: number, y: number, w: number, h: number, c: number, a = 255): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c, a);
  }
  /** A filled ellipse. */
  oval(cx: number, cy: number, rx: number, ry: number, c: number | ((dx: number, dy: number) => number), a = 255): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy > 1) continue;
        this.set(x, y, typeof c === 'number' ? c : c(dx, dy), a);
      }
    }
  }
  /** Draws a dark outline around everything drawn so far on a clear background. */
  outline(color = OUTLINE): void {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.alpha(x, y)) continue;
        if (this.alpha(x - 1, y) === 255 || this.alpha(x + 1, y) === 255 || this.alpha(x, y - 1) === 255 || this.alpha(x, y + 1) === 255) add.push(x, y);
      }
    }
    for (let k = 0; k < add.length; k += 2) this.set(add[k], add[k + 1], color);
  }
  toTexture(graded = true): Texture {
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(this.w, this.h);
    const px = new Uint32Array(img.data.buffer);
    px.set(this.data);
    if (graded) {
      for (let i = 0; i < px.length; i++) {
        const p = px[i];
        const a = p >>> 24;
        if (!a) continue;
        const c = grade(((p & 255) << 16) | (p & 0xff00) | ((p >>> 16) & 255));
        px[i] = ((a << 24) | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255)) >>> 0;
      }
    }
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

const BLANKETS = [0x7a4034, 0x465a70, 0x5a6840, 0x7a6640, 0x5e4860, 0x3e6262, 0x805a3a, 0x6a6a5a];
export const WALL_T = 4; // wall thickness in world pixels
const WT = WALL_T * ART_SCALE; // in texture pixels

// ---------------------------------------------------------------- floors

function plankFloor(p: Pix, w: number, h: number, vertical: boolean, seed: number): void {
  const L = vertical ? h : w; // along the boards
  const A = vertical ? w : h; // across
  const BOARD = 5; // 4 pixels of board and a 1 pixel gap
  const base = 0x7a5c3e;
  for (let a = 0; a < A; a++) {
    const board = Math.floor(a / BOARD);
    const row = a % BOARD;
    let start = -Math.floor(hash2(board, 7, seed) * 40);
    while (start < L) {
      const len = 26 + Math.floor(hash2(board, start, seed + 1) * 40);
      const tone = 0.88 + hash2(board, start, seed + 2) * 0.2;
      const warm = hash2(board, start, seed + 3) < 0.25 ? 0x7e5a38 : hash2(board, start, seed + 6) < 0.2 ? 0x6e5440 : base;
      for (let u = Math.max(0, start); u < Math.min(L, start + len); u++) {
        let c = mul(warm, tone);
        if (row === 0) c = mul(c, 1.07);
        if (row === BOARD - 1) c = mul(c, 0.55); // the gap between boards
        else if (u === start || u === start + len - 1) c = mul(c, 0.68); // board ends
        else if (hash2(u >> 2, a, seed + 4) < 0.08) c = mul(c, 0.9); // grain streaks
        if ((u === start + 2 || u === start + len - 3) && (row === 1 || row === 2) && hash2(board, start, seed + 5) < 0.35) c = mul(c, 0.6); // pegs
        p.set(vertical ? a : u, vertical ? u : a, c);
      }
      start += len;
    }
  }
  // Wear: a paler path through the middle of the room, dust in the corners.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = hash2(x >> 3, y >> 3, seed + 8) * 0.5 + hash2(x >> 1, y >> 1, seed + 9) * 0.5;
      if (n < 0.08) p.shade(x, y, 0.92);
      else if (n > 0.95) p.shade(x, y, 1.05);
    }
  }
}

function rug(p: Pix, x: number, y: number, w: number, h: number, seed: number): void {
  const palettes = [
    [0x5a2e26, 0x7a4434, 0xa88a58],
    [0x2e3a50, 0x485a72, 0xa89868],
    [0x45482c, 0x606238, 0xa08850],
  ];
  const [edge, field, motif] = palettes[Math.floor(hash2(x, y, seed) * palettes.length)];
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const border = xx < 3 || yy < 3 || xx >= w - 3 || yy >= h - 3;
      let c = border ? edge : field;
      if (border && (xx === 1 || yy === 1 || xx === w - 2 || yy === h - 2)) c = mul(motif, 0.8);
      if (!border && ((xx + yy) % 8 === 0 || (xx - yy + 800) % 8 === 0) && (xx + yy) % 2 === 0) c = mul(motif, 0.9);
      if (hash2(x + xx, y + yy, seed + 9) < 0.12) c = mul(c, 0.9);
      p.set(x + xx, y + yy, c);
    }
    if (yy % 2 === 0) {
      p.set(x - 1, y + yy, mul(motif, 0.8));
      p.set(x + w, y + yy, mul(motif, 0.8));
    }
  }
}

// ---------------------------------------------------------------- furniture

/** Places a piece drawn in its own (u across, v from the wall) frame onto the floor. */
function placer(p: Pix, tileX: number, tileY: number, facing: Facing, width: number): (u: number, v: number, c: number) => void {
  const x0 = tileX * T;
  const y0 = tileY * T;
  const off = Math.floor((T - width) / 2);
  return (u, v, c) => {
    // The piece's back stands against the wall the bed head (facing) points at.
    if (facing === 0) p.set(x0 + off + u, y0 + WT + v, c);
    else if (facing === 2) p.set(x0 + off + width - 1 - u, y0 + T - WT - 1 - v, c);
    else if (facing === 3) p.set(x0 + WT + v, y0 + off + width - 1 - u, c);
    else p.set(x0 + T - WT - 1 - v, y0 + off + u, c);
  };
}

/** A single bed, 14 x 23 texture pixels, head against the wall it faces. */
function bed(p: Pix, tileX: number, tileY: number, facing: Facing, color: number, seed: number, tier = 2): void {
  const BW = 14;
  const BL = 23;
  const put = placer(p, tileX, tileY, facing, BW);
  if (tier < 2) {
    // A bedroll on the floor, or a straw pallet: no frame, low to the ground.
    const straw = tier === 1;
    const u0 = straw ? 0 : 1;
    const u1 = straw ? BW - 1 : BW - 2;
    const v0 = straw ? 1 : 3;
    const v1 = straw ? BL - 2 : BL - 4;
    for (let v = v0; v <= v1; v++) {
      for (let u = u0; u <= u1; u++) {
        const corner = (u === u0 || u === u1) && (v === v0 || v === v1);
        if (corner) continue;
        let c: number;
        if (u === u0 || u === u1 || v === v0 || v === v1) c = straw ? 0x6a5420 : 0x3a2c20;
        else if (v <= v0 + 4) {
          // A lumpy pillow, or a rolled-up cloak.
          const inP = u >= u0 + 2 && u <= u1 - 2 && v >= v0 + 1 && v <= v0 + 3;
          c = inP ? (straw ? 0xc8bca0 : 0x8a7a62) : straw ? 0xc8a858 : mul(color, 0.6);
        } else if (straw && v < v0 + 9) {
          // Straw ticking showing above the blanket.
          c = (u + v * 3) % 4 === 0 ? 0xa88a3a : hash2(u, v, seed) < 0.3 ? 0xd8c070 : 0xc8a858;
        } else {
          c = straw ? mul(color, 0.85) : mul(color, 0.7);
          if ((v - v0) % 4 === 0) c = mul(c, 0.85);
          if (hash2(u, v, seed) < 0.1) c = mul(c, 0.88);
        }
        put(u, v, c);
      }
    }
    // Loose straw poking out at the sides.
    if (straw) for (let k = 0; k < 8; k++) put(hash2(k, 4, seed) < 0.5 ? -1 : BW, 3 + Math.floor(hash2(k, 5, seed) * 17), 0xd8c070);
    return;
  }
  const frame = 0x5a3e26;
  for (let v = 0; v < BL; v++) {
    for (let u = 0; u < BW; u++) {
      let c: number;
      const edgeU = u === 0 || u === BW - 1;
      if (edgeU || v === BL - 1) c = OUTLINE;
      else if (v <= 2) c = v === 0 ? OUTLINE : v === 1 ? mul(frame, 1.2) : frame; // headboard
      else if (u === 1 || u === BW - 2) c = mul(frame, u === 1 ? 1.1 : 0.8); // side rails
      else if (v === BL - 2) c = mul(frame, 0.85); // footboard
      else if (v >= 3 && v <= 7) {
        // Pillow, a little narrower than the mattress.
        const inP = u >= 3 && u <= BW - 4 && v >= 4 && v <= 6;
        c = inP ? (v === 4 ? 0xd8d2c0 : v === 6 ? 0xa8a290 : 0xc8c2b0) : 0xb0a890;
        if (inP && (u === 3 || u === BW - 4)) c = mul(c, 0.9);
      } else if (v === 8) c = 0xd0c8b4; // turned-down sheet
      else {
        c = color;
        if (v === 9) c = mul(color, 1.15);
        if ((v - 9) % 5 === 4) c = mul(color, 0.82); // woven bands
        if (u === BW - 3) c = mul(c, 0.82);
        if (u === 2) c = mul(c, 1.06);
        if (hash2(u, v, seed) < 0.08) c = mul(c, 0.9); // creases
      }
      put(u, v, c);
    }
  }
  // Shadow on the floor along the open side and the foot.
  const sh = (u: number, v: number): void => {
    const x0 = tileX * T;
    const y0 = tileY * T;
    const off = Math.floor((T - BW) / 2);
    if (facing === 0) p.shade(x0 + off + u, y0 + WT + v, 0.62);
    else if (facing === 2) p.shade(x0 + off + BW - 1 - u, y0 + T - WT - 1 - v, 0.62);
    else if (facing === 3) p.shade(x0 + WT + v, y0 + off + BW - 1 - u, 0.62);
    else p.shade(x0 + T - WT - 1 - v, y0 + off + u, 0.62);
  };
  for (let v = 1; v <= BL; v++) sh(BW, v);
  for (let u = 1; u <= BW; u++) sh(u, BL);
}

/** A small chest at the foot of a bed or by a wall. */
function chest(p: Pix, x: number, y: number, seed: number): void {
  const w = 9;
  const h = 6;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      let c = xx === 0 || yy === 0 || xx === w - 1 || yy === h - 1 ? OUTLINE : yy === 1 ? 0x8a6440 : 0x6a4a2c;
      if ((xx === 3 || xx === 5) && yy > 0 && yy < h - 1) c = 0x4a4642; // iron bands
      if (xx === 4 && yy === 3) c = 0xa89a70; // lock
      p.set(x + xx, y + yy, c);
    }
  }
  for (let k = 1; k <= w; k++) p.shade(x + k, y + h, 0.65);
  void seed;
}

function hearth(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 26;
  const D = 15;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = -2; v < D; v++) {
    for (let u = 0; u < W; u++) {
      const du = (u + 0.5 - W / 2) / (W / 2);
      const dv = (v + 2.5) / (D + 2);
      const d = du * du + dv * dv;
      if (d > 1) continue;
      let c: number;
      if (d > 0.82) c = OUTLINE;
      else {
        // Stones with mortar between them.
        const row = Math.floor((v + 2) / 4);
        const sx = Math.floor((u + (row % 2) * 3) / 5);
        const mortar = (v + 2) % 4 === 3 || (u + (row % 2) * 3) % 5 === 4;
        c = mortar ? 0x3e3a36 : mul(0x7e7870, 0.85 + hash2(sx, row, seed) * 0.3);
        if (!mortar && (v + 2) % 4 === 0) c = mul(c, 1.12);
      }
      // The fire box in the middle.
      if (Math.abs(du) < 0.42 && v >= 1 && v <= 9 && d < 0.6) {
        const h = hash2(u, v, seed + 3);
        c = v >= 8 ? 0x18100c : v <= 2 ? 0x2a1c14 : h < 0.3 ? 0xd85a18 : h < 0.5 ? 0xe89a38 : h < 0.75 ? 0x8a2a10 : 0x3a2214;
      }
      put(u, v, c);
    }
  }
}

function table(p: Pix, tx: number, ty: number, tw: number, th: number, seed: number): void {
  const x0 = tx * T + 6;
  const y0 = ty * T + 9;
  const w = tw * T - 12;
  const h = th * T - 18;
  // Stools, round, half under the table.
  const stool = (cx: number, cy: number): void => {
    p.oval(cx, cy, 3.6, 3.6, OUTLINE);
    p.oval(cx, cy, 2.6, 2.6, (dx, dy) => (dx + dy < -0.4 ? 0x8a6440 : 0x664628));
  };
  for (let k = 0; k < tw * 2; k++) {
    const sx = x0 + 6 + k * Math.floor((w - 12) / Math.max(1, tw * 2 - 1));
    stool(sx, y0 - 3);
    stool(sx, y0 + h + 3);
  }
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      let c: number;
      if (x < 0 || y < 0 || x === w || y === h) c = OUTLINE;
      else {
        c = 0x6e4a2c;
        if (y === 0) c = 0x8a6440;
        if (y === h - 1) c = 0x4e3420;
        if (y % 4 === 3) c = mul(c, 0.8); // boards
        if (hash2(x >> 3, y >> 2, seed) < 0.25) c = mul(c, 0.92);
      }
      p.set(x0 + x, y0 + y, c);
    }
  }
  for (let x = 0; x <= w + 1; x++) p.shade(x0 + x, y0 + h + 1, 0.6);
  // Bowls, a cup, a loaf and a candle.
  const bowl = (bx: number, by: number, fill: number): void => {
    p.oval(bx, by, 2.6, 2.2, 0x5a4636);
    p.oval(bx, by, 1.6, 1.3, fill);
  };
  bowl(x0 + 6, y0 + 5, 0xc8a060);
  bowl(x0 + w - 7, y0 + 6, 0x9a5a3a);
  p.oval(x0 + w / 2, y0 + 5, 1.3, 1.3, 0x8a8478); // cup
  p.set(x0 + w / 2, y0 + 5, 0x3a3634);
  p.oval(x0 + w / 2 - 6, y0 + h - 5, 2.8, 1.6, 0xa07a40); // bread
  p.set(x0 + w / 2 + 5, y0 + h - 5, 0xe8dcb0); // candle
  p.set(x0 + w / 2 + 5, y0 + h - 6, 0xf0c060);
}

/** Barrels, a sack and a crate in an empty corner. */
function storageCorner(p: Pix, x: number, y: number, seed: number): void {
  const barrel = (cx: number, cy: number): void => {
    p.oval(cx, cy, 4.4, 4.4, OUTLINE);
    p.oval(cx, cy, 3.5, 3.5, (dx, dy) => {
      const r = Math.hypot(dx, dy);
      if (r > 0.8) return 0x4a4642; // iron hoop
      return dx + dy < -0.3 ? 0x8a6440 : 0x6a4a2c;
    });
    p.set(cx, cy, 0x3a2a1a);
  };
  const r = hash2(x, y, seed);
  barrel(x + 6, y + 6);
  if (r < 0.6) barrel(x + 15, y + 5);
  if (r > 0.3) {
    // A grain sack.
    p.oval(x + 7, y + 16, 4, 3.4, OUTLINE);
    p.oval(x + 7, y + 16, 3.1, 2.6, (dx, dy) => (dx + dy < -0.3 ? 0xb8a478 : 0x968458));
    p.set(x + 7, y + 13, 0x5a4a30);
  }
  if (r < 0.45) chest(p, x + 13, y + 13, seed);
}

// ---------------------------------------------------------------- workshops

/** Rough stone flags with dark mortar, for the brewery's wet floor. */
function flagstoneFloor(p: Pix, w: number, h: number, seed: number): void {
  const ROW = 9;
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / ROW);
    const inRow = y % ROW;
    let x = -Math.floor(hash2(row, 3, seed) * 12);
    while (x < w) {
      const len = 9 + Math.floor(hash2(row, x, seed + 1) * 9);
      const tone = 0.82 + hash2(row, x, seed + 2) * 0.28;
      const base = hash2(row, x, seed + 3) < 0.3 ? 0x7a7266 : 0x6c665e;
      for (let u = Math.max(0, x); u < Math.min(w, x + len); u++) {
        let c = mul(base, tone);
        if (inRow === ROW - 1 || u === x) c = 0x3a3430; // mortar
        else if (inRow === 0 || u === x + 1) c = mul(c, 1.1);
        else if (hash2(u >> 1, y >> 1, seed + 4) < 0.07) c = mul(c, 0.88);
        p.set(u, y, c);
      }
      x += len;
    }
  }
}

type Put = (u: number, v: number, c: number) => void;
function putOval(put: Put, cu: number, cv: number, ru: number, rv: number, color: (dx: number, dy: number, r: number) => number): void {
  for (let v = Math.floor(cv - rv) - 1; v <= Math.ceil(cv + rv) + 1; v++) {
    for (let u = Math.floor(cu - ru) - 1; u <= Math.ceil(cu + ru) + 1; u++) {
      const dx = (u + 0.5 - cu) / ru;
      const dy = (v + 0.5 - cv) / rv;
      const r = Math.hypot(dx, dy);
      if (r <= 1) put(u, v, color(dx, dy, r));
    }
  }
}

/** A brewing vat: wooden staves, iron hoops, dark ale with foam. */
function vat(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const put = placer(p, tileX, tileY, facing, 26);
  putOval(put, 13, 11.5, 12, 11.5, (dx, dy, r) => {
    if (r > 0.92) return OUTLINE;
    if (r > 0.8) {
      const a = Math.atan2(dy, dx);
      const stave = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 18);
      const lit = dx + dy < 0 ? 1.15 : 0.85;
      return mul(stave % 2 ? 0x7a5634 : 0x6a4a2c, lit);
    }
    if (r > 0.72) return 0x4a4642; // hoop
    if (r > 0.66) return 0x2a1c12;
    const h = hash2(Math.floor(dx * 12), Math.floor(dy * 12), seed);
    if (h < 0.12 && r < 0.55) return 0xd8c8a0; // foam
    return dx + dy < -0.5 ? 0x8a5a1e : 0x5a3410;
  });
  // A paddle resting across the rim.
  for (let k = 0; k < 14; k++) put(6 + k, 5 + Math.floor(k / 3), k > 10 ? 0x8a6a44 : 0x6e5030);
}

/** A bathtub: a long oval of staves and hoops, full of steaming water, a stool and a towel beside it. */
function tub(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const put = placer(p, tileX, tileY, facing, 26);
  putOval(put, 13, 10.5, 12, 10, (dx, dy, r) => {
    if (r > 0.93) return OUTLINE;
    if (r > 0.8) {
      const a = Math.atan2(dy, dx);
      const stave = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 22);
      const lit = dx + dy < 0 ? 1.15 : 0.85;
      return mul(stave % 2 ? 0x8a6440 : 0x7a5634, lit);
    }
    if (r > 0.74) return 0x5a5650; // hoop
    if (r > 0.68) return 0x2e2a28;
    // Clear water over the pale wood, with the sheen of steam.
    const h = hash2(Math.floor(dx * 10), Math.floor(dy * 10), seed);
    if (h < 0.08 && r < 0.6) return 0xd8e4e8;
    return dx + dy < -0.6 ? 0x7aa8b8 : r < 0.45 ? 0x5a8a9c : 0x4a7a8c;
  });
  // A folded towel hung over the rim.
  for (let v = 15; v < 21; v++) for (let u = 18; u < 23; u++) put(u, v, v === 20 || u === 22 ? 0xa89c84 : (u + v) % 3 === 0 ? 0xd8ccb0 : 0xe8dcc0);
}

/** A market stall: a counter of planks with baskets of wares on it, under a striped awning on poles. */
function stall(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 30;
  const put = placer(p, tileX, tileY, facing, W);
  const stripes = [
    [0xa83a2e, 0xd8c8a0],
    [0x3e5a8a, 0xd8d0b8],
    [0x4a7a3a, 0xd8c890],
    [0xb07a2a, 0x6a3a2a],
    [0x7a3a6a, 0xd8c8b0],
  ][Math.floor(hash2(tileX, tileY, seed) * 5)];
  // Shadow cast forward by the awning.
  for (let v = 12; v < 21; v++) for (let u = 1; u < W - 1; u++) put(u, v, mul(0x7a7060, 0.7));
  // The counter: planks along the front, darker edge, legs.
  for (let v = 10; v < 16; v++) {
    for (let u = 2; u < W - 2; u++) {
      const edge = v === 15 || u === 2 || u === W - 3;
      put(u, v, edge ? OUTLINE : (v - 10) % 3 === 2 ? 0x5a3e26 : mul(0x8a6440, 0.95 + hash2(u >> 3, v, seed) * 0.1));
    }
  }
  // Baskets and crates of wares on the counter.
  const ware = [0xc8a040, 0x8a3a2e, 0x6a8a3a, 0xa87a4a, 0xd8c8a0];
  for (let k = 0; k < 4; k++) {
    const cx = 6 + k * 6;
    const col = ware[Math.floor(hash2(k, tileX + tileY, seed + 5) * ware.length)];
    putOval(put, cx, 12, 2.4, 1.8, (dx, dy, r) => (r > 0.85 ? 0x4a3a22 : hash2(Math.floor(dx * 5), Math.floor(dy * 5), seed + k) < 0.35 ? mul(col, 1.2) : dy < 0 ? col : mul(col, 0.8)));
  }
  // The awning over the back, striped, with a scalloped front edge.
  for (let v = 0; v < 9; v++) {
    for (let u = 0; u < W; u++) {
      const band = Math.floor(u / 4) % 2;
      let c = stripes[band];
      if (v === 8) c = u % 4 < 2 ? mul(c, 0.7) : -2;
      else if (v === 0 || u === 0 || u === W - 1) c = OUTLINE;
      else c = mul(c, v < 3 ? 1.1 : v > 6 ? 0.85 : 1);
      if (c !== -2) put(u, v, c);
    }
  }
  // Poles at the front corners.
  for (let v = 8; v < 17; v++) {
    put(1, v, 0x4a3420);
    put(W - 2, v, 0x4a3420);
  }
}

/** Cobbles for a market square, set in sand. */
function cobbleFloor(p: Pix, w: number, h: number, seed: number): void {
  const S = 6;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const row = Math.floor(y / S);
      const sx = x + (row % 2) * 3;
      const cx = Math.floor(sx / S);
      const u = sx % S;
      const v = y % S;
      const tone = 0.85 + hash2(cx, row, seed) * 0.25;
      let c = mul(hash2(cx, row, seed + 1) < 0.5 ? 0x8a8478 : 0x7e786a, tone);
      if (u === 0 || v === 0) c = mul(0x9a8a62, 0.8 + hash2(x, y, seed) * 0.1); // sand joints
      else if (u === 1 || v === 1) c = mul(c, 1.12);
      else if (u === S - 1 || v === S - 1) c = mul(c, 0.85);
      p.set(x, y, c);
    }
  }
}

/** Pale tiles for a bathhouse, laid square, with dark grout. */
function tileFloor(p: Pix, w: number, h: number, seed: number): void {
  const S = 8;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = Math.floor(x / S);
      const ty = Math.floor(y / S);
      const tone = 0.9 + hash2(tx, ty, seed) * 0.18;
      const base = (tx + ty) % 2 ? 0x9a948a : 0x8a9a9a;
      let c = mul(base, tone);
      if (x % S === 0 || y % S === 0) c = 0x4a4642;
      else if (x % S === 1 || y % S === 1) c = mul(c, 1.08);
      p.set(x, y, c);
    }
  }
}

/** A loom against the wall: beams, warp threads, the cloth growing on it, and a stool. */
function loom(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 28;
  const put = placer(p, tileX, tileY, facing, W);
  const cloth = [0x8a3a2e, 0x3e5a7a, 0x6a7a3a, 0x7a5a2a][Math.floor(hash2(tileX, tileY, seed) * 4)];
  for (let v = 0; v < 17; v++) {
    for (let u = 0; u < W; u++) {
      let c = -1;
      const post = u <= 2 || u >= W - 3;
      if (post) c = u === 0 || u === W - 1 ? OUTLINE : 0x5a3e26;
      else if (v <= 2 || (v >= 13 && v <= 15)) c = v === 0 || v === 15 ? OUTLINE : v === 1 || v === 13 ? 0x8a6440 : 0x6a4a2c; // beams
      else if (v >= 8 && v <= 12) {
        // Woven cloth with a stripe.
        c = (v === 10 ? mul(cloth, 1.35) : cloth);
        if ((u + v) % 2 === 0) c = mul(c, 0.9);
      } else if (u % 2 === 0) c = 0xc8bca0; // warp threads
      if (v === 16) c = post ? OUTLINE : -1;
      if (c >= 0) put(u, v, c);
    }
  }
  // The weaver's stool.
  putOval(put, W / 2, 20.5, 3.6, 3, (dx, dy, r) => (r > 0.75 ? OUTLINE : dx + dy < -0.3 ? 0x8a6440 : 0x664628));
}

/** The trading counter: planks, a pair of scales, a stack of coin and an open ledger. */
function counter(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 30;
  const D = 13;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = 0; v < D; v++) {
    for (let u = 0; u < W; u++) {
      let c: number;
      if (u === 0 || u === W - 1 || v === D - 1) c = OUTLINE;
      else {
        c = v === D - 2 ? 0x4e3420 : v % 4 === 3 ? 0x5e4028 : 0x7a5634;
        if (hash2(u >> 2, v, seed) < 0.15) c = mul(c, 0.9);
      }
      put(u, v, c);
    }
  }
  // Scales: a post and two pans.
  for (let u = 6; u <= 14; u++) put(u, 3, 0x4a4642);
  put(10, 4, 0x4a4642);
  put(10, 5, 0x4a4642);
  putOval(put, 6.5, 5, 2.2, 1.6, () => 0xb89a50);
  putOval(put, 14.5, 5, 2.2, 1.6, () => 0xb89a50);
  // Coin.
  for (const [cu, cv] of [[19, 4], [21, 5], [20, 7], [22, 3]]) {
    put(cu, cv, 0xe0c050);
    put(cu + 1, cv, 0xa88a2a);
  }
  // Ledger.
  for (let v = 3; v <= 8; v++) for (let u = 24; u <= 28; u++) put(u, v, u === 26 ? 0x8a7a60 : 0xd8ccae);
}

/** A jail cell against the wall: a straw pallet, a slop bucket, and iron bars closing it off. */
function cell(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = T;
  const D = T - WT; // from the wall to the cell's front
  const put = placer(p, tileX, tileY, facing, W);
  // Dirty straw on the floor, a darker pallet against the wall.
  for (let v = 0; v < D - 2; v++) {
    for (let u = 2; u < W - 2; u++) {
      const h = hash2(u, v, seed);
      if (v < 13 && u > 5 && u < W - 6) put(u, v, v === 12 || u === 6 || u === W - 7 ? 0x4a3a22 : h < 0.3 ? 0x8a7440 : 0xa08a50);
      else if (h < 0.08) put(u, v, 0x7a6a3a);
    }
  }
  // The bucket.
  putOval(put, W - 5, D - 6, 2.4, 2.2, (dx, dy, r) => (r > 0.7 ? OUTLINE : dx + dy < 0 ? 0x6a5a48 : 0x3a3028));
  // Bars across the front and down the sides: dark rails with lit bar-tops.
  for (let u = 0; u < W; u++) {
    const post = u % 4 === 1;
    if (post) put(u, D - 3, OUTLINE);
    put(u, D - 2, post ? 0xb8b4aa : 0x4a4642);
    put(u, D - 1, post ? 0x7a766e : OUTLINE);
  }
  for (let v = 0; v < D - 2; v++) {
    const post = v % 4 === 1;
    put(0, v, post ? 0xb8b4aa : 0x4a4642);
    put(1, v, post ? 0x7a766e : OUTLINE);
    put(W - 1, v, post ? 0xb8b4aa : 0x4a4642);
    put(W - 2, v, post ? 0x7a766e : OUTLINE);
  }
  // The cell door's lock.
  put(Math.floor(W / 2), D - 2, 0xc8a050);
  put(Math.floor(W / 2) + 1, D - 2, 0xc8a050);
}

/** A writing desk against the wall: an open book, an inkwell and a candle, with a stool. */
function desk(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 24;
  const D = 11;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = 0; v < D; v++) {
    for (let u = 0; u < W; u++) {
      let c = u === 0 || u === W - 1 || v === 0 || v === D - 1 ? OUTLINE : v === D - 2 ? 0x4a3020 : 0x6e4a2c;
      if (c !== OUTLINE && hash2(u >> 2, v, seed) < 0.12) c = mul(c, 0.9);
      put(u, v, c);
    }
  }
  // The open book: two cream pages with lines of writing.
  for (let v = 3; v < 9; v++) {
    for (let u = 7; u < 18; u++) {
      const spine = u === 12;
      const line = v > 3 && v < 8 && v % 2 === 0 && u !== 8 && u !== 16 && !spine && hash2(u, v, seed) < 0.7;
      put(u, v, u === 7 || u === 17 || v === 3 || v === 8 ? 0x5a3a22 : spine ? 0xa8987a : line ? 0x6a5a4a : 0xe8dcc0);
    }
  }
  // Inkwell and quill.
  put(3, 3, OUTLINE); put(4, 3, OUTLINE); put(3, 4, 0x1a1a2a); put(4, 4, 0x1a1a2a);
  for (let k = 0; k < 4; k++) put(4 + k, 2 - (k >> 1), 0xe8e4d8);
  // A candle.
  put(20, 3, 0xf0d080); put(20, 4, 0xe8dcc0); put(20, 5, 0xe8dcc0); put(21, 5, 0x8a7a5a);
  // The stool in front.
  for (let v = 13; v < 19; v++) for (let u = 9; u < 15; u++) put(u, v, u === 9 || u === 14 || v === 13 || v === 18 ? OUTLINE : v === 14 ? 0x9a7450 : 0x7a5634);
}

/**
 * A dining table against the wall with a stool in front: bowls of stew and bread at an eatery,
 * mugs of ale and a jug at a tavern.
 */
function diningTable(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number, tavern: boolean): void {
  const W = 24;
  const D = 12;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = 0; v < D; v++) {
    for (let u = 0; u < W; u++) {
      let c = u === 0 || u === W - 1 || v === 0 || v === D - 1 ? OUTLINE : v === D - 2 ? 0x5a3a22 : (u >> 2) % 2 ? 0x8a6440 : 0x7e5a38;
      if (c !== OUTLINE && hash2(u >> 2, v, seed) < 0.12) c = mul(c, 0.9);
      put(u, v, c);
    }
  }
  const dot = (u: number, v: number, r: number, rim: number, fill: number): void => {
    for (let dv = -r; dv <= r; dv++) for (let du = -r; du <= r; du++) {
      const d = Math.hypot(du, dv);
      if (d <= r + 0.3) put(u + du, v + dv, d > r - 0.7 ? rim : fill);
    }
  };
  if (tavern) {
    // Two mugs of ale, foam on top, and a clay jug.
    for (const u of [6, 17]) {
      dot(u, 6, 2, 0x4a2e14, 0xe8c860);
      put(u, 5, 0xf8f0d8); put(u - 1, 6, 0xf0e8d0);
      put(u + 3, 6, 0x4a2e14);
    }
    dot(12, 4, 2, 0x5a3424, 0xa8603e);
    put(12, 3, 0x3a2216);
  } else {
    // A bowl of stew, a heel of bread and a spoon.
    dot(8, 6, 3, 0x5a3a22, 0x9a5a30);
    put(7, 5, 0xc8884a); put(9, 6, 0x6a8a3a); put(8, 7, 0xd8a868);
    for (let u = 14; u < 19; u++) for (let v = 4; v < 7; v++) put(u, v, v === 4 || u === 14 || u === 18 ? 0x8a5a2a : 0xd8a868);
    for (let v = 3; v < 9; v++) put(21, v, 0xa8a39a);
  }
  // The stool in front.
  for (let v = 14; v < 20; v++) for (let u = 9; u < 15; u++) put(u, v, u === 9 || u === 14 || v === 14 || v === 19 ? OUTLINE : v === 15 ? 0x9a7450 : 0x7a5634);
}

/** A cooking pot on the fire, steaming. */
function stewPot(p: Pix, tileX: number, tileY: number, facing: Facing): void {
  const put = placer(p, tileX, tileY, facing, 26);
  putOval(put, 13, 6, 6, 5, (dx, dy, r) => (r > 0.85 ? 0x1a1a1e : r > 0.65 ? (dx + dy < 0 ? 0x6a6a72 : 0x3a3a42) : r < 0.35 ? 0xc8884a : 0x8a5a2a));
}

/** A laboratory bench: flasks, a retort over a small flame, a mortar. */
function labTable(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 28;
  const D = 12;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = 0; v < D; v++) {
    for (let u = 0; u < W; u++) {
      let c = u === 0 || u === W - 1 || v === 0 || v === D - 1 ? OUTLINE : v === D - 2 ? 0x3e3a36 : 0x6a625a;
      if (c !== OUTLINE && hash2(u >> 1, v >> 1, seed) < 0.15) c = mul(c, 0.88);
      put(u, v, c);
    }
  }
  const glass = [0x5aa87a, 0x5a8ac8, 0xd8a040, 0xa85a9a];
  for (let k = 0; k < 3; k++) {
    const c = glass[Math.floor(hash2(k, tileX * 3 + tileY, seed) * glass.length)];
    const cu = 4 + k * 5;
    putOval(put, cu, 6, 2.2, 2.2, (dx, dy, r) => (r > 0.8 ? OUTLINE : dx + dy < -0.5 ? 0xe8f0f0 : c));
    put(cu, 3, OUTLINE);
    put(cu, 2, 0xc8d8d8);
  }
  // The retort: a round flask with a long neck, over a flame.
  putOval(put, 21, 5, 2.8, 2.8, (dx, dy, r) => (r > 0.8 ? OUTLINE : dx + dy < -0.5 ? 0xf0e8d0 : 0xb86a3a));
  for (let k = 0; k < 4; k++) put(23 + (k >> 1), 3 - k, 0xa8b8b8);
  put(21, 9, 0xf0a030); put(21, 8, 0xf8d878);
}

/** A tall bookcase against the wall, its shelves packed with spines. */
function bookcase(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 26;
  const D = 8;
  const put = placer(p, tileX, tileY, facing, W);
  const spines = [0x8a3a2e, 0x3e5a7a, 0x6a7a3a, 0x7a5a2a, 0x5a3a5a, 0xa8884a, 0x2e4a3a];
  for (let v = 0; v < D; v++) {
    for (let u = 0; u < W; u++) {
      let c: number;
      if (u === 0 || u === W - 1 || v === 0 || v === D - 1) c = OUTLINE;
      else if (u === 1 || u === W - 2 || v === 1) c = 0x5a3e26;
      else {
        const col = spines[Math.floor(hash2(u, v >> 2, seed) * spines.length)];
        c = v === 4 ? 0x3a2614 : hash2(u, (v >> 2) + 7, seed) < 0.12 ? 0x2a1a10 : v === 2 || v === 5 ? mul(col, 1.2) : col;
      }
      put(u, v, c);
    }
  }
}

/** A rack of spears and shields against the watch house wall. */
function weaponRack(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 28;
  const put = placer(p, tileX, tileY, facing, W);
  // The rack: a plank on two posts.
  for (let u = 0; u < W; u++) for (let v = 0; v < 4; v++) put(u, v, v === 0 || v === 3 || u === 0 || u === W - 1 ? OUTLINE : v === 1 ? 0x8a6440 : 0x6a4a2c);
  // Spears standing in it, points up against the wall.
  for (let k = 0; k < 4; k++) {
    const u = 4 + k * 3;
    for (let v = 1; v < 14; v++) put(u, v, v < 3 ? 0xc8c8d0 : 0x7a5634);
  }
  // Two round shields leaning below.
  const colors = [0xa03a2a, 0x3e5a7a, 0x6a7a3a];
  for (let k = 0; k < 2; k++) {
    const c = colors[Math.floor(hash2(k, tileX + tileY, seed) * 3)];
    putOval(put, 19 + k * 5, 8, 3.8, 4.4, (dx, dy, r) => (r > 0.82 ? OUTLINE : r < 0.3 ? 0xb8b0a0 : dx + dy < -0.2 ? mul(c, 1.25) : c));
  }
}

/** A carpenter's bench: thick planks, a vise, a saw and a mallet, shavings below. */
function workbench(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 26;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = 0; v < 13; v++) {
    for (let u = 0; u < W; u++) {
      let c: number;
      if (u === 0 || u === W - 1 || v === 0 || v === 12) c = OUTLINE;
      else if (v >= 10) c = u < 3 || u > W - 4 ? 0x3e2a18 : 0x553a22; // front face and legs
      else {
        c = v % 3 === 0 ? 0x6a4a2c : 0xa47c4e;
        if (hash2(u >> 2, v, seed) < 0.2) c = mul(c, 0.9);
      }
      put(u, v, c);
    }
  }
  // The vise on the right end.
  for (let v = 7; v < 14; v++) for (let u = W - 7; u < W - 2; u++) put(u, v, v === 13 || u === W - 7 ? OUTLINE : 0x4a4642);
  // A saw lying on the top.
  for (let k = 0; k < 11; k++) {
    put(3 + k, 3, 0xb8b4a8);
    put(3 + k, 4, k % 2 ? 0x8a8478 : 0xb8b4a8);
  }
  for (let k = 0; k < 3; k++) put(14 + k, 3 + (k > 1 ? 1 : 0), 0x7a4a24);
  // A mallet.
  for (let k = 0; k < 6; k++) put(16 + k, 7, 0x8a6440);
  for (let v = 5; v < 10; v++) for (let u = 13; u < 16; u++) put(u, v, u === 13 || v === 5 || v === 9 ? OUTLINE : 0x9a7048);
  // Shavings on the floor in front.
  for (let k = 0; k < 14; k++) {
    const u = Math.floor(hash2(k, 1, seed) * (W - 4)) + 2;
    const v = 14 + Math.floor(hash2(k, 2, seed) * 5);
    put(u, v, hash2(k, 3, seed) < 0.5 ? 0xd8b878 : 0xc09a5a);
  }
}

/** A stone tanning pit with brown liquor, and a hide stretched on a frame above it. */
function tanningVat(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 26;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = 0; v < 18; v++) {
    for (let u = 0; u < W; u++) {
      let c: number;
      const edge = u === 0 || u === W - 1 || v === 0 || v === 17;
      const rim = u < 3 || u > W - 4 || v < 3 || v > 14;
      if (edge) c = OUTLINE;
      else if (rim) c = mul(0x7a746a, 0.85 + hash2(u >> 2, v >> 2, seed) * 0.3);
      else {
        c = (u + v) % 5 === 0 ? 0x6a4420 : 0x4a2e14;
        if (hash2(u, v, seed + 7) < 0.06) c = 0x8a6a3a;
      }
      put(u, v, c);
    }
  }
  // A hide hung on a frame across the back of the pit.
  for (let u = 2; u < W - 2; u++) put(u, 2, 0x5a3e26);
  for (let v = 3; v < 9; v++) {
    for (let u = 6; u < W - 6; u++) {
      const ragged = (u === 6 || u === W - 7) && v % 2 === 0;
      if (!ragged) put(u, v, v === 8 ? 0x7a5432 : (u + v) % 4 === 0 ? 0xb08458 : 0xc8986a);
    }
  }
}

/** An anvil on a stump, with a hammer and a quenching bucket. */
function anvil(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 26;
  const put = placer(p, tileX, tileY, facing, W);
  // The stump.
  putOval(put, 11, 11, 7, 6, (_dx, _dy, r) => (r > 0.85 ? OUTLINE : r > 0.65 ? 0x5a3e26 : Math.floor(r * 6) % 2 ? 0x9a7650 : 0x86643e));
  // The anvil: a waisted block with a horn.
  for (let v = 6; v < 15; v++) {
    for (let u = 3; u < 20; u++) {
      const waist = v > 8 && v < 12 && (u < 8 || u > 15);
      const horn = u < 7 && (v < 9 || v > 11);
      if (waist || horn) continue;
      const edge = u === 3 || u === 19 || v === 6 || v === 14 || (u === 7 && (v < 9 || v > 11)) || (u === 8 && v > 8 && v < 12) || (u === 15 && v > 8 && v < 12);
      put(u, v, edge ? OUTLINE : v < 9 ? 0x8a8a90 : 0x4a4a52);
    }
  }
  for (let u = 9; u < 18; u++) put(u, 7, 0xb8bcc4); // the lit face
  // A bucket of water.
  putOval(put, 22, 17, 3.5, 3.5, (dx, dy, r) => (r > 0.8 ? OUTLINE : r > 0.62 ? 0x6a4a2c : hash2(Math.floor(dx * 5), Math.floor(dy * 5), seed) < 0.2 ? 0x6a8aa8 : 0x3a5a78));
}

/** A low table for moulding bricks, with rows of them drying alongside. */
function brickMould(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const W = 26;
  const put = placer(p, tileX, tileY, facing, W);
  for (let v = 0; v < 9; v++) for (let u = 0; u < W; u++) put(u, v, u === 0 || u === W - 1 || v === 0 || v === 8 ? OUTLINE : v === 7 ? 0x553a22 : 0x8a6440);
  // A lump of wet clay and the wooden mould.
  putOval(put, 7, 4, 4, 2.5, (dx, dy, r) => (r > 0.85 ? 0x4a3020 : dx + dy < 0 ? 0xa86a48 : 0x8a5438));
  for (let v = 2; v < 7; v++) for (let u = 14; u < 22; u++) put(u, v, u === 14 || u === 21 || v === 2 || v === 6 ? 0x3e2a18 : 0x9a5a3a);
  // Bricks drying in rows in front.
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 5; k++) {
      const u0 = 1 + k * 5;
      const v0 = 11 + row * 4;
      const c = hash2(k, row, seed) < 0.5 ? 0xa8603e : 0x9a5434;
      for (let v = 0; v < 3; v++) for (let u = 0; u < 4; u++) put(u0 + u, v0 + v, v === 2 || u === 3 ? mul(c, 0.7) : c);
    }
  }
}

/** The smith's forge on the hearth: glowing coals and a pair of bellows. */
function forge(p: Pix, tileX: number, tileY: number, facing: Facing): void {
  const put = placer(p, tileX, tileY, facing, 26);
  putOval(put, 13, 5, 6, 3.5, (dx, dy, r) => (r > 0.8 ? 0x2a1c14 : r < 0.4 ? 0xffd070 : (dx * 7 + dy * 3) % 2 > 0 ? 0xe86a18 : 0xb83a10));
  for (let v = 10; v < 16; v++) for (let u = 19; u < 26; u++) put(u, v, u === 19 || u === 25 || v === 10 || v === 15 ? OUTLINE : v % 2 ? 0x6a4a2c : 0x5a3a20);
}

/** A domed brick kiln built over the hearth. */
function kilnDome(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const put = placer(p, tileX, tileY, facing, 26);
  putOval(put, 13, 7, 12, 8.5, (dx, dy, r) => {
    if (r > 0.9) return OUTLINE;
    const row = Math.floor((dy + 1) * 6);
    const col = Math.floor((dx + 1) * 6 + (row % 2) * 0.5);
    const mortar = Math.floor((dy + 1) * 24) % 4 === 0;
    let c = mortar ? 0x4a3026 : mul(0xa05a3a, 0.8 + hash2(col, row, seed) * 0.35);
    if (dx + dy < -0.6 && !mortar) c = mul(c, 1.15);
    return c;
  });
  // The fire mouth, glowing.
  for (let v = 9; v < 15; v++) for (let u = 10; u < 17; u++) put(u, v, v === 9 || u === 10 || u === 16 ? OUTLINE : v > 12 ? 0x2a1c14 : hash2(u, v, seed) < 0.5 ? 0xe8822a : 0xb8401a);
}

/** Sawn planks and logs stacked in a corner. */
function lumber(p: Pix, x: number, y: number, seed: number): void {
  for (let k = 0; k < 4; k++) {
    for (let v = 0; v < 3; v++) for (let u = 0; u < 14; u++) p.set(x + u, y + k * 3 + v, u === 0 || u === 13 || v === 2 ? OUTLINE : mul(0xb08a5c, 0.85 + hash2(k, u >> 3, seed) * 0.3));
  }
}

/** Finished bricks in a stack. */
function brickStack(p: Pix, x: number, y: number, seed: number): void {
  for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 3; k++) {
      const c = hash2(k, r, seed) < 0.5 ? 0xa8603e : 0x8e4e30;
      for (let v = 0; v < 3; v++) for (let u = 0; u < 4; u++) p.set(x + k * 5 + u + (r % 2) * 2, y + r * 3 + v, v === 2 || u === 3 ? OUTLINE : c);
    }
  }
}

/** Packed sand for a training yard, scuffed by feet. */
function sandFloor(p: Pix, w: number, h: number, seed: number): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = mul(0xb09a6a, 0.9 + hash2(x >> 2, y >> 2, seed) * 0.12 + hash2(x, y, seed + 1) * 0.06);
      if (hash2(x >> 1, y >> 1, seed + 2) < 0.04) c = mul(c, 0.82); // scuffs
      if (hash2(x, y, seed + 3) < 0.01) c = 0x8a7a5a; // pebbles
      p.set(x, y, c);
    }
  }
}

/** Close-cropped turf for a graveyard, with a few daisies. */
function turfFloor(p: Pix, w: number, h: number, seed: number): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = mul(0x5a7a3a, 0.88 + hash2(x >> 2, y >> 2, seed) * 0.14 + hash2(x, y, seed + 1) * 0.08);
      if (hash2(x, y, seed + 2) < 0.006) c = 0xe8e4d0;
      p.set(x, y, c);
    }
  }
}

/** A grave plot: a long low bed of turned earth, edged in turf. */
function gravePlot(p: Pix, tileX: number, tileY: number, seed: number): void {
  const x0 = tileX * T + 3;
  const y0 = tileY * T + 4;
  const w = T - 6;
  const h = T - 5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      let c = edge ? 0x3e5a2a : mul(0x5a4632, 0.9 + hash2(x >> 1, y >> 1, seed) * 0.2);
      if (!edge && y < 2) c = mul(c, 1.15);
      p.set(x0 + x, y0 + y, c);
    }
  }
}

/** A straw man on a post for sword drill. */
function trainingDummy(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const put = placer(p, tileX, tileY, facing, 20);
  // The shadow, then the post, the arms and the stuffed body.
  for (let v = 4; v < 18; v++) for (let u = 2; u < 18; u++) if (((u - 10) / 8) ** 2 + ((v - 12) / 6) ** 2 < 1) put(u, v + 2, mul(0x8a7a5a, 0.75));
  for (let v = 2; v < 18; v++) put(10, v, 0x5a3e26);
  for (let u = 1; u < 19; u++) {
    put(u, 7, u === 1 || u === 18 ? OUTLINE : 0x6a4a2c);
    put(u, 8, OUTLINE);
  }
  putOval(put, 10, 11, 4.5, 5, (dx, dy, r) => (r > 0.82 ? 0x6a5420 : hash2(Math.floor(dx * 6), Math.floor(dy * 6), seed) < 0.3 ? 0xd8c070 : dy < -0.2 ? 0xc8b060 : 0xa88a3a));
  putOval(put, 10, 4, 2.8, 2.6, (_dx, dy, r) => (r > 0.8 ? 0x4a3a2a : dy < 0 ? 0xc8b890 : 0xa89878));
  for (let u = 8; u < 13; u++) put(u, 12, 0x7a4a2a); // a rope belt
}

/** A straw butt with a painted target, for archers. */
function archeryTarget(p: Pix, tileX: number, tileY: number, facing: Facing, seed: number): void {
  const put = placer(p, tileX, tileY, facing, 22);
  for (let v = 12; v < 18; v++) for (let u = 3; u < 19; u++) if (u === 5 || u === 16) put(u, v, 0x5a3e26);
  putOval(put, 11, 9, 9, 8, (dx, dy, r) => {
    if (r > 0.9) return 0x6a5420;
    if (r > 0.78) return hash2(Math.floor(dx * 9), Math.floor(dy * 9), seed) < 0.4 ? 0xd8c070 : 0xb89a48;
    if (r > 0.6) return 0xe8e0d0;
    if (r > 0.42) return 0x2a2a2a;
    if (r > 0.25) return 0x3a6ab0;
    if (r > 0.12) return 0xc83a2a;
    return 0xf0c040;
  });
  // A couple of arrows stuck in it.
  for (let k = 0; k < 2; k++) {
    const u0 = 7 + Math.floor(hash2(k, 1, seed) * 8);
    const v0 = 6 + Math.floor(hash2(k, 2, seed) * 6);
    put(u0, v0, 0x8a6038);
    put(u0 + 1, v0 + 1, 0xe8e0d0);
  }
}

/** A copper brewing kettle over the hearth's fire. */
function kettle(p: Pix, tileX: number, tileY: number, facing: Facing): void {
  const put = placer(p, tileX, tileY, facing, 26);
  putOval(put, 13, 6, 6.5, 5.5, (dx, dy, r) => (r > 0.85 ? 0x3a2216 : r > 0.65 ? (dx + dy < 0 ? 0xd89058 : 0x9a5a30) : dx + dy < -0.4 ? 0x6a3a1a : 0x4a2810));
}

/** Wool waiting to be spun, and finished bolts of cloth. */
function woolPile(p: Pix, x: number, y: number, seed: number): void {
  p.oval(x + 7, y + 8, 6, 5, OUTLINE);
  p.oval(x + 7, y + 8, 5, 4, (dx, dy) => (hash2(Math.floor(dx * 6), Math.floor(dy * 6), seed) < 0.3 ? 0xb8b0a0 : 0xe0d8c8));
  for (let k = 0; k < 3; k++) {
    const c = [0x8a3a2e, 0x3e5a7a, 0x7a6a3a][(k + Math.floor(hash2(x, y, seed) * 3)) % 3];
    for (let u = 0; u < 11; u++) {
      p.set(x + 3 + u, y + 15 + k * 3, u === 0 || u === 10 ? OUTLINE : mul(c, u === 1 ? 1.2 : 1));
      p.set(x + 3 + u, y + 16 + k * 3, u === 0 || u === 10 ? OUTLINE : mul(c, 0.75));
    }
  }
}

/** Crates, sacks and a barrel: trade goods by the walls. */
function crates(p: Pix, x: number, y: number, seed: number): void {
  const crate = (cx: number, cy: number): void => {
    for (let yy = 0; yy < 9; yy++) {
      for (let xx = 0; xx < 9; xx++) {
        let c = xx === 0 || yy === 0 || xx === 8 || yy === 8 ? OUTLINE : (xx + yy) % 7 === 0 || xx === yy ? 0x5a4026 : 0x8a6a40;
        if (yy === 1) c = mul(c, 1.12);
        p.set(cx + xx, cy + yy, c);
      }
    }
  };
  crate(x + 1, y + 1);
  if (hash2(x, y, seed) < 0.7) crate(x + 11, y + 2);
  storageCorner(p, x + 1, y + 10, seed + 3);
}

// ---------------------------------------------------------------- walls

export interface WallSeg extends Rect {}

/** Wall pieces of a house or a pen's fence in world pixels, leaving a gap at the door. */
/** Doors as a list, from either a plan's doors or a single door and the building's rotation. */
type DoorLike = { x: number; y: number; rot?: Rotation };
function doorList(door: DoorLike | DoorLike[], rot: Rotation): Array<{ x: number; y: number; rot: Rotation }> {
  return (Array.isArray(door) ? door : [door]).map((d) => ({ x: d.x, y: d.y, rot: d.rot ?? rot }));
}

export function wallSegments(r: Rect, door: DoorLike | DoorLike[], rot: Rotation, thick = WALL_T): WallSeg[] {
  const X = r.x * TILE;
  const Y = r.y * TILE;
  const W = r.w * TILE;
  const H = r.h * TILE;
  const t = thick;
  const doors = doorList(door, rot);
  const segs: WallSeg[] = [];
  // Gaps along one wall, in world pixels along it.
  const gaps = (side: Rotation): Array<[number, number]> =>
    doors
      .filter((d) => d.rot === side)
      .map((d) => {
        const a = (side === 0 || side === 2 ? d.x : d.y) * TILE + 3;
        return [a, a + TILE - 6] as [number, number];
      })
      .sort((p, q) => p[0] - q[0]);
  const run = (from: number, to: number, side: Rotation, make: (a: number, b: number) => void): void => {
    let at = from;
    for (const [a, b] of gaps(side)) {
      make(at, a);
      at = b;
    }
    make(at, to);
  };
  run(X, X + W, 2, (a, b) => segs.push({ x: a, y: Y, w: b - a, h: t }));
  run(X, X + W, 0, (a, b) => segs.push({ x: a, y: Y + H - t, w: b - a, h: t }));
  run(Y + t, Y + H - t, 1, (a, b) => segs.push({ x: X, y: a, w: t, h: b - a }));
  run(Y + t, Y + H - t, 3, (a, b) => segs.push({ x: X + W - t, y: a, w: t, h: b - a }));
  return segs.filter((q) => q.w > 0 && q.h > 0);
}

/** A low fence of posts and two rails around a yard, with gaps for the gates. */
function drawFence(p: Pix, r: Rect, segs: WallSeg[]): void {
  const X = r.x * TILE;
  const Y = r.y * TILE;
  for (const s of segs) {
    const horiz = s.w >= s.h;
    const sx = (s.x - X) * ART_SCALE;
    const sy = (s.y - Y) * ART_SCALE;
    const len = (horiz ? s.w : s.h) * ART_SCALE;
    for (let k = 0; k < len; k++) {
      const post = k % 10 < 2 || k === len - 1 || k === len - 2;
      for (let v = 0; v < WT; v++) {
        let c = -1;
        if (post) c = v === 0 || v === WT - 1 ? OUTLINE : v === 1 ? 0x8a6440 : 0x5a3e26;
        else if (v === 2 || v === 4) c = 0x7a5634;
        else if (v === 3) c = 0x4a3420;
        if (c < 0) continue;
        if (horiz) p.set(sx + k, sy + v, c);
        else p.set(sx + v, sy + k, c);
      }
    }
  }
}

function drawWalls(p: Pix, r: Rect, lay: HouseLayout, rot: Rotation, seed: number, kind = 'house', material = 0): void {
  const doors = doorList((lay as Partial<RoomPlan>).doors ?? lay.door, rot);
  const segs = wallSegments(r, doors, rot);
  // Jails are walled in stone, rebuilt rooms in stone or brick; everything else in logs.
  const brick = material >= 2;
  const stone = !brick && (kind === 'jail' || material === 1);
  if (kind === 'training' || kind === 'market' || kind === 'grave') {
    drawFence(p, r, segs);
    return;
  }
  const X = r.x * TILE;
  const Y = r.y * TILE;
  for (const s of segs) {
    const horiz = s.w >= s.h;
    const sx = (s.x - X) * ART_SCALE;
    const sy = (s.y - Y) * ART_SCALE;
    const sw = s.w * ART_SCALE;
    const sh = s.h * ART_SCALE;
    for (let yy = 0; yy < sh; yy++) {
      for (let xx = 0; xx < sw; xx++) {
        const u = horiz ? sx + xx : sy + yy; // along the wall
        const v = horiz ? yy : xx; // across, 0..WT-1
        // Wall top seen from above: dark edges, a log cap lit from the top-left.
        let c: number;
        if (v === 0 || v === WT - 1) c = OUTLINE;
        else c = (brick ? [0, 0xb8704c, 0xa0603e, 0x8e5234, 0x8e5234, 0x7a4630, 0x5e3424] : stone ? [0, 0x9a958a, 0x858075, 0x76726a, 0x76726a, 0x66625c, 0x524e48] : [0, 0x8e6c48, 0x7a5a3a, 0x6c4e32, 0x6c4e32, 0x5c422a, 0x4a3420])[v];
        if (brick && v > 0 && v < WT - 1) {
          // Small bricks in courses, the joints staggered.
          const row = v > 3 ? 1 : 0;
          const uu = u + row * 4;
          if (v === 3 || uu % 8 === 0) c = 0x4a3a32;
          else c = mul(c, 0.88 + hash2(Math.floor(uu / 8), row, seed) * 0.24);
        } else if (stone && v > 0 && v < WT - 1) {
          // Courses of stone blocks.
          const block = Math.floor((u + (v > 3 ? 6 : 0)) / 12);
          if ((u + (v > 3 ? 6 : 0)) % 12 === 0) c = 0x3a3632;
          else c = mul(c, 0.9 + hash2(block, v > 3 ? 1 : 0, seed) * 0.2);
        } else if (v > 0 && v < WT - 1) {
          if (hash2(u >> 1, v, seed) < 0.1) c = mul(c, 0.88);
          if (u % T === 0 || u % T === T - 1) c = mul(c, 0.6); // joints between logs
          if (hash2(Math.floor(u / 9), v >> 1, seed + 1) < 0.04) c = 0x3a2818; // knot
        }
        p.set(sx + xx, sy + yy, c);
      }
    }
    // Windows: shutters and a pane every few tiles in long walls.
    const len = horiz ? sw : sh;
    if (len >= T * 3) {
      for (let k = Math.floor(T * 1.5); k < len - T; k += T * 3) {
        for (let d = -5; d <= 5; d++) {
          for (let v = 2; v <= 5; v++) {
            const c = Math.abs(d) === 5 ? 0x3a2818 : d === 0 ? 0x4a3420 : v <= 3 ? 0x8aa0a8 : 0x5a7080;
            if (horiz) p.set(sx + k + d, sy + v, c);
            else p.set(sx + v, sy + k + d, c);
          }
        }
      }
    }
  }
  // Stone posts at the corners and beside the door.
  const post = (px: number, py: number): void => {
    const s = WT + 2;
    for (let yy = 0; yy < s; yy++) {
      for (let xx = 0; xx < s; xx++) {
        let c = mul(0x7a766e, 0.9 + hash2(xx >> 1, yy >> 1, seed + px) * 0.2);
        if (yy === 1 || xx === 1) c = 0x9a958a;
        if (yy === 0 || xx === 0 || yy === s - 1 || xx === s - 1) c = OUTLINE;
        p.set(px + xx, py + yy, c);
      }
    }
  };
  const W = r.w * T;
  const H = r.h * T;
  post(0, 0);
  post(W - WT - 2, 0);
  post(0, H - WT - 2);
  post(W - WT - 2, H - WT - 2);
  // Doors: posts either side, a stone threshold, and the door swung open inward.
  const doorWood = (k: number, t: number): number => (t === 0 || t === 3 ? OUTLINE : k % 5 === 4 ? 0x4a3420 : 0x7e5a38);
  for (const d of doors) {
    const gx = (d.x - r.x) * T;
    const gy = (d.y - r.y) * T;
    if (d.rot === 0 || d.rot === 2) {
      const wy = d.rot === 0 ? H - WT : 0;
      post(gx + 4, wy - 1);
      post(gx + T - WT - 6, wy - 1);
      for (let xx = 10; xx < T - 10; xx++) for (let v = 0; v < WT; v++) p.set(gx + xx, wy + v, v === 0 || v === WT - 1 ? 0x4a4642 : 0x7a766e);
      const dir = d.rot === 0 ? -1 : 1;
      const base = d.rot === 0 ? wy - 1 : wy + WT;
      for (let k = 0; k < 14; k++) for (let t = 0; t < 4; t++) p.set(gx + 10 + t, base + dir * k, doorWood(k, t));
    } else {
      const wx = d.rot === 1 ? 0 : W - WT;
      post(wx - 1, gy + 4);
      post(wx - 1, gy + T - WT - 6);
      for (let yy = 10; yy < T - 10; yy++) for (let v = 0; v < WT; v++) p.set(wx + v, gy + yy, v === 0 || v === WT - 1 ? 0x4a4642 : 0x7a766e);
      const dir = d.rot === 1 ? 1 : -1;
      const base = d.rot === 1 ? wx + WT : wx - 1;
      for (let k = 0; k < 14; k++) for (let t = 0; t < 4; t++) p.set(base + dir * k, gy + 10 + t, doorWood(k, t));
    }
  }
}

// ---------------------------------------------------------------- furniture

function shadeOval(p: Pix, cx: number, cy: number, rx: number, ry: number, k: number): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) p.shade(x, y, k);
  }
}

/** A tall cupboard against the wall: two doors, iron handles, a crock on top. */
function cupboard(p: Pix, tx: number, ty: number, facing: Facing, seed: number): void {
  const W = 22;
  const D = 10;
  const put = placer(p, tx, ty, facing, W);
  for (let v = 0; v < D; v++) {
    for (let u = 0; u < W; u++) {
      let c = u === 0 || u === W - 1 || v === D - 1 ? OUTLINE : v < 3 ? 0x8a6440 : 0x6e4e30;
      if (u === W / 2 && v >= 3) c = 0x3a2818;
      if ((u === W / 2 - 2 || u === W / 2 + 1) && v === 6) c = 0x4a4642;
      if (hash2(u >> 2, v, seed) < 0.08 && c !== OUTLINE) c = mul(c, 0.9);
      put(u, v, c);
    }
  }
  putOval(put, 6, 2, 2, 1.4, () => 0xa86a3a);
}

/** A simple stool-chair: seat and back. */
function chair(p: Pix, tx: number, ty: number, seed: number): void {
  const x0 = tx * T + 11;
  const y0 = ty * T + 11;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      const edge = x === 0 || y === 0 || x === 9 || y === 9;
      p.set(x0 + x, y0 + y, edge ? OUTLINE : y < 3 ? 0x5a3e26 : hash2(x, y, seed) < 0.1 ? 0x6a4a2c : 0x8a6440);
    }
  }
  for (let k = 1; k <= 10; k++) p.shade(x0 + k, y0 + 10, 0.6);
}

/** A potted plant: a clay pot and a leafy crown. */
function plant(p: Pix, tx: number, ty: number, lx: number, ly: number, rw: number, rh: number, seed: number): void {
  const cx = tx * T + (lx === 0 ? WT + 9 : lx === rw - 1 ? T - WT - 9 : T / 2);
  const cy = ty * T + (ly === 0 ? WT + 9 : ly === rh - 1 ? T - WT - 9 : T / 2);
  shadeOval(p, cx + 1, cy + 2, 6.5, 5.5, 0.6);
  p.oval(cx, cy, 5, 5, OUTLINE);
  p.oval(cx, cy, 4, 4, (dx, dy) => (dx + dy < -0.3 ? 0xc07a48 : 0x9a5a30));
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + hash2(tx, ty, seed) * 3;
    const lx2 = cx + Math.cos(a) * 4.5;
    const ly2 = cy + Math.sin(a) * 4.5 - 1;
    p.oval(lx2, ly2, 3.2, 2.4, (dx, dy) => (dx + dy < -0.2 ? 0x7aa84a : 0x4a7a32));
  }
  p.oval(cx, cy - 1, 2.6, 2.6, 0x8ac05a);
}

/** A woven hanging on the wall: a band of patterned cloth with a fringe. */
function tapestry(p: Pix, tx: number, ty: number, facing: Facing, seed: number): void {
  const W = 22;
  const put = placer(p, tx, ty, facing, W);
  const base = [0x8a3a2e, 0x3e5a7a, 0x6a5a2a, 0x5a3a6a][Math.floor(hash2(tx, ty, seed) * 4)];
  for (let v = 0; v < 6; v++) {
    for (let u = 0; u < W; u++) {
      let c = v === 0 ? 0x5a3e26 : (u + v) % 6 === 0 || (u - v + 12) % 6 === 0 ? 0xd8b860 : v === 2 || v === 4 ? mul(base, 1.25) : base;
      if (v === 5) c = u % 2 ? 0xc8b890 : -1;
      if (c >= 0) put(u, v, c);
    }
  }
}

/** A candle stand: an iron dish with three lit candles. */
function candles(p: Pix, tx: number, ty: number): void {
  const cx = tx * T + T / 2;
  const cy = ty * T + T / 2;
  shadeOval(p, cx + 1, cy + 2, 5, 4, 0.65);
  p.oval(cx, cy, 4.5, 4.5, OUTLINE);
  p.oval(cx, cy, 3.5, 3.5, 0x4a4642);
  for (const [dx, dy] of [[-2, -1], [2, -1], [0, 2]]) {
    p.set(cx + dx, cy + dy, 0xe8e0c8);
    p.set(cx + dx, cy + dy - 1, 0xffd070);
  }
}

/** A work table in the middle of a workshop, with tools and scraps on it. */
function worktable(p: Pix, tx: number, ty: number, seed: number): void {
  const x0 = tx * T + 3;
  const y0 = ty * T + 7;
  const w = T - 6;
  const h = 17;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      p.set(x0 + x, y0 + y, edge ? OUTLINE : y % 5 === 4 ? 0x5e4028 : hash2(x >> 2, y, seed) < 0.12 ? 0x6e4e30 : 0x8a6440);
    }
  }
  for (let k = 1; k <= w; k++) p.shade(x0 + k, y0 + h, 0.6);
  for (let k = 0; k < 7; k++) p.set(x0 + 4 + k, y0 + 5, 0x9a9aa2); // a blade
  p.set(x0 + 11, y0 + 5, 0x5a3e26);
  p.oval(x0 + 18, y0 + 9, 2.5, 2, 0xd8ccae);
}

/** Two barrels against a wall. */
function barrels(p: Pix, tx: number, ty: number, facing: Facing): void {
  const put = placer(p, tx, ty, facing, 24);
  for (const cu of [6, 17]) {
    putOval(put, cu, 6, 5.5, 5.5, (dx, dy, r) => (r > 0.85 ? OUTLINE : r > 0.7 ? 0x4a4642 : dx + dy < -0.3 ? 0x9a7048 : 0x6e4e30));
  }
}

/** A long bench. */
function bench(p: Pix, tx: number, ty: number): void {
  const x0 = tx * T + 2;
  const y0 = ty * T + 4;
  for (let y = 0; y < 7; y++) for (let x = 0; x < T - 4; x++) p.set(x0 + x, y0 + y, x === 0 || y === 0 || x === T - 5 || y === 6 ? OUTLINE : y < 3 ? 0x8a6440 : 0x6e4e30);
  for (let k = 1; k <= T - 4; k++) p.shade(x0 + k, y0 + 7, 0.6);
}

/** Storehouse shelving: a dark frame with three boards; goods are drawn on top. */
function shelf(p: Pix, tx: number, ty: number, seed: number): void {
  const x0 = tx * T + 2;
  const y0 = ty * T + 1;
  const w = T - 4;
  const h = T - 4;
  const face = 7;
  // A shadow on the floor below and to the right.
  for (let y = 2; y < h + 3; y++) for (let x = 3; x < w + 3; x++) p.shade(x0 + x, y0 + y, 0.6);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const edge = x === 0 || x === w - 1 || y === 0 || y === h - 1;
      let c: number;
      if (edge) c = OUTLINE;
      else if (y >= h - face) {
        // The front of the rack: two shelves between dark posts.
        const fy = y - (h - face);
        const post = x < 3 || x >= w - 3;
        c = post ? 0x3e2a18 : fy === 3 ? 0x2e1e10 : fy < 3 ? 0x6a4a2c : 0x553a22;
      } else {
        // The top boards, lit from above, with dark seams.
        c = y % 6 === 0 ? 0x4a3420 : y % 6 === 1 ? 0xb08a5c : 0x96704a;
        if (hash2(x >> 3, y >> 1, seed) < 0.15) c = mul(c, 0.9);
      }
      p.set(x0 + x, y0 + y, c);
    }
  }
}

/** Floor with furniture, and walls on their own layer (above shadows), for one room. */
export function houseTextures(r: Rect, lay: HouseLayout, rot: Rotation, seed: number, kind = 'house', material = 0): { floor: Texture; walls: Texture } {
  const plan = lay as Partial<RoomPlan>;
  const W = r.w * T;
  const H = r.h * T;
  const floor = new Pix(W, H);
  if (kind === 'training') sandFloor(floor, W, H, seed);
  else if (kind === 'grave') turfFloor(floor, W, H, seed);
  else if (kind === 'hospital') tileFloor(floor, W, H, seed + 3);
  else if (kind === 'bath') tileFloor(floor, W, H, seed);
  else if (kind === 'market') cobbleFloor(floor, W, H, seed);
  else if (kind === 'eatery') tileFloor(floor, W, H, seed);
  else if (kind === 'brewery' || kind === 'jail' || kind === 'store' || kind === 'lab' || kind === 'smithy' || kind === 'kiln' || kind === 'tannery') flagstoneFloor(floor, W, H, seed);
  else plankFloor(floor, W, H, rot === 1 || rot === 3, seed);
  // The walls throw a soft shadow onto the floor along their inner side (a fence hardly does).
  if (kind !== 'training' && kind !== 'market' && kind !== 'grave') for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const e = Math.min(x, y, W - 1 - x, H - 1 - y) - WT;
      if (e < 6) floor.shade(x, y, 0.58 + Math.max(0, e) * 0.07);
    }
  }
  const local = (tx: number, ty: number): [number, number] => [tx - r.x, ty - r.y];
  const fine = plan.furnish ?? 0;
  if (lay.table) {
    const [tx, ty] = local(lay.table.x, lay.table.y);
    rug(floor, tx * T - 2, ty * T + 1, lay.table.w * T + 4, lay.table.h * T - 2, seed);
    table(floor, tx, ty, lay.table.w, lay.table.h, seed);
  }
  if (lay.hearth) {
    const [hx, hy] = local(lay.hearth.x, lay.hearth.y);
    hearth(floor, hx, hy, lay.hearth.facing, seed);
    if (kind === 'brewery') kettle(floor, hx, hy, lay.hearth.facing);
    else if (kind === 'smithy') forge(floor, hx, hy, lay.hearth.facing);
    else if (kind === 'kiln') kilnDome(floor, hx, hy, lay.hearth.facing, seed);
    else if (kind === 'bath') kettle(floor, hx, hy, lay.hearth.facing);
    else if (kind === 'eatery') stewPot(floor, hx, hy, lay.hearth.facing);
  }
  for (const st of lay.stations ?? []) {
    const [sx, sy] = local(st.x, st.y);
    if (kind === 'brewery') vat(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'weaver') loom(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'jail') cell(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'watch') weaponRack(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'library') desk(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'lab') labTable(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'barracks') weaponRack(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'training') ((sx + sy) % 3 === 2 ? archeryTarget : trainingDummy)(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'carpenter') workbench(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'tannery') tanningVat(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'smithy') anvil(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'kiln') brickMould(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'bath') tub(floor, sx, sy, st.facing, seed + sx * 3 + sy);
    else if (kind === 'grave') gravePlot(floor, sx, sy, seed + sx * 3 + sy);
    else if (kind === 'hospital') bed(floor, sx, sy, st.facing, 0xe8e4d8, seed + sx * 3 + sy, 2);
    else if (kind === 'eatery' || kind === 'tavern') diningTable(floor, sx, sy, st.facing, seed + sx * 3 + sy, kind === 'tavern');
    else if (kind === 'market') stall(floor, sx, sy, st.facing, seed + sx * 7 + sy * 3);
    else counter(floor, sx, sy, st.facing, seed);
  }
  for (const q of plan.shelves ?? []) {
    const [sx, sy] = local(q.x, q.y);
    shelf(floor, sx, sy, seed + sx * 5 + sy);
  }
  if (kind === 'trade' && r.w * r.h >= 12) {
    // A worn rug where customers stand.
    const d = local(lay.door.x, lay.door.y);
    const cx = Math.max(1, Math.min(r.w - 2, d[0]));
    const cy = Math.max(1, Math.min(r.h - 2, d[1]));
    rug(floor, cx * T - 6, cy * T - 2, T + 12, T - 6, seed + 1);
  }
  // Fine rooms get a rug down the middle of the floor.
  if (fine >= 2 && !lay.table && r.w >= 4 && r.h >= 4 && kind !== 'store') rug(floor, T + 4, T + 4, W - 2 * T - 8, H - 2 * T - 8, seed + 2);
  lay.beds.forEach((b, k) => {
    const [bx, by] = local(Math.floor(b.x), Math.floor(b.y));
    bed(floor, bx, by, b.facing, BLANKETS[Math.floor(hash2(k, seed, 5) * BLANKETS.length)], seed + k, b.tier ?? 2);
  });
  for (const f of plan.furniture ?? ([] as Furn[])) {
    const [fx, fy] = local(f.x, f.y);
    const fs = seed + fx * 7 + fy * 3;
    switch (f.kind) {
      case 'storage': {
        const ox = fx * T + (fx === 0 ? WT + 1 : fx === r.w - 1 ? T - WT - 15 : 9);
        const oy = fy * T + (fy === 0 ? WT + 1 : fy === r.h - 1 ? T - WT - 15 : 9);
        if (kind === 'weaver') woolPile(floor, ox, oy, fs);
        else if (kind === 'carpenter') lumber(floor, ox, oy, fs);
        else if (kind === 'kiln') brickStack(floor, ox, oy, fs);
        else if (kind === 'trade') crates(floor, ox - (fx ? 3 : 0), oy - (fy ? 6 : 0), fs);
        else storageCorner(floor, ox, oy, fs);
        break;
      }
      case 'chest': {
        const put = placer(floor, fx, fy, f.facing, 9);
        for (let v = 0; v < 6; v++) for (let u = 0; u < 9; u++) put(u, v + 1, u === 0 || v === 0 || u === 8 || v === 5 ? OUTLINE : (u === 3 || u === 5) ? 0x4a4642 : v === 1 ? 0x8a6440 : 0x6a4a2c);
        break;
      }
      case 'cupboard':
        cupboard(floor, fx, fy, f.facing, fs);
        break;
      case 'chair':
        chair(floor, fx, fy, fs);
        break;
      case 'plant':
        plant(floor, fx, fy, fx, fy, r.w, r.h, fs);
        break;
      case 'tapestry':
        tapestry(floor, fx, fy, f.facing, fs);
        break;
      case 'candles':
        candles(floor, fx, fy);
        break;
      case 'worktable':
        worktable(floor, fx, fy, fs);
        break;
      case 'barrels':
        barrels(floor, fx, fy, f.facing);
        break;
      case 'bench':
        bench(floor, fx, fy);
        break;
      case 'bookcase':
        bookcase(floor, fx, fy, f.facing, fs);
        break;
    }
  }
  void chest;
  const walls = new Pix(W, H);
  drawWalls(walls, r, lay, rot, seed, kind, material);
  return { floor: floor.toTexture(), walls: walls.toTexture() };
}

// ---------------------------------------------------------------- pens

/** Where the gate and the feed trough go in a pen. */
export interface PenLayout {
  gate: { x: number; y: number };
  trough: { x: number; y: number };
}

/** Smooth value noise, 0..1. */
function smooth(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed) + (hash2(x0 + 1, y0, seed) - hash2(x0, y0, seed)) * sx;
  const b = hash2(x0, y0 + 1, seed) + (hash2(x0 + 1, y0 + 1, seed) - hash2(x0, y0 + 1, seed)) * sx;
  return a + (b - a) * sy;
}

/** Trampled ground with straw and a trough, and the fence on its own layer. */
export function penTextures(r: Rect, lay: PenLayout, rot: Rotation, seed: number): { floor: Texture; walls: Texture } {
  const W = r.w * T;
  const H = r.h * T;
  const floor = new Pix(W, H);
  // Trampled earth in patches, with straw strewn about; the grass shows through elsewhere.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const n = smooth(x / 9, y / 9, seed) * 0.6 + smooth(x / 3.5, y / 3.5, seed + 1) * 0.25 + hash2(x, y, seed + 2) * 0.15;
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y) / T;
      if (n < 0.42 + edge * 0.08) floor.set(x, y, mul(0x5e4a34, 0.85 + hash2(x, y, seed + 3) * 0.25), 235);
      if (hash2(x, y, seed + 4) < 0.018) {
        const len = 2 + Math.floor(hash2(x, y, seed + 5) * 3);
        const dx = hash2(x, y, seed + 6) < 0.5 ? 1 : 0;
        for (let k = 0; k < len; k++) floor.set(x + k * dx, y + k * (1 - dx), 0xb8a060);
      }
    }
  }
  // The trough: a hollowed log on legs, with water and fodder.
  const tx = (lay.trough.x - r.x) * T;
  const ty = (lay.trough.y - r.y) * T;
  const horiz = rot === 0 || rot === 2;
  const tw = horiz ? 24 : 9;
  const th = horiz ? 9 : 24;
  const ox = tx + (T - tw) / 2;
  const oy = ty + (T - th) / 2;
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const rim = x === 0 || y === 0 || x === tw - 1 || y === th - 1;
      const inner = x === 1 || y === 1 || x === tw - 2 || y === th - 2;
      let c = rim ? OUTLINE : inner ? 0x7a5636 : hash2(x, y, seed + 7) < 0.5 ? 0x8a7a40 : 0x6a7a3a;
      if (!rim && !inner && ((horiz && x > tw * 0.65) || (!horiz && y > th * 0.65))) c = 0x3a5868; // water end
      floor.set(ox + x, oy + y, c);
    }
  }
  for (let k = 1; k <= Math.max(tw, th); k++) floor.shade(horiz ? ox + k : ox + tw, horiz ? oy + th : oy + k, 0.6);

  // Fence: posts and two rails, on the wall layer.
  const fence = new Pix(W, H);
  const segs = wallSegments(r, { ...lay.gate, rot }, rot, 3);
  const X = r.x * TILE;
  const Y = r.y * TILE;
  for (const s of segs) {
    const hz = s.w >= s.h;
    const sx = (s.x - X) * ART_SCALE;
    const sy = (s.y - Y) * ART_SCALE;
    const len = (hz ? s.w : s.h) * ART_SCALE;
    for (let u = 0; u < len; u++) {
      for (const [v, c] of [
        [1, OUTLINE],
        [2, 0x8a6a48],
        [3, OUTLINE],
      ] as const) {
        if (hz) fence.set(sx + u, sy + v, c);
        else fence.set(sx + v, sy + u, c);
      }
    }
    for (let u = 0; u < len; u += 11) {
      for (let a = 0; a < 5; a++) {
        for (let b = 0; b < 5; b++) {
          const c = a === 0 || b === 0 || a === 4 || b === 4 ? OUTLINE : a + b < 4 ? 0x8a6a48 : 0x5e4630;
          if (hz) fence.set(sx + u + a, sy + b, c);
          else fence.set(sx + b, sy + u + a, c);
        }
      }
    }
  }
  // Gate posts.
  const gx = (lay.gate.x - r.x) * T;
  const gy = (lay.gate.y - r.y) * T;
  const gpost = (x: number, y: number): void => {
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) fence.set(x + a, y + b, a === 0 || b === 0 || a === 5 || b === 5 ? OUTLINE : a + b < 5 ? 0x9a7a54 : 0x6a4e34);
  };
  if (horiz) {
    const wy = rot === 0 ? H - 6 : 0;
    gpost(gx + 3, wy);
    gpost(gx + T - 9, wy);
  } else {
    const wx = rot === 1 ? 0 : W - 6;
    gpost(wx, gy + 3);
    gpost(wx, gy + T - 9);
  }
  return { floor: floor.toTexture(), walls: fence.toTexture() };
}

// ---------------------------------------------------------------- decorations

/** A raised flower bed: a plank border, dark soil, tufts of leaves and blooms. Paler in winter. */
export function flowerBedTexture(winter: boolean): Texture {
  const p = new Pix(T, T);
  for (let y = 4; y < 30; y++) for (let x = 4; x < 30; x++) p.shade(x, y, 0.75);
  p.rect(2, 2, 28, 28, OUTLINE);
  p.rect(3, 3, 26, 26, 0x6a4a2c);
  p.rect(5, 5, 22, 22, OUTLINE);
  for (let y = 6; y < 26; y++) for (let x = 6; x < 26; x++) p.set(x, y, mul(0x3e2a1a, 0.85 + hash2(x, y, 41) * 0.3));
  for (let x = 3; x < 29; x += 5) p.set(x, 3, 0x8a6440);
  const blooms = [0xd84a5a, 0xe8c040, 0xf0f0e8, 0x9a5ac8, 0xe87838];
  for (let k = 0; k < 9; k++) {
    const cx = 9 + (k % 3) * 7 + Math.round(hash2(k, 1, 43) * 2);
    const cy = 9 + Math.floor(k / 3) * 7 + Math.round(hash2(k, 2, 43) * 2);
    p.oval(cx, cy, 3, 3, (dx, dy) => (winter ? mul(0x5a5238, 0.9 + dx * 0.1) : mul(0x3e7a32, dx + dy < -0.3 ? 1.25 : 0.9)));
    if (!winter) {
      const c = blooms[Math.floor(hash2(k, 3, 47) * blooms.length)];
      p.set(cx, cy - 1, c);
      p.set(cx - 1, cy, c);
      p.set(cx + 1, cy, c);
      p.set(cx, cy + 1, mul(c, 0.8));
      p.set(cx, cy, 0xfff0b0);
    }
  }
  return p.toTexture();
}

/** A stone figure on a plinth, seen from above and a little south: head, shoulders, a raised arm. */
export function statueTexture(): Texture {
  const p = new Pix(T, T);
  const stone = (dx: number, dy: number): number => mul(dx + dy < -0.3 ? 0xd0ccc0 : 0xa8a398, 0.92 + hash2(Math.round(dx * 8), Math.round(dy * 8), 51) * 0.12);
  // Plinth.
  p.rect(5, 18, 22, 12, OUTLINE);
  p.rect(6, 19, 20, 10, 0x8a857c);
  p.rect(6, 19, 20, 3, 0xa8a398);
  p.rect(6, 27, 20, 2, 0x6a665e);
  // Figure: robe, shoulders, head, an arm holding something up.
  p.oval(16, 16, 6, 7, OUTLINE);
  p.oval(16, 16, 5, 6, stone);
  p.rect(10, 10, 12, 5, OUTLINE);
  p.rect(11, 11, 10, 3, 0xbcb8ac);
  p.oval(16, 7, 4, 4, OUTLINE);
  p.oval(16, 7, 3, 3, stone);
  p.rect(21, 2, 3, 10, OUTLINE);
  p.rect(22, 3, 1, 8, 0xc8c4b8);
  p.oval(22, 2, 2, 2, OUTLINE);
  p.set(22, 2, 0xd8d4c8);
  return p.toTexture();
}

/** A round stone basin with clear water and a spout in the middle. */
export function fountainTexture(): Texture {
  const p = new Pix(T, T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (Math.hypot(x - 18, y - 18) < 14) p.shade(x, y, 0.6);
  p.oval(16, 16, 14, 14, OUTLINE);
  p.oval(16, 16, 13, 13, (dx, dy) => {
    const a = Math.atan2(dy, dx);
    return Math.abs(Math.sin(a * 8)) < 0.1 ? 0x5a5650 : mul(dx + dy < -0.3 ? 0xc0bcb2 : 0x9a958a, 0.92 + hash2(Math.round(a * 8), 3, 53) * 0.14);
  });
  p.oval(16, 16, 10, 10, OUTLINE);
  p.oval(16, 16, 9, 9, (dx, dy) => {
    const r = Math.hypot(dx, dy);
    const ring = Math.abs(r - 0.55) < 0.07 || Math.abs(r - 0.85) < 0.05;
    return ring ? 0x7ab0d0 : dx + dy < -0.8 ? 0x6a9ac0 : 0x2e5a7a;
  });
  p.oval(16, 16, 3, 3, OUTLINE);
  p.oval(16, 16, 2, 2, 0xb8b4a8);
  p.set(16, 13, 0xe8f4ff);
  p.set(15, 12, 0xc8e4f8);
  p.set(17, 12, 0xc8e4f8);
  return p.toTexture();
}

// ---------------------------------------------------------------- torch

/** A torch on an iron stand: one tile, stand only (the flame is animated separately). */
export function torchTexture(): Texture {
  const p = new Pix(T, T);
  p.oval(16, 19, 8, 7, OUTLINE);
  p.oval(16, 19, 7, 6, (dx, dy) => mul(dx + dy < -0.4 ? 0x8a857c : 0x6a665e, 0.9 + hash2(Math.round(dx * 9), Math.round(dy * 9), 3) * 0.2));
  p.rect(14, 6, 4, 14, OUTLINE);
  p.rect(15, 6, 2, 13, 0x4a4644);
  for (let x = 10; x <= 21; x++) {
    p.set(x, 4, OUTLINE);
    p.set(x, 8, OUTLINE);
    if (x % 3 === 0) for (let y = 4; y <= 8; y++) p.set(x, y, 0x2a2624);
  }
  return p.toTexture();
}

/** A stone well seen from above: a round wall, dark water, a beam with a rope and bucket. */
export function wellTexture(): Texture {
  const p = new Pix(T, T);
  // Shadow, then the ring of fitted stones.
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (Math.hypot(x - 18, y - 18) < 13) p.shade(x, y, 0.6);
  p.oval(16, 16, 13, 13, OUTLINE);
  p.oval(16, 16, 12, 12, (dx, dy) => {
    const a = Math.atan2(dy, dx);
    const seam = Math.abs(Math.sin(a * 7)) < 0.12 || Math.abs(Math.hypot(dx, dy) - 0.75) < 0.06;
    return seam ? 0x4a4642 : mul(dx + dy < -0.3 ? 0xa8a39a : 0x86817a, 0.9 + hash2(Math.round(a * 7), 1, 7) * 0.2);
  });
  p.oval(16, 16, 7, 7, OUTLINE);
  p.oval(16, 16, 6, 6, (dx, dy) => (dx + dy < -0.9 ? 0x5a8aa8 : Math.hypot(dx + 0.3, dy + 0.3) < 0.35 ? 0x3a6a8a : 0x1e3a4e));
  // The beam on two posts, a rope down to the bucket.
  for (let x = 3; x <= 28; x++) {
    p.set(x, 13, OUTLINE);
    p.set(x, 14, 0x8a6440);
    p.set(x, 15, 0x6a4a2c);
    p.set(x, 16, OUTLINE);
  }
  for (const px of [3, 27]) p.rect(px, 11, 3, 8, OUTLINE), p.rect(px + 1, 12, 1, 6, 0x5a3e26);
  p.set(17, 17, 0xc8c0a8);
  p.set(17, 18, 0xc8c0a8);
  p.rect(15, 19, 5, 4, OUTLINE);
  p.rect(16, 20, 3, 2, 0x8a6440);
  return p.toTexture();
}

/** Flame frames, 8 x 10 world pixels (16 x 20 texture). Not color graded: fire stays bright. */
export function flameTextures(): Texture[] {
  const out: Texture[] = [];
  for (let f = 0; f < 4; f++) {
    const p = new Pix(16, 20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 16; x++) {
        const t = y / 19; // 0 tip .. 1 base
        const wob = Math.sin(y * 0.65 + f * 1.7) * 1.6 * (1 - t);
        const half = 1 + t * 5.4;
        const d = Math.abs(x + 0.5 - 8 - wob);
        if (d > half) continue;
        const k = d / half;
        const c = k < 0.35 && t > 0.3 ? 0xfff0b0 : k < 0.7 ? 0xf8b030 : 0xd85a18;
        if (hash2(x, y, f + 20) < 0.15 && k > 0.6) continue;
        p.set(x, y, c);
      }
    }
    out.push(p.toTexture(false));
  }
  return out;
}

// ---------------------------------------------------------------- crops

/** Crops a farm can grow. The number is what is stored per tile. */
export const CROP_KINDS = 3; // 0 wheat, 1 vegetables, 2 clover

/**
 * Farm tile art, one tile each: [crop][stage][variant]. Stage 0 is tilled soil; 1..4 are
 * growing; 5 is ripe. Wheat ripens gold, cabbages swell blue-green, clover flowers.
 */
export function cropTextures(): Texture[][][] {
  const crops: Texture[][][] = [];
  for (let crop = 0; crop < CROP_KINDS; crop++) {
    const stages: Texture[][] = [];
    for (let stage = 0; stage <= 5; stage++) {
      const vs: Texture[] = [];
      for (let v = 0; v < 3; v++) {
        const p = new Pix(T, T);
        const seed = crop * 211 + stage * 31 + v * 7;
        soil(p, seed, crop === 1);
        if (stage > 0) {
          if (crop === 0) wheat(p, stage, seed);
          else if (crop === 1) cabbages(p, stage, seed);
          else clover(p, stage, seed);
        }
        vs.push(p.toTexture());
      }
      stages.push(vs);
    }
    crops.push(stages);
  }
  return crops;
}

/** Furrowed earth: ridges every 8 texture pixels (or raised beds for vegetables). */
function soil(p: Pix, seed: number, beds: boolean): void {
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const r = beds ? (x % 16 < 13 ? 1 : 3) : [0, 1, 1, 2, 2, 2, 3, 3][y % 8];
      let c = [0x6e5034, 0x5e4430, 0x4e3a26, 0x3a2a1a][r];
      c = mul(c, 0.9 + hash2(x, y, seed) * 0.18);
      if (hash2(x, y, seed + 1) < 0.04) c = 0x7a5e40; // clods
      if (hash2(x >> 1, y >> 1, seed + 2) < 0.03) c = 0x8a8070; // pebbles
      p.set(x, y, c);
    }
  }
}

function wheat(p: Pix, stage: number, seed: number): void {
  const greens = [0, 0x4a7a2a, 0x4e8030, 0x46722a, 0x8a8a3a, 0xc8a048];
  const height = [0, 2, 5, 8, 10, 10][stage];
  for (let row = 0; row < 4; row++) {
    const by = row * 8 + 5; // plants stand on the ridges
    for (let x = 1; x < T; x += stage <= 1 ? 4 : 2) {
      const jx = x + Math.floor(hash2(x, row, seed + 2) * 2);
      const hgt = Math.max(1, height - Math.floor(hash2(x, row, seed + 3) * 3));
      for (let k = 0; k < hgt; k++) {
        let c = greens[stage];
        if (k === hgt - 1) c = mul(c, 1.18);
        if (k === 0) c = mul(c, 0.7);
        p.set(jx, by - k, c);
        if (stage >= 3 && k === hgt - 3 && hash2(jx, row, seed + 4) < 0.5) p.set(jx + 1, by - k, mul(c, 0.85)); // leaf
      }
      if (stage === 5) {
        // Heavy ears, bending.
        p.set(jx, by - hgt, 0xe8c868);
        p.set(jx, by - hgt - 1, 0xd8b058);
        p.set(jx + 1, by - hgt, 0xb08838);
        p.set(jx + 1, by - hgt + 1, 0xa07830);
      }
    }
  }
}

function cabbages(p: Pix, stage: number, seed: number): void {
  const R = [0, 1.4, 2.4, 3.4, 4.4, 5.2][stage];
  for (let bed = 0; bed < 2; bed++) {
    for (let k = 0; k < 3; k++) {
      const cx = bed * 16 + 6.5 + (hash2(bed, k, seed) - 0.5) * 1.5;
      const cy = 5.5 + k * 10.5 + (hash2(k, bed, seed + 1) - 0.5) * 1.5;
      if (stage === 1) {
        p.set(cx, cy, 0x5a8a3a);
        p.set(cx + 1, cy, 0x4a7a30);
        continue;
      }
      // Outer leaves, then the head.
      p.oval(cx, cy + 0.6, R + 0.9, R + 0.6, 0x1e2a16);
      p.oval(cx, cy, R, R * 0.92, (dx, dy) => {
        const ring = Math.hypot(dx, dy);
        let c = stage >= 4 ? 0x6a8a6a : 0x5a8a40;
        if (ring > 0.7) c = mul(c, 0.82);
        if (Math.abs(Math.atan2(dy, dx) * 3) % 2 < 0.35) c = mul(c, 0.88); // leaf veins
        if (dx + dy < -0.5) c = mul(c, 1.15);
        return c;
      });
      if (stage >= 4) p.oval(cx - 0.4, cy - 0.4, R * 0.5, R * 0.45, stage === 5 ? 0xa0b890 : 0x8aa080);
    }
  }
}

function clover(p: Pix, stage: number, seed: number): void {
  const cover = [0, 0.12, 0.3, 0.55, 0.8, 0.9][stage];
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const n = hash2(x >> 1, y >> 1, seed + 5) * 0.6 + hash2(x, y, seed + 6) * 0.4;
      if (n > cover) continue;
      let c = hash2(x, y, seed + 7) < 0.5 ? 0x4a7a34 : 0x3e6a2c;
      if (hash2(x >> 1, y >> 1, seed + 8) < 0.2) c = mul(c, 1.2);
      p.set(x, y, c);
    }
  }
  if (stage >= 4) {
    // Flower heads: pale and pink.
    for (let k = 0; k < (stage === 5 ? 11 : 4); k++) {
      const x = Math.floor(hash2(k, 1, seed) * (T - 2));
      const y = Math.floor(hash2(k, 2, seed) * (T - 2));
      const c = hash2(k, 3, seed) < 0.6 ? 0xa86a78 : 0xc0b8a8;
      p.set(x, y, c);
      p.set(x + 1, y, mul(c, 0.85));
      p.set(x, y + 1, mul(c, 0.8));
    }
  }
}

// ---------------------------------------------------------------- the starting camp

/** A ridge tent seen from above, 30 x 32 texture pixels; the opening faces down. */
export function tentTexture(seed = 1): Texture {
  const p = new Pix(30, 32);
  const cloth = [0xa89870, 0x8e7e58, 0x6e6044];
  for (let y = 3; y < 28; y++) {
    for (let x = 4; x < 26; x++) {
      const left = x < 15;
      let c = left ? cloth[0] : cloth[1];
      if (x === 14 || x === 15) c = 0x5a4a32; // ridge pole
      if ((y - 3) % 7 === 6) c = mul(c, 0.9); // seams
      if (hash2(x, y, seed) < 0.06) c = mul(c, 0.93);
      if (hash2(x >> 2, y >> 2, seed + 1) < 0.15) c = mul(c, 0.94); // patches of wear
      p.set(x, y, c);
    }
  }
  // The open flap at the front.
  for (let y = 22; y < 28; y++) for (let x = 15 - (y - 22); x <= 14 + (y - 22); x++) p.set(x, y, y > 25 ? 0x1e1812 : 0x2e2418);
  p.outline();
  // Guy ropes and pegs.
  for (const [x0, y0, dx, dy] of [
    [4, 4, -1, -1],
    [25, 4, 1, -1],
    [4, 27, -1, 1],
    [25, 27, 1, 1],
  ]) {
    for (let k = 1; k < 4; k++) p.set(x0 + dx * k, y0 + dy * k, 0x8a7a5a);
    p.set(x0 + dx * 4, y0 + dy * 4, 0x3a2a1a);
  }
  return p.toTexture();
}

/** The handcart from above, 32 x 22 texture pixels: planks, sacks and crates, two wheels. */
export function cartTexture(): Texture {
  const p = new Pix(32, 22);
  // Shafts reaching right.
  p.rect(22, 7, 9, 1, 0x5a4026);
  p.rect(22, 14, 9, 1, 0x5a4026);
  // Wheels stick out on both sides.
  p.rect(8, 1, 8, 3, 0x2e2418);
  p.rect(8, 18, 8, 3, 0x2e2418);
  for (let y = 4; y < 18; y++) {
    for (let x = 2; x < 23; x++) {
      let c = (y - 4) % 4 === 3 ? 0x4e3622 : 0x7a5a38;
      if (x === 2 || x === 22) c = 0x5a4026;
      p.set(x, y, c);
    }
  }
  // Load: two sacks and a crate.
  p.oval(7, 9, 3.6, 3, 0xb0a070);
  p.oval(8, 14, 3.4, 2.8, 0x988a5e);
  p.rect(13, 7, 7, 7, 0x6a4a2c);
  p.rect(13, 7, 7, 1, 0x8a6a44);
  p.rect(16, 7, 1, 7, 0x4a3420);
  p.outline();
  return p.toTexture();
}

/** A ring of stones and a few logs for the camp fire, 20 x 18 texture pixels. */
export function fireRingTexture(): Texture {
  const p = new Pix(20, 18);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const x = 10 + Math.cos(a) * 7;
    const y = 9 + Math.sin(a) * 6;
    p.oval(x, y, 2, 1.7, (dx, dy) => (dx + dy < -0.3 ? 0x8a857c : 0x5e5a54));
  }
  p.oval(10, 9, 4.5, 3.8, 0x1e1612);
  p.rect(6, 8, 8, 2, 0x5a3a22);
  p.rect(9, 5, 2, 8, 0x4a3020);
  p.outline();
  return p.toTexture();
}
