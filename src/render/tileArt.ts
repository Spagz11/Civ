/**
 * All terrain art is drawn here in code, as 16 x 16 pixel tiles and sprites, in a muted
 * earthy palette. Every tile and sprite has several variants and a look for each season.
 */
import { clamp01, smoothstep } from '../core/noise';
import { hash2 } from '../core/rng';
import type { Biome } from '../world/biomes';
import { Feature, FEATURE_COUNT, Ground, GROUND_COUNT } from '../world/terrain';
import { Season } from '../sim/time';
import { gradeBuffer } from '../core/palette';

export const TILE = 16;
export const VARIANTS = 6;
export const ART_SNOWPEAK = GROUND_COUNT;
export const ART_ICE = GROUND_COUNT + 1;
export const ART_COUNT = GROUND_COUNT + 2;
/** Alpha value marking a sprite pixel as shadow: it darkens what is below. */
export const SHADOW_ALPHA = 0x40;

type RGB = [number, number, number];
type Pixels = Uint32Array;

// ---------- color helpers ----------

export function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function pack(c: RGB, a = 255): number {
  return ((a << 24) | (clampByte(c[2]) << 16) | (clampByte(c[1]) << 8) | clampByte(c[0])) >>> 0;
}
function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}
function lerp(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function scale(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}
const pal = (...hexes: string[]): RGB[] => hexes.map(hex);

// ---------- palettes ----------

const BASE: Record<number, RGB[]> = {
  [Ground.Grass]: pal('#3d5629', '#48652f', '#557436', '#64833f'),
  [Ground.Meadow]: pal('#68663a', '#767342', '#85804a', '#958e56'),
  [Ground.ForestFloor]: pal('#324324', '#3c4f29', '#475b30', '#535436'),
  [Ground.Dirt]: pal('#4f4430', '#5a4d36', '#66583e', '#736448'),
  [Ground.Clay]: pal('#6a4a34', '#76543b', '#825f44', '#8e6b4e'),
  [Ground.Sand]: pal('#ad9a6c', '#b8a578', '#c3b184', '#cfbd93'),
  [Ground.Marsh]: pal('#37452a', '#404f30', '#4a5936', '#55603c'),
  [Ground.Rock]: pal('#59554d', '#65615a', '#726d65', '#807a71'),
  [Ground.Mountain]: pal('#43403d', '#4e4a46', '#5a5550', '#67625b'),
  [Ground.Tundra]: pal('#646856', '#6f735f', '#7b7e69', '#878972'),
  [Ground.ShallowWater]: pal('#355f6b', '#3b6874', '#41717d', '#4b7c86'),
  [Ground.DeepWater]: pal('#213f51', '#25465a', '#294d62', '#2e556a'),
  [Ground.Road]: pal('#5e5038', '#695a40', '#756548', '#817052'),
  [Ground.Paved]: pal('#5c5852', '#69655d', '#77726a', '#858077'),
};
const SNOW = pal('#b9c3cf', '#d3d9e0', '#e2e6ea', '#eef1f3');
/** Snow on open ground is drawn by the terrain renderer, in drifts across tiles. */
const groundSnowInRenderer = true;
/** Snow colors, packed, dark (shadowed drift edge) to bright. */
export const SNOW_PACKED = SNOW.map((c) => pack(c));
const ICE = pal('#8fb0bf', '#a0bdca', '#b1cad5', '#c4d7df');

const VEGETATED = new Set<number>([Ground.Grass, Ground.Meadow, Ground.ForestFloor, Ground.Tundra, Ground.Marsh]);

/** How much snow lies on open ground in winter for this biome (0..1). */
export function snowCover(biome: Biome, season: Season): number {
  if (season !== Season.Winter && season !== Season.Spring) return 0;
  return smoothstep(0.12, 0.62, biome.winter) * snowK;
}
/** How far the snow has built up (winter) or is left (early spring), 0..1; set while building art. */
let snowK = 1;

function groundPalette(g: number, season: Season, biome: Biome): RGB[] {
  let p = BASE[g].map((c) => [...c] as RGB);
  if (VEGETATED.has(g)) {
    // Biome lushness: dry biomes go yellow, lush ones deeper green.
    const l = biome.lushness;
    if (l < 0) p = p.map((c) => lerp(c, scale(hex('#8a7d45'), 0.85 + (c[1] / 255) * 0.4), -l * 0.55));
    else p = p.map((c) => lerp(c, [c[0] * 0.85, c[1] * 1.08, c[2] * 0.85], l * 0.6));
    const wetSeason = biome.winter < 0.1;
    switch (season) {
      case Season.Spring:
        p = p.map((c) => lerp(c, scale(hex('#6f9a3e'), 0.7 + (c[1] / 255) * 0.6), 0.3));
        break;
      case Season.Summer:
        if (biome.moisture < 0.35) p = p.map((c) => lerp(c, hex('#8e8248'), 0.25));
        break;
      case Season.Autumn:
        if (!wetSeason) p = p.map((c) => lerp(c, scale(hex('#86743a'), 0.75 + (c[1] / 255) * 0.5), 0.38));
        break;
      case Season.Winter:
        if (wetSeason) p = p.map((c) => lerp(c, [c[0] * 0.8, c[1] * 1.05, c[2] * 0.9], 0.5));
        else p = p.map((c) => lerp(c, scale(hex('#5f6150'), 0.8 + (c[1] / 255) * 0.4), 0.45));
        break;
    }
  }
  return p;
}

// ---------- tiny drawing kit for 16 x 16 buffers ----------

function put(buf: Pixels, x: number, y: number, c: number): void {
  if (x < 0 || y < 0 || x >= TILE || y >= TILE) return;
  buf[y * TILE + x] = c;
}
/** Clumpy noise inside a tile: mixes per-pixel and 2x2 grain. */
function grain(x: number, y: number, seed: number): number {
  return hash2(x, y, seed) * 0.5 + hash2(x >> 1, y >> 1, seed + 1) * 0.3 + hash2(x >> 2, y >> 2, seed + 2) * 0.2;
}
function pickShade(n: number, count: number): number {
  // Bias toward the middle shades so tiles read calm, with sparks of light and dark.
  const t = clamp01((n - 0.5) * 1.05 + 0.5);
  return Math.min(count - 1, Math.floor(t * count));
}

// ---------- ground tiles ----------

function makeGround(art: number, season: Season, biome: Biome, variant: number): Pixels {
  const buf = new Uint32Array(TILE * TILE);
  const seed = art * 1000 + variant * 37 + 11;
  const isPeak = art === ART_SNOWPEAK;
  const isIce = art === ART_ICE;
  const g = isPeak ? Ground.Mountain : isIce ? Ground.ShallowWater : art;
  const p = isIce ? ICE : groundPalette(g, season, biome);
  const P = p.map((c) => pack(c));
  const light = (k: number): number => pack(lerp(p[p.length - 1], hex('#ffffff'), k));
  const dark = (k: number): number => pack(scale(p[0], k));

  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      put(buf, x, y, P[pickShade(grain(x, y, seed), P.length)]);
    }
  }

  const rnd = (k: number): number => hash2(variant, k, seed + 77);
  switch (g) {
    case Ground.Grass:
    case Ground.Meadow:
    case Ground.Tundra: {
      // Grass tufts: a light blade over a dark root.
      const tufts = g === Ground.Tundra ? 2 : 4;
      for (let k = 0; k < tufts; k++) {
        const x = Math.floor(rnd(k) * TILE);
        const y = 1 + Math.floor(rnd(k + 50) * (TILE - 2));
        put(buf, x, y, light(0.12));
        put(buf, x, y + 1, P[P.length - 1]);
        put(buf, x + 1, y + 1, dark(0.85));
      }
      if (g === Ground.Tundra) {
        for (let k = 0; k < 4; k++) put(buf, Math.floor(rnd(k + 90) * TILE), Math.floor(rnd(k + 95) * TILE), pack(hex('#a49f78')));
      }
      // Flowers in spring and summer.
      if ((season === Season.Spring || (season === Season.Summer && g === Ground.Meadow)) && g !== Ground.Tundra) {
        const colors = ['#e8e2c8', '#e3c14a', '#c98aa8', '#8fa6d6'];
        const n = 0; // flowers are now scattered in patches by the renderer
        for (let k = 0; k < n; k++) {
          put(buf, Math.floor(rnd(k + 20) * 14) + 1, Math.floor(rnd(k + 30) * 14) + 1, pack(hex(colors[Math.floor(rnd(k + 40) * colors.length)])));
        }
      }
      break;
    }
    case Ground.ForestFloor: {
      const litter = season === Season.Autumn ? ['#7a4a22', '#94622a', '#6d3a1c'] : ['#4d3d26', '#5b4a2c'];
      for (let k = 0; k < (season === Season.Autumn ? 9 : 5); k++) {
        put(buf, Math.floor(rnd(k) * TILE), Math.floor(rnd(k + 9) * TILE), pack(hex(litter[k % litter.length])));
      }
      // A twig.
      const tx = Math.floor(rnd(99) * 12) + 2;
      const ty = Math.floor(rnd(98) * 12) + 2;
      put(buf, tx, ty, pack(hex('#3a2b1c')));
      put(buf, tx + 1, ty + 1, pack(hex('#3a2b1c')));
      break;
    }
    case Ground.Road: {
      // Trodden earth: two worn ruts and a few pebbles.
      for (let y = 0; y < TILE; y++) {
        for (const rx of [4, 11]) {
          if (hash2(rx, y, seed + 5) < 0.8) put(buf, rx + (hash2(y, rx, seed) < 0.2 ? 1 : 0), y, dark(0.88));
        }
      }
      for (let k = 0; k < 3; k++) {
        const x = Math.floor(rnd(k + 20) * 14) + 1;
        const y = Math.floor(rnd(k + 30) * 14) + 1;
        put(buf, x, y, light(0.12));
        put(buf, x, y + 1, dark(0.75));
      }
      break;
    }
    case Ground.Paved: {
      // Square-ish setts in staggered rows, mortar between.
      const S = 4;
      for (let y = 0; y < TILE; y++) {
        const row = y >> 2;
        for (let x = 0; x < TILE; x++) {
          const sx = (x + (row % 2) * 2) & 15;
          const u = sx % S;
          const v = y % S;
          const stone = hash2((sx >> 2) + variant * 5, row, seed);
          let c = P[Math.min(P.length - 1, 1 + Math.floor(stone * (P.length - 1)))];
          if (u === 0 || v === 0) c = dark(0.62);
          else if (u === 1 && v === 1) c = light(0.08);
          else if (u === S - 1 || v === S - 1) c = pack(scale(p[1], 0.9));
          put(buf, x, y, c);
        }
      }
      break;
    }
    case Ground.Dirt:
    case Ground.Rock:
    case Ground.Clay: {
      const stones = g === Ground.Rock ? 4 : g === Ground.Dirt ? 3 : 0;
      for (let k = 0; k < stones; k++) {
        const x = Math.floor(rnd(k) * 13) + 1;
        const y = Math.floor(rnd(k + 9) * 13) + 1;
        const w = g === Ground.Rock ? 2 + Math.floor(rnd(k + 3) * 2) : 1;
        for (let dx = 0; dx < w; dx++) {
          put(buf, x + dx, y, light(g === Ground.Rock ? 0.1 : 0.05));
          put(buf, x + dx, y + 1, dark(g === Ground.Rock ? 0.75 : 0.8));
        }
      }
      if (g === Ground.Clay) {
        // Dry cracks.
        let x = Math.floor(rnd(5) * 10) + 2;
        let y = Math.floor(rnd(6) * 10) + 3;
        for (let k = 0; k < 5; k++) {
          put(buf, x, y, dark(0.8));
          x += 1;
          y += rnd(k + 60) < 0.5 ? 0 : rnd(k + 61) < 0.5 ? 1 : -1;
        }
      }
      break;
    }
    case Ground.Mountain: {
      // Strata and cracks.
      for (let k = 0; k < 3; k++) {
        const y = Math.floor(rnd(k) * 14) + 1;
        const x0 = Math.floor(rnd(k + 5) * 8);
        const len = 3 + Math.floor(rnd(k + 7) * 6);
        for (let dx = 0; dx < len; dx++) put(buf, x0 + dx, y, light(0.06));
        for (let dx = 0; dx < len; dx++) put(buf, x0 + dx, y + 1, dark(0.7));
      }
      for (let k = 0; k < 2; k++) {
        let x = Math.floor(rnd(k + 20) * 12) + 2;
        let y = Math.floor(rnd(k + 21) * 6);
        for (let s = 0; s < 6; s++) {
          put(buf, x, y, dark(0.6));
          y += 1;
          x += rnd(s + k * 10 + 30) < 0.5 ? 1 : 0;
        }
      }
      break;
    }
    case Ground.Sand: {
      for (let k = 0; k < 6; k++) {
        put(buf, Math.floor(rnd(k) * TILE), Math.floor(rnd(k + 9) * TILE), k % 2 ? light(0.15) : dark(0.88));
      }
      break;
    }
    case Ground.Marsh: {
      // Puddles of standing water.
      const water = pal('#344f52', '#3d5b5d', '#4a696a');
      const cx = rnd(1) * 10 + 3;
      const cy = rnd(2) * 10 + 3;
      const rr = 2 + rnd(3) * 2.5;
      for (let y = 0; y < TILE; y++) {
        for (let x = 0; x < TILE; x++) {
          const d = Math.hypot((x - cx) * 0.8, y - cy);
          if (d < rr) put(buf, x, y, pack(water[d < rr - 1 ? (d < 1 ? 2 : 1) : 0]));
        }
      }
      break;
    }
    case Ground.ShallowWater:
    case Ground.DeepWater: {
      if (isIce) {
        let x = Math.floor(rnd(5) * 8);
        let y = Math.floor(rnd(6) * 16);
        for (let k = 0; k < 9; k++) {
          put(buf, x, y, pack(hex('#7e9fae')));
          x += 1;
          y += rnd(k + 40) < 0.5 ? 1 : -1;
        }
        for (let k = 0; k < 3; k++) put(buf, Math.floor(rnd(k + 70) * 16), Math.floor(rnd(k + 71) * 16), pack(hex('#e2edf1')));
        break;
      }
      // Ripples: short light dashes.
      const ripple = g === Ground.DeepWater ? pack(hex('#3a6479')) : pack(hex('#679aa2'));
      const n = g === Ground.DeepWater ? 2 : 3;
      for (let k = 0; k < n; k++) {
        const x = Math.floor(rnd(k) * 12);
        const y = Math.floor(rnd(k + 9) * 15);
        const len = 2 + Math.floor(rnd(k + 3) * 3);
        for (let dx = 0; dx < len; dx++) put(buf, x + dx, y, ripple);
      }
      break;
    }
  }

  // Snow on top of the ground.
  let cover = isPeak ? 0.88 : 0;
  if (!isPeak && !isIce && g !== Ground.ShallowWater && g !== Ground.DeepWater && !groundSnowInRenderer) {
    cover = snowCover(biome, season);
    if (g === Ground.Mountain) cover = Math.min(1, cover * 1.1);
    if (g === Ground.Marsh) cover *= 0.8;
  }
  if (cover > 0) {
    const S = SNOW.map((c) => pack(c));
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const n = hash2(x >> 1, y >> 1, seed + 500) * 0.6 + hash2(x, y, seed + 501) * 0.4;
        if (n < cover) {
          // Blue shadow on the lower edge of snow drifts, bright on top.
          const below = hash2(x >> 1, (y + 1) >> 1, seed + 500) * 0.6 + hash2(x, y + 1, seed + 501) * 0.4;
          const shade = below >= cover ? 0 : n < cover * 0.35 ? 3 : n < cover * 0.7 ? 2 : 1;
          put(buf, x, y, S[shade]);
        }
      }
    }
  }
  return buf;
}

