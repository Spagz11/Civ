/**
 * People are drawn from above, like the rest of the world: a body seen from overhead,
 * a head with hair and a face toward where they walk, arms and feet that swing as they go.
 * Every race has its own build, colors and features. Sprites are generated in code into
 * one texture atlas: race x look x 8 directions x 5 frames (stand, 3 walk steps, lying down).
 */
import { gradeBuffer } from '../core/palette';
import { Rectangle, Texture } from 'pixi.js';
import { hash2 } from '../core/rng';
import { RACE_LIST, type RaceId } from '../world/races';

export const PERSON_CELL = 16;
export const LOOKS = 4;
export const DIRS = 8;
export const FRAMES = 5; // 0 stand, 1-3 walk cycle, 4 lying down
export const FRAME_LYING = 4;

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

interface Build {
  bodyW: number; // shoulder width
  bodyD: number; // chest depth, front to back
  headR: number;
  headFwd: number; // how far forward the head sits (hunched races lean forward)
  skin: string[];
  hair: string[];
  cloth: string[];
  boots: string;
  ears?: 'pointed' | 'long' | 'cat' | 'round';
  beard?: boolean;
  tail?: 'thin' | 'fluffy';
  snout?: string;
  furHead?: boolean; // head entirely fur-colored, no separate hair
}

const BUILDS: Record<RaceId, Build> = {
  human: {
    bodyW: 5.6, bodyD: 3.4, headR: 1.95, headFwd: 0.3,
    skin: ['#e8b896', '#d09c74', '#b07a56', '#f0d0b0'],
    hair: ['#6a4228', '#3a2a1e', '#a8743a', '#d8b060'],
    cloth: ['#4a74a8', '#a84a3a', '#5a8a3a', '#b08a3a'],
    boots: '#2e2418',
  },
  elf: {
    bodyW: 4.8, bodyD: 3.0, headR: 1.8, headFwd: 0.3,
    skin: ['#f6e2c6', '#eed6b6', '#faeAD2', '#e6ceae'],
    hair: ['#f0e098', '#f4f4e6', '#d8a858', '#e0c878'],
    cloth: ['#5e9a46', '#e0e0d0', '#3e8a7a', '#8aa848'],
    boots: '#3a3424',
    ears: 'pointed',
  },
  dwarf: {
    bodyW: 6.6, bodyD: 4.4, headR: 2.0, headFwd: 0.4,
    skin: ['#e8a888', '#d09070', '#e0a080', '#c08262'],
    hair: ['#c0602e', '#e09040', '#7a4a2a', '#d8d0c0'],
    cloth: ['#b03a2a', '#3a5a9a', '#9a7a2a', '#7a3a7a'],
    boots: '#2a1e14',
    beard: true,
  },
  orc: {
    bodyW: 7.2, bodyD: 4.4, headR: 2.15, headFwd: 0.5,
    skin: ['#86a864', '#76985a', '#96b070', '#6a8c54'],
    hair: ['#6a8a50', '#5a7a46', '#2a2a22', '#7a9a5a'],
    cloth: ['#a07a4a', '#8a3a2a', '#7a6a4a', '#5a5a5a'],
    boots: '#1e1812',
  },
  goblin: {
    bodyW: 4.0, bodyD: 2.8, headR: 1.85, headFwd: 0.5,
    skin: ['#a8c04e', '#98b044', '#b8c860', '#88a63c'],
    hair: ['#a8c04e', '#98b044', '#b8c860', '#88a63c'],
    cloth: ['#8a5a2a', '#6a6a3a', '#9a3a2a', '#5a5a7a'],
    boots: '#2a2014',
    ears: 'long',
  },
  ratkin: {
    bodyW: 5.0, bodyD: 4.0, headR: 1.75, headFwd: 1.0,
    skin: ['#a09080', '#908070', '#b0a090', '#807468'],
    hair: ['#a09080', '#908070', '#b0a090', '#807468'],
    cloth: ['#6a6458', '#5a6a4a', '#7a5a44', '#4a4a5a'],
    boots: '#2a241e',
    ears: 'round',
    tail: 'thin',
    snout: '#d8a0a0',
    furHead: true,
  },
  felari: {
    bodyW: 5.0, bodyD: 3.2, headR: 1.85, headFwd: 0.3,
    skin: ['#e09a4a', '#d8b890', '#7a6a5a', '#f0e0c8'],
    hair: ['#e09a4a', '#d8b890', '#7a6a5a', '#f0e0c8'],
    cloth: ['#3e6a9a', '#9a3e6a', '#3e8a6a', '#a07a3a'],
    boots: '#2a2420',
    ears: 'cat',
    tail: 'fluffy',
    furHead: true,
  },
};

