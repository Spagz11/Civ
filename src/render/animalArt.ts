import { Rectangle, Texture } from 'pixi.js';
import { gradeBuffer } from '../core/palette';
import { hash2 } from '../core/rng';
import { SPECIES_COUNT, Species } from '../sim/animals';
import { ART_SCALE } from './buildingArt';

/**
 * Farm animals seen from above, drawn in code at twice world resolution into one atlas:
 * species x coat x 8 directions x 4 frames (standing, two walking steps, lying down).
 * Each figure is built from simple shapes in its own turned frame (body, head, legs,
 * tail, ears or horns), lit from the upper left and outlined in near-black.
 */

export const ANIMAL_CELL = 32; // texture pixels; shown at 1 / ART_SCALE
export const COATS = 4;
const DIRS = 8;
const FRAMES = 4;
export const FRAME_LYING = 3;
const OUTLINE: RGB = [26, 19, 14];

type RGB = [number, number, number];
const hex = (h: number): RGB => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

interface Look {
  body: number;
  /** Second color for patches (cows, goats) or the face (sheep). */
  patch: number;
  head: number;
  legs: number;
}

interface Shape {
  bodyL: number; // half length
  bodyW: number; // half width
  headR: number;
  headAt: number; // distance of the head center ahead of the body center
  neck: number;
  legs: number; // how far legs reach out when walking
  tail: 'rope' | 'curl' | 'stub' | 'fan' | 'brush';
  ears: 'side' | 'flop' | 'none' | 'horns' | 'point';
  coats: Look[];
  patches: boolean;
  wool?: boolean;
  beak?: boolean;
}

/** Wild beasts that hunt the settlement share the atlas, after the farm animals. */
export const WOLF = SPECIES_COUNT;
export const BEAR = SPECIES_COUNT + 1;
const ART_SPECIES = SPECIES_COUNT + 2;