// ---------- feature sprites (seen from above) ----------

/** Feature sprites are 32 x 32 so big trees can spread over neighbouring tiles. */
export const FSIZE = 32;
export const FVARIANTS = 8;
const FC = FSIZE / 2; // sprite center = tile center
const SHADOW = (SHADOW_ALPHA << 24) >>> 0;

function fput(buf: Pixels, x: number, y: number, c: number): void {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= FSIZE || y >= FSIZE) return;
  buf[y * FSIZE + x] = c;
}
function fget(buf: Pixels, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= FSIZE || y >= FSIZE) return 0;
  return buf[y * FSIZE + x];
}
const solid = (c: number): boolean => c >>> 24 === 255;

interface Lobe {
  x: number;
  y: number;
  r: number;
}

/** Lumpy outline: a central mass with lobes around it, different for every variant. */
function makeLobes(R: number, count: number, rnd: (k: number) => number, spread = 0.5): Lobe[] {
  const lobes: Lobe[] = [{ x: 0, y: 0, r: R * (0.62 + rnd(1) * 0.12) }];
  const phase = rnd(2) * Math.PI * 2;
  for (let k = 0; k < count; k++) {
    const a = phase + (k / count) * Math.PI * 2 + (rnd(k + 10) - 0.5) * 0.9;
    const d = R * (spread * (0.7 + rnd(k + 20) * 0.6));
    lobes.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: R * (0.32 + rnd(k + 30) * 0.28) });
  }
  return lobes;
}