const RACE_INDEX: Record<RaceId, number> = Object.fromEntries(RACE_LIST.map((r, i) => [r.id, i])) as Record<RaceId, number>;
export const raceIndex = (r: RaceId): number => RACE_INDEX[r];
export const RACE_IDS: RaceId[] = RACE_LIST.map((r) => r.id);

function shadeRGB(c: RGB, k: number): RGB {
  return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
}

/** Draws one sprite: rasterizes the figure's parts in its own rotated frame. */
function drawPerson(data: Uint8ClampedArray, stride: number, ox: number, oy: number, b: Build, look: number, dir: number, frame: number): void {
  const S = PERSON_CELL;
  const C = S / 2;
  const ang = (dir / DIRS) * Math.PI * 2; // 0 = facing east, clockwise on screen
  const fx = Math.cos(ang);
  const fy = Math.sin(ang);
  const skin = hex(b.skin[look]);
  const hair = hex(b.hair[look]);
  const cloth = hex(b.cloth[look]);
  const boots = hex(b.boots);
  const lying = frame === FRAME_LYING;
  // Walk cycle: feet and arms swing opposite each other.
  const swing = frame === 1 ? 1 : frame === 3 ? -1 : 0;
  const stepLen = 1.6;

  const buf: Array<RGB | null> = new Array(S * S).fill(null);
  const shadow: boolean[] = new Array(S * S).fill(false);

  // Local coordinates: a = forward, s = to the right.
  const toLocal = (px: number, py: number): [number, number] => [px * fx + py * fy, -px * fy + py * fx];
  // Light from the upper left of the screen.
  const lit = (px: number, py: number, r: number): number => {
    const t = -(px + py) / (r * 1.6);
    return t > 0.35 ? 1.14 : t < -0.45 ? 0.78 : 1;
  };

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const px = x + 0.5 - C;
      const py = y + 0.5 - C;
      const [a, s] = toLocal(px, py);
      const k = y * S + x;
      let col: RGB | null = null;

      if (lying) {
        // Lying on a bedroll: long body, head at one end.
        const bl = b.bodyD + 3.2;
        if ((a / (bl / 2)) ** 2 + (s / (b.bodyW / 2.6)) ** 2 <= 1) col = shadeRGB(cloth, 0.85 * lit(px, py, bl / 2));
        const ha = bl / 2 + b.headR * 0.6;
        if ((a - ha) ** 2 + s ** 2 <= b.headR ** 2) col = shadeRGB(hair, lit(px, py, b.headR));
        if ((a - ha - b.headR * 0.5) ** 2 + s ** 2 <= (b.headR * 0.55) ** 2) col = skin;
        if (b.tail && Math.abs(s - Math.sin((a + bl / 2) * 0.8) * 1.2) < (b.tail === 'fluffy' ? 0.9 : 0.5) && a < -bl / 2 && a > -bl / 2 - 4) col = hex(b.tail === 'fluffy' ? b.hair[look] : '#c89090');
        if (col) buf[k] = col;
        continue;
      }

      // Shadow under the figure, cast down-right.
      const sa = toLocal(px - 1, py - 1.2);
      if ((sa[0] / (b.bodyD / 2 + 0.8)) ** 2 + (sa[1] / (b.bodyW / 2 + 0.3)) ** 2 <= 1) shadow[k] = true;

      // Tail behind.
      if (b.tail) {
        const ta = -(a + b.bodyD / 2);
        if (ta > 0 && ta < (b.tail === 'thin' ? 3.8 : 3.2)) {
          const curve = Math.sin(ta * 0.7 + swing * 0.6) * 1.1;
          const w = b.tail === 'fluffy' ? 0.85 : 0.45;
          if (Math.abs(s - curve) < w) col = b.tail === 'thin' ? hex('#c09090') : shadeRGB(hair, 0.9);
        }
      }
      // Feet step forward and back.
      for (const side of [-1, 1]) {
        const fa = swing * side * stepLen * 0.6 + 0.3;
        if ((a - fa) ** 2 + (s - side * 1.1) ** 2 <= 0.85 ** 2) col = boots;
      }
      // Body: shoulders seen from above.
      if ((a / (b.bodyD / 2)) ** 2 + (s / (b.bodyW / 2)) ** 2 <= 1) col = shadeRGB(cloth, lit(px, py, b.bodyW / 2));
      // Arms swing opposite to the feet.
      for (const side of [-1, 1]) {
        const aa = -swing * side * 1.1;
        if ((a - aa) ** 2 + (s - side * (b.bodyW / 2 + 0.15)) ** 2 <= 0.8 ** 2) col = shadeRGB(skin, 0.92);
      }
      // Head: hair on top and back, face toward the front.
      const ha = a - b.headFwd;
      if (ha * ha + s * s <= b.headR * b.headR) {
        col = ha > b.headR * 0.35 && !b.furHead ? skin : shadeRGB(hair, lit(px, py, b.headR));
        if (b.furHead && ha > b.headR * 0.55) col = shadeRGB(skin, 1.08);
      }
      // Race features.
      if (b.ears === 'pointed' && Math.abs(Math.abs(s) - (b.headR + 0.6)) < 0.6 && Math.abs(ha + 0.2) < 0.55) col = skin;
      if (b.ears === 'long' && Math.abs(s) > b.headR - 0.2 && Math.abs(s) < b.headR + 1.8 && Math.abs(ha + 0.1 + (Math.abs(s) - b.headR) * 0.3) < 0.6) col = shadeRGB(skin, 0.95);
      if ((b.ears === 'cat' || b.ears === 'round') && Math.abs(Math.abs(s) - b.headR * 0.7) < 0.6 && Math.abs(ha + b.headR * 0.55) < 0.6) {
        col = b.ears === 'cat' ? shadeRGB(hair, 0.8) : hex('#c89898');
      }
      if (b.beard && Math.abs(s) < 1.1 && ha > b.headR * 0.55 && ha < b.headR + 1.3) col = shadeRGB(hair, 0.95);
      if (b.snout && Math.abs(s) < 0.6 && ha > b.headR * 0.8 && ha < b.headR + 0.9) col = hex(b.snout);
      if (col) buf[k] = col;
    }
  }

  // Write with a soft dark outline so people stand out against any ground.
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const k = y * S + x;
      const o = ((oy + y) * stride + (ox + x)) * 4;
      const c = buf[k];
      if (c) {
        data[o] = c[0];
        data[o + 1] = c[1];
        data[o + 2] = c[2];
        data[o + 3] = 255;
        continue;
      }
      const near = (dx: number, dy: number): RGB | null => {
        const nx = x + dx;
        const ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < S && ny < S ? buf[ny * S + nx] : null;
      };
      const n = near(1, 0) ?? near(-1, 0) ?? near(0, 1) ?? near(0, -1);
      if (n) {
        // A thin rim in a dark shade of the neighbouring color: crisp but not a black hole.
        data[o] = n[0] * 0.35;
        data[o + 1] = n[1] * 0.35;
        data[o + 2] = n[2] * 0.35;
        data[o + 3] = 175;
      } else if (shadow[k]) {
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 70;
      }
    }
  }
}