const SHAPES: Record<number, Shape> = {
  [Species.Cow]: {
    bodyL: 11,
    bodyW: 6,
    headR: 3.4,
    headAt: 13.2,
    neck: 2.6,
    legs: 1.8,
    tail: 'rope',
    ears: 'horns',
    patches: true,
    coats: [
      { body: 0x7a4a2c, patch: 0xd8ccb4, head: 0x6a3e24, legs: 0x3a2a1e },
      { body: 0x2a2624, patch: 0xd8d0c0, head: 0x2a2624, legs: 0x1e1a18 },
      { body: 0xa8784a, patch: 0xc89a68, head: 0x946640, legs: 0x5a4028 },
      { body: 0x5a3422, patch: 0x7a4a30, head: 0x4a2c1c, legs: 0x2e2018 },
    ],
  },
  [Species.Pig]: {
    bodyL: 8,
    bodyW: 5.4,
    headR: 3.1,
    headAt: 9.4,
    neck: 0,
    legs: 1.2,
    tail: 'curl',
    ears: 'flop',
    patches: true,
    coats: [
      { body: 0xd8a090, patch: 0xc88a7a, head: 0xd09484, legs: 0xa87064 },
      { body: 0x5a4a44, patch: 0x3a302c, head: 0x52443e, legs: 0x2e2622 },
      { body: 0x9a6a4a, patch: 0x6a4a34, head: 0x8a5e40, legs: 0x4e3626 },
      { body: 0xd0a898, patch: 0x3a302c, head: 0xc89c8c, legs: 0x8a6a5e },
    ],
  },
  [Species.Chicken]: {
    bodyL: 3.4,
    bodyW: 2.8,
    headR: 1.6,
    headAt: 3.8,
    neck: 0,
    legs: 0.7,
    tail: 'fan',
    ears: 'none',
    patches: false,
    beak: true,
    coats: [
      { body: 0xe0d8c8, patch: 0xc8c0ae, head: 0xe0d8c8, legs: 0xc89a40 },
      { body: 0x9a5a2a, patch: 0x7a4220, head: 0xa8642e, legs: 0xc89a40 },
      { body: 0x2e2a28, patch: 0x4a4a40, head: 0x2e2a28, legs: 0x8a7a40 },
      { body: 0xb0a490, patch: 0x6a5e50, head: 0xb0a490, legs: 0xc89a40 },
    ],
  },
  [Species.Sheep]: {
    bodyL: 7.6,
    bodyW: 5.6,
    headR: 2.4,
    headAt: 8.4,
    neck: 0,
    legs: 1.2,
    tail: 'stub',
    ears: 'side',
    patches: false,
    wool: true,
    coats: [
      { body: 0xd8d0bc, patch: 0x2e2a26, head: 0x2e2a26, legs: 0x2a2622 },
      { body: 0xc8c0aa, patch: 0xd8ccb4, head: 0xd0c4ac, legs: 0x8a8070 },
      { body: 0x8a8076, patch: 0x3a3430, head: 0x3a3430, legs: 0x2a2622 },
      { body: 0x5a4e44, patch: 0x2a2420, head: 0x2a2420, legs: 0x1e1a16 },
    ],
  },
  [Species.Goat]: {
    bodyL: 7,
    bodyW: 4,
    headR: 2.4,
    headAt: 8.6,
    neck: 1.4,
    legs: 1.4,
    tail: 'stub',
    ears: 'horns',
    patches: true,
    coats: [
      { body: 0xd8d0c0, patch: 0xb8ae9c, head: 0xd0c8b8, legs: 0x8a8070 },
      { body: 0x7a5a3e, patch: 0x2e2620, head: 0x6a4e36, legs: 0x2e2620 },
      { body: 0x3a3430, patch: 0x8a7a68, head: 0x3a3430, legs: 0x221e1a },
      { body: 0x9a8a78, patch: 0x5a5046, head: 0x8a7a6a, legs: 0x4a4038 },
    ],
  },
  [WOLF]: {
    bodyL: 7.4,
    bodyW: 3.5,
    headR: 2.5,
    headAt: 9.4,
    neck: 1.6,
    legs: 1.9,
    tail: 'brush',
    ears: 'point',
    patches: false,
    coats: [
      { body: 0x6e6a62, patch: 0x9a948a, head: 0x625e56, legs: 0x3a3632 },
      { body: 0x5a4e42, patch: 0x8a7a66, head: 0x504438, legs: 0x2e2620 },
      { body: 0x2e2c2a, patch: 0x4a4642, head: 0x2a2826, legs: 0x1a1816 },
      { body: 0x9a9286, patch: 0xc8c0b0, head: 0x8e867a, legs: 0x5a544c },
    ],
  },
  [BEAR]: {
    bodyL: 10.5,
    bodyW: 7.2,
    headR: 3.8,
    headAt: 11.6,
    neck: 0,
    legs: 1.5,
    tail: 'stub',
    ears: 'side',
    patches: false,
    coats: [
      { body: 0x5a3e28, patch: 0x7a5636, head: 0x50361f, legs: 0x2e2014 },
      { body: 0x3a2c22, patch: 0x54402e, head: 0x34271d, legs: 0x1e1610 },
      { body: 0x7a5a3a, patch: 0x9a764e, head: 0x6e5034, legs: 0x3e2c1c },
      { body: 0x4a3a30, patch: 0x6a5446, head: 0x42342a, legs: 0x241c16 },
    ],
  },
};

function shade(c: RGB, k: number): RGB {
  return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
}