/** How deep inside the lobes a point is (0 = outside), and the lobe it belongs to. */
function lobeDepth(lobes: Lobe[], x: number, y: number): { depth: number; lobe: Lobe | null } {
  let best = 0;
  let lobe: Lobe | null = null;
  for (const l of lobes) {
    const d = 1 - Math.hypot(x - l.x, y - l.y) / l.r;
    if (d > best) {
      best = d;
      lobe = l;
    }
  }
  return { depth: best, lobe };
}

/** Draws a shadow of any shape: everything the canopy covers, shifted down and right. */
function castShadow(buf: Pixels, inside: (x: number, y: number) => boolean, ox: number, oy: number): void {
  for (let y = 0; y < FSIZE; y++) {
    for (let x = 0; x < FSIZE; x++) {
      if (inside(x - FC + 0.5 - ox, y - FC + 0.5 - oy)) fput(buf, x, y, SHADOW);
    }
  }
}

/**
 * A broadleaf canopy from above: lobes like clumps of leaves, each lit from the upper left,
 * with dark gaps between clumps and a darker rim.
 */
function canopy(buf: Pixels, lobes: Lobe[], shades: RGB[], seed: number, airy = 0): void {
  const n = shades.length;
  for (let y = 0; y < FSIZE; y++) {
    for (let x = 0; x < FSIZE; x++) {
      const lx = x - FC + 0.5;
      const ly = y - FC + 0.5;
      const { depth, lobe } = lobeDepth(lobes, lx, ly);
      if (!lobe || depth <= 0) continue;
      if (airy > 0 && depth < 0.35 && hash2(x, y, seed + 3) < airy) continue;
      const nx = (lx - lobe.x) / lobe.r;
      const ny = (ly - lobe.y) / lobe.r;
      let t = 0.55 + (-nx - ny) * 0.38 + depth * 0.25;
      // Leaf-cluster texture at 2-pixel grain.
      t += (hash2(x >> 1, y >> 1, seed) - 0.5) * 0.35 + (hash2(x, y, seed + 1) - 0.5) * 0.12;
      if (depth < 0.12) t -= 0.3;
      fput(buf, x, y, pack(shades[Math.max(0, Math.min(n - 1, Math.floor(t * n)))]));
    }
  }
}