export interface PeopleAtlas {
  frame(race: number, look: number, dir: number, frame: number): Texture;
}

export function buildPeopleAtlas(): PeopleAtlas {
  const races = RACE_IDS.length;
  const perRace = LOOKS * DIRS * FRAMES;
  const total = races * perRace;
  const cols = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * PERSON_CELL;
  canvas.height = rows * PERSON_CELL;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  let n = 0;
  for (let r = 0; r < races; r++) {
    const build = BUILDS[RACE_IDS[r]];
    for (let l = 0; l < LOOKS; l++) {
      for (let d = 0; d < DIRS; d++) {
        for (let f = 0; f < FRAMES; f++) {
          drawPerson(img.data, canvas.width, (n % cols) * PERSON_CELL, Math.floor(n / cols) * PERSON_CELL, build, l, d, f);
          n++;
        }
      }
    }
  }
  gradeBuffer(new Uint32Array(img.data.buffer), 70);
  ctx.putImageData(img, 0, 0);
  const base = Texture.from(canvas);
  base.source.scaleMode = 'nearest';
  const textures: Texture[] = [];
  for (let k = 0; k < total; k++) {
    textures.push(
      new Texture({
        source: base.source,
        frame: new Rectangle((k % cols) * PERSON_CELL, Math.floor(k / cols) * PERSON_CELL, PERSON_CELL, PERSON_CELL),
      }),
    );
  }
  return {
    frame: (race, look, dir, frame) => textures[((race * LOOKS + look) * DIRS + dir) * FRAMES + frame],
  };
}

/** Picks one of the 4 looks for a person from their seed. */
export const lookFor = (seed: number): number => Math.floor(hash2(seed, 1, 99) * LOOKS);