/** Draws one animal into an RGBA buffer cell. */
function drawAnimal(data: Uint32Array, stride: number, ox: number, oy: number, sp: Species, coat: number, dir: number, frame: number): void {
  const S = ANIMAL_CELL;
  const C = S / 2;
  const sh = SHAPES[sp];
  const look = sh.coats[coat];
  const ang = (dir / DIRS) * Math.PI * 2;
  const fx = Math.cos(ang);
  const fy = Math.sin(ang);
  const lying = frame === FRAME_LYING;
  const swing = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const body = hex(look.body);
  const patch = hex(look.patch);
  const head = hex(look.head);
  const legs = hex(look.legs);
  const buf: Array<RGB | null> = new Array(S * S).fill(null);
  // Center the figure a little behind the cell middle so heads fit.
  const shiftA = -(sh.headAt + sh.headR - sh.bodyL) / 2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const px = x + 0.5 - C;
      const py = y + 0.5 - C;
      // Local frame: a forward, s to the right.
      let a = px * fx + py * fy - shiftA;
      const s = -px * fy + py * fx;
      const lit = -(px + py) / 9;
      const L = lit > 0.5 ? 1.12 : lit < -0.6 ? 0.82 : 1;
      let col: RGB | null = null;
      const bodyW = lying ? sh.bodyW * 1.12 : sh.bodyW;
      const bodyL = lying ? sh.bodyL * 0.94 : sh.bodyL;
      // Legs poke out at the sides while walking.
      if (!lying) {
        for (const [la, side] of [
          [bodyL * 0.6, 1],
          [bodyL * 0.6, -1],
          [-bodyL * 0.6, 1],
          [-bodyL * 0.6, -1],
        ]) {
          const off = swing * sh.legs * (side * (la > 0 ? 1 : -1));
          if (Math.abs(a - la - off) < 1 && Math.abs(Math.abs(s) - bodyW * 0.75) < 1.1 && Math.sign(s) === side) col = legs;
        }
      }
      // Tail.
      const tailA = -bodyL - 1;
      if (sh.tail === 'rope' && Math.abs(s - Math.sin(a * 0.8) * 0.6) < 0.7 && a < tailA + 1.5 && a > tailA - 4) col = shade(body, 0.8);
      if (sh.tail === 'rope' && a <= tailA - 3 && a > tailA - 5 && Math.abs(s) < 1.1) col = legs;
      if (sh.tail === 'curl' && Math.hypot(a - tailA, s - 0.6) < 1.4 && Math.hypot(a - tailA, s - 0.6) > 0.5) col = shade(body, 0.9);
      if (sh.tail === 'stub' && Math.hypot(a - tailA + 0.8, s) < 1.3) col = shade(sh.wool ? body : body, 0.92);
      if (sh.tail === 'brush' && a < -bodyL + 1 && a > -bodyL - 6 && Math.abs(s) < 1.5 - (-bodyL - a) * 0.12) col = shade(a < -bodyL - 4.5 ? patch : body, 0.9);
      if (sh.tail === 'fan' && a < -bodyL * 0.4 && a > -bodyL - 2.6 && Math.abs(s) < 1.2 + (-a - bodyL * 0.4) * 0.5) col = shade(patch, 0.95);
      // Body.
      const bd = (a / bodyL) ** 2 + (s / bodyW) ** 2;
      if (bd <= 1) {
        let c = body;
        if (sh.patches && hash2(Math.floor((a + 20) / 3), Math.floor((s + 20) / 3), coat * 7 + sp) < 0.28) c = patch;
        if (sh.wool) {
          // Lumpy fleece.
          const n = hash2(Math.floor(a + 20), Math.floor(s + 20), 3);
          c = shade(body, n < 0.3 ? 0.9 : n > 0.85 ? 1.08 : 1);
        }
        if (bd > 0.78) c = shade(c, 0.86);
        if (Math.abs(s) < 0.6 && !sh.wool && sp !== Species.Chicken) c = shade(c, 1.06); // the spine catches light
        col = shade(c, L);
      }
      // Neck and head (lying animals turn their head a little).
      if (lying) a += 0.8;
      const hs = lying ? s - 1.2 : s;
      if (sh.neck > 0 && a > bodyL - 1 && a < sh.headAt && Math.abs(hs) < sh.neck) col = shade(body, L * 0.95);
      const hd = (a - sh.headAt) ** 2 + hs ** 2;
      if (hd <= sh.headR ** 2) {
        let c = head;
        if (sp === Species.Pig && a > sh.headAt + sh.headR * 0.45) c = shade(head, 1.12); // snout
        if (sp === Species.Cow && a > sh.headAt + sh.headR * 0.5) c = hex(0xb8907a); // muzzle
        col = shade(c, L);
      }
      // Eyes, ears, horns, beak, comb.
      if (Math.abs(a - sh.headAt - sh.headR * 0.15) < 0.55 && Math.abs(Math.abs(hs) - sh.headR * 0.6) < 0.5 && sp !== Species.Chicken) col = [20, 16, 12];
      if (sh.ears === 'side' && Math.abs(a - sh.headAt + 0.6) < 0.8 && Math.abs(hs) > sh.headR - 0.3 && Math.abs(hs) < sh.headR + 1.6) col = shade(head, 0.9);
      if (sh.ears === 'point' && Math.abs(a - sh.headAt + 0.9) < 0.9 - (Math.abs(hs) - sh.headR) * 0.3 && Math.abs(hs) > sh.headR - 1.2 && Math.abs(hs) < sh.headR + 0.9) col = shade(head, 0.8);
      if (sh.ears === 'point' && a > sh.headAt + sh.headR * 0.4 && a < sh.headAt + sh.headR + 1.4 && Math.abs(hs) < 1) col = a > sh.headAt + sh.headR + 0.6 ? [30, 24, 20] : shade(patch, L);
      if (sh.ears === 'flop' && Math.abs(a - sh.headAt + 0.4) < 1.2 && Math.abs(hs) > sh.headR - 1 && Math.abs(hs) < sh.headR + 0.9) col = shade(head, 0.85);
      if (sh.ears === 'horns' && Math.abs(a - sh.headAt + 1 + Math.abs(hs) * 0.25) < 0.6 && Math.abs(hs) > sh.headR - 0.4 && Math.abs(hs) < sh.headR + (sp === Species.Cow ? 2.2 : 1.4)) col = [200, 188, 160];
      if (sh.beak && a > sh.headAt + sh.headR - 0.2 && a < sh.headAt + sh.headR + 1.2 && Math.abs(hs) < 0.7) col = [210, 160, 60];
      if (sh.beak && Math.abs(a - sh.headAt) < 1.1 && Math.abs(hs) < 0.5 && coat !== 2) col = [190, 50, 40];
      if (sh.beak && coat === 2 && Math.abs(a - sh.headAt) < 1.1 && Math.abs(hs) < 0.5) col = [180, 40, 36];
      if (col) buf[y * S + x] = col;
    }
  }
  // Outline everything, then write out.
  const out = (x: number, y: number, c: RGB): void => {
    data[(oy + y) * stride + ox + x] = ((255 << 24) | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const c = buf[y * S + x];
      if (c) {
        out(x, y, c);
        continue;
      }
      const near = (xx: number, yy: number): boolean => xx >= 0 && yy >= 0 && xx < S && yy < S && buf[yy * S + xx] !== null;
      if (near(x - 1, y) || near(x + 1, y) || near(x, y - 1) || near(x, y + 1)) out(x, y, OUTLINE);
    }
  }
}