const LEAVES: Record<string, RGB[]> = {
  spring: pal('#2f4f1e', '#3f6526', '#527c30', '#6a963c', '#89b04c'),
  summer: pal('#1d3415', '#26401a', '#305222', '#3e652a', '#517a34'),
  summer2: pal('#22381a', '#2c4620', '#385a26', '#476e2e', '#5c8638'),
  orange: pal('#4e260e', '#6b3414', '#8c4b1c', '#b06a26', '#d08f36'),
  yellow: pal('#4e3e0e', '#6a5414', '#8a701c', '#ac8f26', '#cbb03c'),
  red: pal('#401610', '#5a1d14', '#7a2a1c', '#9c3c26', '#bc5634'),
  brown: pal('#3e2c18', '#56401f', '#6e5428', '#866a34', '#9a7e42'),
  wet: pal('#163614', '#1f4618', '#2b5a20', '#3a7028', '#4e8834'),
  birch: pal('#3e5a22', '#4e6e28', '#628632', '#7a9e3e', '#98b852'),
  birchAutumn: pal('#6a5a14', '#8a7618', '#aa9422', '#c8b034', '#e0cc58'),
  conifer: pal('#132419', '#1a3020', '#223d27', '#2c4b2f', '#3b5e3a'),
  pine: pal('#18301c', '#213e22', '#2c4e2a', '#3a6034', '#4c7440'),
  jungle: pal('#143a16', '#1c4a1e', '#286024', '#357a2c', '#4a9438'),
  bush: pal('#1e3216', '#28401c', '#344f22', '#43602a', '#557334'),
  fern: pal('#2a4a1c', '#386024', '#4a782c', '#5e9036'),
};
const BRANCH = hex('#4f4033');
const BRANCH_LIGHT = hex('#6a5a48');

function broadleafShades(season: Season, biome: Biome, variant: number): RGB[] {
  if (biome.winter < 0.1) return season === Season.Winter ? LEAVES.wet : variant % 2 ? LEAVES.summer : LEAVES.summer2;
  if (season === Season.Spring) return LEAVES.spring;
  if (season === Season.Summer) return variant % 3 === 0 ? LEAVES.summer2 : LEAVES.summer;
  if (season === Season.Autumn) return [LEAVES.orange, LEAVES.yellow, LEAVES.red, LEAVES.orange, LEAVES.brown, LEAVES.yellow, LEAVES.summer2, LEAVES.red][variant % 8];
  return LEAVES.summer;
}

/** Bare branches seen from above: limbs radiating from the trunk, forking toward the tips. */
function bareBranches(buf: Pixels, R: number, rnd: (k: number) => number, snow: number, seed: number): void {
  const limbs = 5 + Math.floor(rnd(50) * 3);
  const draw = (x0: number, y0: number, ang: number, len: number, depth: number): void => {
    for (let s = 0; s <= len; s++) {
      const x = FC + x0 + Math.cos(ang) * s;
      const y = FC + y0 + Math.sin(ang) * s;
      fput(buf, x, y, pack(depth === 0 ? BRANCH : BRANCH_LIGHT));
      if (snow > 0.3 && hash2(Math.floor(x), Math.floor(y), seed + 8) < snow * 0.5) fput(buf, x, y - 1, pack(SNOW[3]));
    }
    if (depth < 1) {
      const ex = x0 + Math.cos(ang) * len;
      const ey = y0 + Math.sin(ang) * len;
      draw(ex, ey, ang + 0.6, len * 0.5, depth + 1);
      draw(ex, ey, ang - 0.6, len * 0.5, depth + 1);
    }
  };
  // Shadow first, then branches.
  for (let k = 0; k < limbs; k++) {
    const ang = (k / limbs) * Math.PI * 2 + rnd(k + 60) * 0.8;
    const len = R * (0.45 + rnd(k + 70) * 0.25);
    for (let s = 0; s <= len * 1.4; s++) fput(buf, FC + 3 + Math.cos(ang) * s, FC + 3 + Math.sin(ang) * s, SHADOW);
  }
  for (let k = 0; k < limbs; k++) {
    const ang = (k / limbs) * Math.PI * 2 + rnd(k + 60) * 0.8;
    draw(0, 0, ang, R * (0.45 + rnd(k + 70) * 0.25), 0);
  }
  fput(buf, FC, FC, pack(hex('#3a2e24')));
  fput(buf, FC - 1, FC, pack(hex('#3a2e24')));
}

/** Snow resting on the upper-left, sunlit parts of whatever was drawn. */
function snowTop(buf: Pixels, snow: number, seed: number, amount = 1): void {
  if (snow <= 0.25) return;
  for (let y = 0; y < FSIZE; y++) {
    for (let x = 0; x < FSIZE; x++) {
      const c = fget(buf, x, y);
      if (!solid(c)) continue;
      const exposed = !solid(fget(buf, x, y - 1)) || !solid(fget(buf, x - 1, y));
      const lum = (c & 255) + ((c >>> 8) & 255);
      if ((exposed || lum > 150) && hash2(x, y, seed + 9) < snow * amount * (exposed ? 0.95 : 0.4)) {
        fput(buf, x, y, pack(SNOW[2 + (hash2(x, y, seed + 10) < 0.5 ? 1 : 0)]));
      }
    }
  }
}

const SIZES = [0.62, 0.74, 0.84, 0.92, 1.0, 1.08, 1.18, 1.32];

function makeFeature(f: Feature, season: Season, biome: Biome, variant: number): Pixels {
  const buf = new Uint32Array(FSIZE * FSIZE);
  const seed = f * 977 + variant * 31 + 5;
  const rnd = (k: number): number => hash2(variant, k, seed);
  const size = SIZES[(variant * 5 + f) % SIZES.length];
  const snow = snowCover(biome, season);
  const bare = season === Season.Winter && biome.winter >= 0.1;

  switch (f) {
    case Feature.TreeBroadleaf:
    case Feature.FruitTree:
    case Feature.TreeBirch: {
      const birch = f === Feature.TreeBirch;
      const R = (f === Feature.FruitTree ? 5.2 : birch ? 5 : 7) * size;
      const lobes = makeLobes(R, birch ? 6 : 4 + Math.floor(rnd(3) * 3), rnd, birch ? 0.6 : 0.5);
      if (bare) {
        bareBranches(buf, R * 1.2, rnd, snow, seed);
        if (birch) fput(buf, FC, FC - 1, pack(hex('#d8d4c8')));
        break;
      }
      const sh = R * 0.4 + 1.5;
      castShadow(buf, (x, y) => lobeDepth(lobes, x, y).depth > 0, sh, sh);
      const shades = birch ? (season === Season.Autumn ? LEAVES.birchAutumn : season === Season.Spring ? LEAVES.spring : LEAVES.birch) : broadleafShades(season, biome, variant);
      canopy(buf, lobes, shades, seed, birch ? 0.35 : 0.08);
      if (f === Feature.FruitTree) {
        const fruit = season === Season.Spring ? ['#f2dce4', '#ffffff'] : season === Season.Summer ? ['#c6402e', '#e0603a'] : season === Season.Autumn ? ['#d9862e', '#e8b040'] : [];
        for (let k = 0; k < fruit.length * 4; k++) {
          const a = rnd(k + 80) * Math.PI * 2;
          const d = rnd(k + 90) * R * 0.85;
          const x = FC + Math.cos(a) * d;
          const y = FC + Math.sin(a) * d;
          if (solid(fget(buf, Math.floor(x), Math.floor(y)))) fput(buf, x, y, pack(hex(fruit[k % fruit.length])));
        }
      }
      break;
    }
    case Feature.TreeConifer: {
      // A spruce from above: a spiky star, darker toward the tips, lit on the upper left.
      const R = 5.6 * size;
      const spikes = 9 + Math.floor(rnd(1) * 4);
      const phase = rnd(2) * 6.28;
      const radiusAt = (ang: number): number => R * (0.8 + 0.2 * Math.sin(spikes * ang + phase) + (hash2(Math.floor((ang + 4) * 3), variant, seed) - 0.5) * 0.12);
      const inside = (x: number, y: number): boolean => Math.hypot(x, y) < radiusAt(Math.atan2(y, x));
      castShadow(buf, inside, R * 0.55 + 1.5, R * 0.55 + 1.5);
      const shades = biome.winter < 0.1 && season === Season.Winter ? LEAVES.wet : LEAVES.conifer;
      for (let y = 0; y < FSIZE; y++) {
        for (let x = 0; x < FSIZE; x++) {
          const lx = x - FC + 0.5;
          const ly = y - FC + 0.5;
          const ang = Math.atan2(ly, lx);
          const d = Math.hypot(lx, ly) / radiusAt(ang);
          if (d >= 1) continue;
          // Rings of branches: brighter at each ring's inner edge, dark between.
          const ring = (d * 3.2) % 1;
          let t = 0.75 - d * 0.45 + (-lx - ly) / (R * 2.4) - (ring > 0.75 ? 0.22 : 0) + (hash2(x, y, seed) - 0.5) * 0.2;
          if (d < 0.18) t = 0.95;
          fput(buf, x, y, pack(shades[Math.max(0, Math.min(4, Math.floor(t * 5)))]));
        }
      }
      snowTop(buf, snow, seed, 1.1);
      break;
    }
    case Feature.TreePine: {
      // A pine from above: separate tufts of needles with gaps between them.
      const R = 6.2 * size;
      const lobes = makeLobes(R, 5 + Math.floor(rnd(3) * 3), rnd, 0.72).map((l, k) => (k === 0 ? { ...l, r: l.r * 0.7 } : l));
      castShadow(buf, (x, y) => lobeDepth(lobes, x, y).depth > 0, R * 0.55 + 1.5, R * 0.55 + 1.5);
      canopy(buf, lobes, biome.winter < 0.1 && season === Season.Winter ? LEAVES.wet : LEAVES.pine, seed, 0.15);
      // Visible trunk and limbs in the gaps.
      for (let s = 0; s < 3; s++) if (!solid(fget(buf, FC + s, FC + s))) fput(buf, FC + s, FC + s, pack(hex('#5a3a26')));
      snowTop(buf, snow, seed, 1);
      break;
    }
    case Feature.TreeJungle: {
      // Big fronds radiating from the crown.
      const R = 8.5 * size;
      const fronds = 7 + Math.floor(rnd(1) * 3);
      const shades = season === Season.Winter ? LEAVES.wet : LEAVES.jungle;
      const frondAt = (x: number, y: number): number => {
        const d = Math.hypot(x, y);
        if (d > R) return 0;
        const a = Math.atan2(y, x);
        let best = 0;
        for (let k = 0; k < fronds; k++) {
          const fa = (k / fronds) * Math.PI * 2 + rnd(k + 5) * 0.5;
          let da = Math.abs(a - fa - (d / R) * 0.3);
          da = Math.min(da, Math.PI * 2 - da);
          const width = 0.42 * (1 - d / R) + 0.06;
          if (da < width) best = Math.max(best, 1 - da / width);
        }
        return d < R * 0.28 ? 1 : best;
      };
      castShadow(buf, (x, y) => frondAt(x, y) > 0, 3.5, 3.5);
      for (let y = 0; y < FSIZE; y++) {
        for (let x = 0; x < FSIZE; x++) {
          const lx = x - FC + 0.5;
          const ly = y - FC + 0.5;
          const v = frondAt(lx, ly);
          if (v <= 0) continue;
          const t = 0.35 + v * 0.45 + (-lx - ly) / (R * 3) + (hash2(x, y, seed) - 0.5) * 0.15;
          fput(buf, x, y, pack(shades[Math.max(0, Math.min(4, Math.floor(t * 5)))]));
        }
      }
      break;
    }
    case Feature.DeadTree:
      bareBranches(buf, 6 * size, rnd, snow, seed);
      break;
    case Feature.BerryBush:
    case Feature.Shrub: {
      const R = (f === Feature.BerryBush ? 3.8 : 3) * (0.8 + size * 0.3);
      const lobes = makeLobes(R, 3 + Math.floor(rnd(3) * 3), rnd, 0.6).map((l) => ({ ...l, x: l.x + (rnd(40) - 0.5) * 6, y: l.y + (rnd(41) - 0.5) * 6 }));
      if (bare && f === Feature.BerryBush) {
        bareBranches(buf, R * 1.1, rnd, snow, seed);
        break;
      }
      castShadow(buf, (x, y) => lobeDepth(lobes, x, y).depth > 0, 1.5, 1.5);
      const autumnal = season === Season.Autumn && biome.winter >= 0.1;
      const shades = autumnal ? (f === Feature.Shrub ? LEAVES.brown : LEAVES.red) : bare ? LEAVES.brown : LEAVES.bush;
      canopy(buf, lobes, shades, seed, 0.1);
      if (f === Feature.BerryBush && (season === Season.Summer || season === Season.Autumn || biome.winter < 0.1)) {
        const berry = variant % 2 ? '#c03a40' : '#5a5fb0';
        for (let k = 0; k < 7; k++) {
          const x = FC + (rnd(k + 10) - 0.5) * R * 2;
          const y = FC + (rnd(k + 20) - 0.5) * R * 2;
          if (solid(fget(buf, Math.floor(x), Math.floor(y)))) fput(buf, x, y, pack(hex(berry)));
        }
      }
      snowTop(buf, snow, seed, 1.2);
      break;
    }
    case Feature.Fern: {
      if (bare && snow > 0.5) break; // buried under snow
      const n = 6 + Math.floor(rnd(1) * 3);
      const L = 3 + size * 1.5;
      const ox = (rnd(2) - 0.5) * 6;
      const oy = (rnd(3) - 0.5) * 6;
      const col = season === Season.Autumn && biome.winter >= 0.1 ? LEAVES.brown : bare ? LEAVES.brown : LEAVES.fern;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + rnd(k + 5) * 0.6;
        for (let s = 0; s <= L; s++) {
          const x = FC + ox + Math.cos(a) * s;
          const y = FC + oy + Math.sin(a) * s;
          fput(buf, x + 1, y + 1, SHADOW);
        }
        for (let s = 0; s <= L; s++) {
          const x = FC + ox + Math.cos(a) * s;
          const y = FC + oy + Math.sin(a) * s;
          fput(buf, x, y, pack(col[Math.min(col.length - 1, 1 + Math.floor((1 - s / L) * 2 + (Math.cos(a) + Math.sin(a) < 0 ? 1 : 0)))]));
        }
      }
      break;
    }
    case Feature.Boulder:
    case Feature.StoneDeposit:
    case Feature.IronDeposit:
    case Feature.CoalDeposit:
    case Feature.GoldDeposit: {
      const base =
        f === Feature.CoalDeposit ? pal('#22201e', '#2a2826', '#363330', '#45413c', '#57524b')
          : f === Feature.IronDeposit ? pal('#3e3029', '#4e3e36', '#5e4a3f', '#705a4b', '#836b5a')
            : pal('#46423d', '#56524c', '#67625b', '#7a746b', '#8f887d');
      const rocks = f === Feature.Boulder ? 1 + Math.floor(rnd(4) * 2) : 3 + Math.floor(rnd(4) * 2);
      const all: Lobe[] = [];
      for (let k = 0; k < rocks; k++) {
        const r = (f === Feature.Boulder ? 3.6 : 2.6) * (0.7 + rnd(k + 7) * 0.6) * (k === 0 ? 1.15 : 0.85);
        all.push({ x: (rnd(k + 1) - 0.5) * (rocks > 1 ? 9 : 2), y: (rnd(k + 4) - 0.5) * (rocks > 1 ? 8 : 2), r });
      }
      castShadow(buf, (x, y) => lobeDepth(all, x, y).depth > 0, 1.8, 1.8);
      // Faceted rocks: a hard light/dark split along the diagonal reads as stone, not foliage.
      for (let y = 0; y < FSIZE; y++) {
        for (let x = 0; x < FSIZE; x++) {
          const lx = x - FC + 0.5;
          const ly = y - FC + 0.5;
          const { depth, lobe } = lobeDepth(all, lx, ly);
          if (!lobe || depth <= 0) continue;
          const nx = (lx - lobe.x) / lobe.r;
          const ny = (ly - lobe.y) / lobe.r;
          let t = nx + ny < -0.2 ? 0.85 : nx + ny < 0.4 ? 0.55 : 0.3;
          if (depth < 0.15) t -= 0.25;
          t += (hash2(x, y, seed) - 0.5) * 0.15;
          fput(buf, x, y, pack(base[Math.max(0, Math.min(4, Math.floor(t * 5)))]));
        }
      }
      const speck =
        f === Feature.IronDeposit ? ['#b0572a', '#c9733a'] : f === Feature.CoalDeposit ? ['#0e0e0e', '#6b6b78'] : f === Feature.GoldDeposit ? ['#e6c040', '#fff0a0'] : [];
      if (speck.length) {
        for (let k = 0; k < 14; k++) {
          const x = Math.floor(FC + (rnd(k + 30) - 0.5) * 14);
          const y = Math.floor(FC + (rnd(k + 40) - 0.5) * 12);
          if (solid(fget(buf, x, y))) fput(buf, x, y, pack(hex(speck[k % speck.length])));
        }
      }
      snowTop(buf, snow, seed, 1);
      break;
    }
    case Feature.Reeds: {
      const stalk =
        season === Season.Autumn ? pal('#6a5e2e', '#7d7038', '#988a4a') : bare ? pal('#7a7056', '#8f8466', '#a89c7c') : pal('#30481e', '#3f5a26', '#55752e');
      const n = 7 + Math.floor(rnd(1) * 6);
      const ox = (rnd(2) - 0.5) * 6;
      const oy = (rnd(3) - 0.5) * 6;
      for (let k = 0; k < n; k++) {
        const x = FC + ox + (rnd(k + 10) - 0.5) * 11;
        const base = FC + oy + (rnd(k + 20) - 0.5) * 9 + 3;
        const h = 3 + Math.floor(rnd(k + 30) * 4);
        const lean = (rnd(k + 50) - 0.5) * 0.5;
        fput(buf, x + 1, base + 1, SHADOW);
        for (let s = 0; s <= h; s++) fput(buf, x + lean * s, base - s, pack(stalk[s > h * 0.6 ? 2 : s > h * 0.3 ? 1 : 0]));
        if ((season === Season.Summer || season === Season.Autumn) && rnd(k + 40) < 0.35) {
          fput(buf, x + lean * h, base - h - 1, pack(hex('#5a3a22')));
          fput(buf, x + lean * h, base - h - 2, pack(hex('#4a2e1a')));
        }
      }
      break;
    }
  }
  return buf;
}