export interface AnimalAtlas {
  frame(sp: number, coat: number, dir: number, frame: number): Texture;
}

export function buildAnimalAtlas(): AnimalAtlas {
  const total = ART_SPECIES * COATS * DIRS * FRAMES;
  const cols = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * ANIMAL_CELL;
  canvas.height = rows * ANIMAL_CELL;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  const data = new Uint32Array(img.data.buffer);
  let n = 0;
  for (let sp = 0; sp < ART_SPECIES; sp++) {
    for (let c = 0; c < COATS; c++) {
      for (let d = 0; d < DIRS; d++) {
        for (let f = 0; f < FRAMES; f++) {
          drawAnimal(data, canvas.width, (n % cols) * ANIMAL_CELL, Math.floor(n / cols) * ANIMAL_CELL, sp, c, d, f);
          n++;
        }
      }
    }
  }
  gradeBuffer(data);
  ctx.putImageData(img, 0, 0);
  const base = Texture.from(canvas);
  base.source.scaleMode = 'nearest';
  const textures: Texture[] = [];
  for (let k = 0; k < total; k++) {
    textures.push(new Texture({ source: base.source, frame: new Rectangle((k % cols) * ANIMAL_CELL, Math.floor(k / cols) * ANIMAL_CELL, ANIMAL_CELL, ANIMAL_CELL) }));
  }
  return { frame: (sp, coat, dir, frame) => textures[((sp * COATS + coat) * DIRS + dir) * FRAMES + frame] };
}

export const ANIMAL_SCALE = 1 / ART_SCALE;