// ---------- the atlas for one season ----------

export interface SeasonArt {
  season: Season;
  /** ground[art][variant] -> 16 x 16 pixels */
  ground: Pixels[][];
  /** feature[feature][variant] -> 32 x 32 pixels (alpha 0 = empty, SHADOW_ALPHA = shadow) */
  feature: Pixels[][];
  /** leaf[feature][variant][Leaf] for deciduous trees in lands with a winter; empty elsewhere. */
  leaf: Pixels[][][];
}

export function buildSeasonArt(season: Season, biome: Biome, snow = season === Season.Winter ? 1 : 0): SeasonArt {
  snowK = snow;
  const ground: Pixels[][] = [];
  for (let a = 0; a < ART_COUNT; a++) {
    ground.push([]);
    for (let v = 0; v < VARIANTS; v++) {
      const px = makeGround(a, season, biome, v);
      gradeBuffer(px);
      ground[a].push(px);
    }
  }
  const feature: Pixels[][] = [];
  for (let f = 0; f < FEATURE_COUNT; f++) {
    feature.push([]);
    for (let v = 0; v < FVARIANTS; v++) {
      const px = f === Feature.None ? new Uint32Array(FSIZE * FSIZE) : makeFeature(f, season, biome, v);
      gradeBuffer(px, SHADOW_ALPHA);
      feature[f].push(px);
    }
  }
  const leaf: Pixels[][][] = [];
  if (biome.winter >= 0.1) {
    for (const f of DECIDUOUS) {
      leaf[f] = [];
      for (let v = 0; v < FVARIANTS; v++) {
        leaf[f][v] = [];
        for (let k = 0; k < LEAF_COUNT; k++) {
          const px = makeLeafy(f, v, k as Leaf, snowCover(biome, season));
          gradeBuffer(px, SHADOW_ALPHA);
          leaf[f][v].push(px);
        }
      }
    }
  }
  return { season, ground, feature, leaf };
}

// ---------- deciduous trees through the year ----------

/** The looks a deciduous tree passes through. Each tree takes its own path, at its own pace. */
export enum Leaf {
  Bud,
  Blossom,
  Spring,
  Summer,
  Summer2,
  Pale,
  Yellow,
  Gold,
  LightOrange,
  DeepOrange,
  Red,
  Crimson,
  Brown,
  ThinWarm,
  ThinGold,
  ThinBrown,
  Bare,
}
export const LEAF_COUNT = 17;
export const DECIDUOUS: readonly Feature[] = [Feature.TreeBroadleaf, Feature.TreeBirch, Feature.FruitTree, Feature.BerryBush];
export const isDeciduous = (f: number): boolean => f === Feature.TreeBroadleaf || f === Feature.TreeBirch || f === Feature.FruitTree || f === Feature.BerryBush;

const LEAF_PAL: Partial<Record<Leaf, RGB[]>> = {
  [Leaf.Spring]: LEAVES.spring,
  [Leaf.Blossom]: LEAVES.spring,
  [Leaf.Summer]: LEAVES.summer,
  [Leaf.Summer2]: LEAVES.summer2,
  [Leaf.Pale]: pal('#34461c', '#455a22', '#5a702c', '#728838', '#8fa24c'),
  [Leaf.Yellow]: LEAVES.yellow,
  [Leaf.Gold]: LEAVES.birchAutumn,
  [Leaf.LightOrange]: pal('#56380f', '#764e16', '#986820', '#bc882e', '#d8a846'),
  [Leaf.DeepOrange]: LEAVES.orange,
  [Leaf.Red]: LEAVES.red,
  [Leaf.Crimson]: pal('#341014', '#4a1418', '#641c20', '#82262a', '#a03436'),
  [Leaf.Brown]: LEAVES.brown,
  [Leaf.ThinWarm]: pal('#4a1c10', '#6a2c16', '#8a421e', '#a85a28', '#c07834'),
  [Leaf.ThinGold]: pal('#5a4a12', '#7a6416', '#9a8020', '#b89c30', '#d0b84a'),
  [Leaf.ThinBrown]: LEAVES.brown,
};

/** A deciduous tree or bush in one of its looks: the same shape all year, only the leaves change. */
function makeLeafy(f: Feature, variant: number, look: Leaf, snow: number): Pixels {
  const buf = new Uint32Array(FSIZE * FSIZE);
  const seed = f * 977 + variant * 31 + 5;
  const rnd = (k: number): number => hash2(variant, k, seed);
  const size = SIZES[(variant * 5 + f) % SIZES.length];
  const bush = f === Feature.BerryBush;
  const birch = f === Feature.TreeBirch;
  const R = bush ? 3.8 * (0.8 + size * 0.3) : (f === Feature.FruitTree ? 5.2 : birch ? 5 : 7) * size;
  const lobes = bush
    ? makeLobes(R, 3 + Math.floor(rnd(3) * 3), rnd, 0.6).map((l) => ({ ...l, x: l.x + (rnd(40) - 0.5) * 6, y: l.y + (rnd(41) - 0.5) * 6 }))
    : makeLobes(R, birch ? 6 : 4 + Math.floor(rnd(3) * 3), rnd, birch ? 0.6 : 0.5);
  const branchR = R * (bush ? 1.1 : 1.2);
  if (look === Leaf.Bare || look === Leaf.Bud) {
    bareBranches(buf, branchR, rnd, look === Leaf.Bare ? snow : 0, seed);
    if (birch) fput(buf, FC, FC - 1, pack(hex('#d8d4c8')));
    if (look === Leaf.Bud) {
      // The first green: tiny leaves at the tips of the twigs.
      for (let y = 0; y < FSIZE; y++) for (let x = 0; x < FSIZE; x++) if (solid(fget(buf, x, y)) && hash2(x, y, seed + 21) < 0.35) fput(buf, x, y, pack(LEAVES.spring[3 + (hash2(x, y, seed + 22) < 0.5 ? 1 : 0)]));
    }
    return buf;
  }
  const thin = look === Leaf.ThinWarm || look === Leaf.ThinGold || look === Leaf.ThinBrown;
  const shades = LEAF_PAL[look] ?? LEAVES.summer;
  if (thin) {
    // Half the leaves are down: branches show through what is left.
    bareBranches(buf, branchR, rnd, 0, seed);
    const keep = (x: number, y: number): boolean => hash2(x >> 1, y >> 1, seed + 13) < 0.42;
    const tmp = new Uint32Array(FSIZE * FSIZE);
    canopy(tmp, lobes, shades, seed, 0.3);
    for (let y = 0; y < FSIZE; y++) for (let x = 0; x < FSIZE; x++) if (solid(tmp[y * FSIZE + x]) && keep(x, y)) buf[y * FSIZE + x] = tmp[y * FSIZE + x];
    return buf;
  }
  const sh = bush ? 1.5 : R * 0.4 + 1.5;
  castShadow(buf, (x, y) => lobeDepth(lobes, x, y).depth > 0, sh, sh);
  canopy(buf, lobes, shades, seed, bush ? 0.1 : birch ? 0.35 : look === Leaf.Spring ? 0.2 : 0.08);
  // Flecks of the next colour, so a turning tree is never one flat tone.
  const fleck = look === Leaf.Pale ? LEAVES.yellow : look === Leaf.Yellow ? LEAF_PAL[Leaf.LightOrange]! : look === Leaf.LightOrange ? LEAVES.orange : look === Leaf.DeepOrange ? LEAVES.red : look === Leaf.Gold ? LEAVES.yellow : null;
  if (fleck) for (let y = 0; y < FSIZE; y++) for (let x = 0; x < FSIZE; x++) if (solid(fget(buf, x, y)) && hash2(x >> 1, y >> 1, seed + 31) < 0.18) fput(buf, x, y, pack(fleck[3]));
  if (look === Leaf.Blossom || (f === Feature.FruitTree && look !== Leaf.Spring)) {
    const fruit =
      look === Leaf.Blossom ? ['#f2dce4', '#ffffff', '#e8b8c8'] : look === Leaf.Summer || look === Leaf.Summer2 ? ['#c6402e', '#e0603a'] : look === Leaf.Pale || look === Leaf.Yellow ? ['#d9862e', '#e8b040'] : [];
    for (let k = 0; k < fruit.length * (look === Leaf.Blossom ? 7 : 4); k++) {
      const a = rnd(k + 80) * Math.PI * 2;
      const d = rnd(k + 90) * R * 0.85;
      const x = FC + Math.cos(a) * d;
      const y = FC + Math.sin(a) * d;
      if (solid(fget(buf, Math.floor(x), Math.floor(y)))) fput(buf, x, y, pack(hex(fruit[k % fruit.length])));
    }
  }
  if (bush && (look === Leaf.Summer || look === Leaf.Summer2 || look === Leaf.Pale)) {
    const berry = variant % 2 ? '#c03a40' : '#5a5fb0';
    for (let k = 0; k < 7; k++) {
      const x = FC + (rnd(k + 10) - 0.5) * R * 2;
      const y = FC + (rnd(k + 20) - 0.5) * R * 2;
      if (solid(fget(buf, Math.floor(x), Math.floor(y)))) fput(buf, x, y, pack(hex(berry)));
    }
  }
  return buf;
}

/** Autumn paths: the colours a tree passes through after the late-summer pale green. */
const PATHS: Leaf[][] = [
  [Leaf.Pale, Leaf.LightOrange, Leaf.DeepOrange, Leaf.Red, Leaf.Crimson, Leaf.ThinWarm], // maple: to deep red
  [Leaf.Pale, Leaf.Yellow, Leaf.LightOrange, Leaf.DeepOrange, Leaf.ThinWarm], // to orange
  [Leaf.Pale, Leaf.Yellow, Leaf.Brown, Leaf.Brown, Leaf.ThinBrown], // oak: dull brown, clinging on
  [Leaf.Pale, Leaf.Yellow, Leaf.Gold, Leaf.ThinGold], // birch, aspen: pure gold
  [Leaf.Pale, Leaf.LightOrange, Leaf.Red, Leaf.ThinWarm], // quick to red
];

/**
 * Which look a deciduous tree has on a day of the year (0..59, fractional). Every tree has its own
 * autumn path and runs early or late; neighbours run alike, so groves turn in patches.
 * Returns -1 where trees stay green all year.
 */
export function leafLook(f: number, tx: number, ty: number, seed: number, day: number, winter: number): Leaf | -1 {
  if (winter < 0.1) return -1;
  const h = hash2(tx, ty, seed + 301);
  const grove = hash2(tx >> 3, ty >> 3, seed + 302);
  // Days early (negative) or late (positive): up to a week either way.
  const off = (h - 0.5) * 7 + (grove - 0.5) * 5;
  const path =
    f === Feature.TreeBirch
      ? PATHS[hash2(tx, ty, seed + 303) < 0.8 ? 3 : 1]
      : f === Feature.BerryBush
        ? PATHS[hash2(tx, ty, seed + 303) < 0.6 ? 4 : 0]
        : f === Feature.FruitTree
          ? PATHS[hash2(tx, ty, seed + 303) < 0.5 ? 1 : 3]
          : PATHS[[0, 0, 1, 1, 2, 3, 4, 0][Math.floor(hash2(tx, ty, seed + 303) * 8)]];
  // Milder lands keep their leaves longer and green sooner.
  const mild = winter < 0.3 ? 3 : 0;
  const t = day - off * (day > 40 || day < 10 ? 0.6 : day > 24 ? 0.7 : 1);
  // Spring: buds, then fresh leaves (fruit trees blossom first).
  if (t < 1.5 - mild) return Leaf.Bare;
  if (t < 4 - mild) return Leaf.Bud;
  if (t < 8 && f === Feature.FruitTree) return Leaf.Blossom;
  if (t < 13) return Leaf.Spring;
  // Summer: deep green, two shades.
  if (t < 28) return hash2(tx, ty, seed + 304) < 0.35 ? Leaf.Summer2 : Leaf.Summer;
  // Late summer: the green fades before any colour shows.
  if (t < 32) return Leaf.Pale;
  // Late summer to the end of autumn: the path, then bare.
  const end = 46 + mild + (path[path.length - 1] === Leaf.ThinBrown ? 2 : 0);
  if (t >= end) return Leaf.Bare;
  const k = 1 + Math.floor(((t - 32) / (end - 32)) * (path.length - 1));
  return path[Math.max(1, Math.min(path.length - 1, k))];
}
