/**
 * All terrain art is drawn here in code, as 16 x 16 pixel tiles and sprites, in a muted
 * earthy palette. Every tile and sprite has several variants and a look for each season.
 */
import { clamp01, smoothstep } from '../core/noise';
import { hash2 } from '../core/rng';
import type { Biome } from '../world/biomes';
import { Feature, FEATURE_COUNT, Ground, GROUND_COUNT } from '../world/terrain';
import { Season } from '../sim/time';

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
};
const SNOW = pal('#b9c3cf', '#d3d9e0', '#e2e6ea', '#eef1f3');
const ICE = pal('#8fb0bf', '#a0bdca', '#b1cad5', '#c4d7df');

const VEGETATED = new Set<number>([Ground.Grass, Ground.Meadow, Ground.ForestFloor, Ground.Tundra, Ground.Marsh]);

/** How much snow lies on open ground in winter for this biome (0..1). */
export function snowCover(biome: Biome, season: Season): number {
  if (season !== Season.Winter) return 0;
  return smoothstep(0.25, 0.75, biome.winter);
}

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
function get(buf: Pixels, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= TILE || y >= TILE) return 0;
  return buf[y * TILE + x];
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
        const n = variant % 3 === 0 ? 1 : 0;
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
  if (!isPeak && !isIce && g !== Ground.ShallowWater && g !== Ground.DeepWater) {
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

// ---------- feature sprites ----------

const SHADOW = (SHADOW_ALPHA << 24) >>> 0;

function shadowEllipse(buf: Pixels, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d <= 1 && get(buf, x, y) === 0) put(buf, x, y, SHADOW);
    }
  }
}

/** A shaded blob lit from the top left, with a darker rim. */
function blob(buf: Pixels, cx: number, cy: number, rx: number, ry: number, shades: RGB[], seed: number, texture = 0.25): void {
  const n = shades.length;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const lightDir = (-dx - dy) * 0.5 + 0.5; // 1 at top-left
      let t = lightDir * 0.8 + (1 - d) * 0.25 + (hash2(x, y, seed) - 0.5) * texture;
      if (d > 0.72) t -= 0.35; // rim
      put(buf, x, y, pack(shades[Math.max(0, Math.min(n - 1, Math.floor(t * n)))]));
    }
  }
}

const LEAVES: Record<string, RGB[]> = {
  spring: pal('#3f6526', '#527c30', '#6a963c', '#89b04c'),
  summer: pal('#24401a', '#305222', '#3e652a', '#517a34'),
  orange: pal('#6b3414', '#8c4b1c', '#b06a26', '#d08f36'),
  yellow: pal('#6a5414', '#8a701c', '#ac8f26', '#cbb03c'),
  red: pal('#5a1d14', '#7a2a1c', '#9c3c26', '#bc5634'),
  wet: pal('#1f4618', '#2b5a20', '#3a7028', '#4e8834'),
  conifer: pal('#1a3020', '#223d27', '#2c4b2f', '#3b5e3a'),
  jungle: pal('#1c4a1e', '#286024', '#357a2c', '#4a9438'),
  bush: pal('#28401c', '#344f22', '#43602a', '#557334'),
};
const BARK = hex('#4a3524');
const BARK_DARK = hex('#33241a');
const BRANCH = hex('#5a4838');

function leavesFor(season: Season, biome: Biome, variant: number): RGB[] {
  if (biome.winter < 0.1) return season === Season.Winter ? LEAVES.wet : LEAVES.summer;
  if (season === Season.Spring) return LEAVES.spring;
  if (season === Season.Summer) return LEAVES.summer;
  if (season === Season.Autumn) return [LEAVES.orange, LEAVES.yellow, LEAVES.red, LEAVES.orange, LEAVES.yellow, LEAVES.summer][variant % 6];
  return LEAVES.summer;
}

function trunk(buf: Pixels, x: number, top: number, bottom: number): void {
  for (let y = top; y <= bottom; y++) {
    put(buf, x, y, pack(BARK));
    put(buf, x + 1, y, pack(BARK_DARK));
  }
}

function bareCrown(buf: Pixels, cx: number, cy: number, seed: number, snow: number): void {
  // Branches spreading up and out from the trunk top.
  const branches = 5;
  for (let b = 0; b < branches; b++) {
    const ang = -Math.PI / 2 + (b - (branches - 1) / 2) * 0.45 + (hash2(b, 1, seed) - 0.5) * 0.3;
    const len = 3.5 + hash2(b, 2, seed) * 2.5;
    for (let s = 1; s <= len; s++) {
      const x = Math.round(cx + Math.cos(ang) * s);
      const y = Math.round(cy + Math.sin(ang) * s);
      put(buf, x, y, pack(s > len - 1.5 ? scale(BRANCH, 1.15) : BRANCH));
      if (snow > 0.3 && hash2(x, y, seed + 3) < snow * 0.7) put(buf, x, y - 1, pack(SNOW[3]));
    }
  }
}

function makeFeature(f: Feature, season: Season, biome: Biome, variant: number): Pixels {
  const buf = new Uint32Array(TILE * TILE);
  const seed = f * 977 + variant * 31 + 5;
  const r = (k: number): number => hash2(variant, k, seed);
  const snow = snowCover(biome, season);
  const deciduousBare = season === Season.Winter && biome.winter >= 0.1;

  switch (f) {
    case Feature.TreeBroadleaf:
    case Feature.FruitTree: {
      const big = f === Feature.TreeBroadleaf;
      const cx = 8 + (r(1) - 0.5) * 2;
      const rad = big ? 5 + r(2) * 1.3 : 4 + r(2);
      const cy = 6.5 - (big ? 0 : -1);
      shadowEllipse(buf, cx + 2, 13.5, rad + 0.5, 2.2);
      if (deciduousBare) {
        trunk(buf, Math.round(cx) - 1, 7, 14);
        bareCrown(buf, Math.round(cx) - 0.5, 7, seed, snow);
        break;
      }
      trunk(buf, Math.round(cx) - 1, 10, 14);
      blob(buf, cx, cy, rad, rad * 0.92, leavesFor(season, biome, variant), seed);
      if (f === Feature.FruitTree) {
        const fruit = season === Season.Spring ? '#f0d8e0' : season === Season.Summer ? '#c6402e' : season === Season.Autumn ? '#d9862e' : '';
        if (fruit) {
          for (let k = 0; k < 5; k++) put(buf, Math.round(cx - rad + 1 + r(k + 10) * (rad * 2 - 2)), Math.round(cy - rad + 2 + r(k + 20) * (rad * 2 - 3)), pack(hex(fruit)));
        }
      }
      if (snow > 0.3) {
        for (let x = 0; x < TILE; x++) {
          for (let y = 0; y < TILE; y++) {
            if (get(buf, x, y) >>> 24 === 255 && get(buf, x, y - 1) === 0 && hash2(x, y, seed + 9) < snow) {
              put(buf, x, y, pack(SNOW[3]));
            }
          }
        }
      }
      break;
    }
    case Feature.TreeConifer: {
      const cx = 8 + (r(1) - 0.5) * 2;
      const h = 11 + Math.floor(r(2) * 3);
      const top = 14 - h;
      shadowEllipse(buf, cx + 2, 13.5, 4.5, 2);
      trunk(buf, Math.round(cx) - 1, 12, 14);
      const shades = LEAVES.conifer;
      // Three tiers, each a triangle a little wider than the one above.
      const tiers = 3;
      for (let t = 0; t < tiers; t++) {
        const ty0 = top + Math.floor((t * h) / (tiers + 0.6));
        const ty1 = ty0 + Math.floor(h / 2.2);
        for (let y = ty0; y <= Math.min(12, ty1); y++) {
          const frac = (y - ty0) / Math.max(1, ty1 - ty0);
          const half = 0.6 + frac * (2.2 + t * 1.1);
          for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half - 1); x++) {
            const side = (x + 0.5 - cx) / half; // -1 left .. 1 right
            let s = 2 - side * 1.4 + (hash2(x, y, seed) - 0.5) * 0.8;
            if (y === Math.min(12, ty1)) s -= 1.2;
            const shade = Math.max(0, Math.min(3, Math.floor(s)));
            put(buf, x, y, pack(shades[shade]));
            if (snow > 0.25 && y === ty0 + Math.floor(frac) && hash2(x, y, seed + 4) < snow) put(buf, x, y, pack(SNOW[3]));
          }
        }
        if (snow > 0.25) {
          // Snow rests on the upper-left slope of each tier.
          for (let y = ty0; y <= Math.min(12, ty1); y++) {
            const frac = (y - ty0) / Math.max(1, ty1 - ty0);
            const half = 0.6 + frac * (2.2 + t * 1.1);
            const x = Math.floor(cx - half);
            if (hash2(x, y, seed + 6) < snow + 0.2) put(buf, x, y, pack(SNOW[2]));
            if (hash2(x + 1, y, seed + 7) < snow * 0.6) put(buf, x + 1, y, pack(SNOW[3]));
          }
        }
      }
      break;
    }
    case Feature.TreeJungle: {
      const cx = 8 + (r(1) - 0.5) * 1.5;
      shadowEllipse(buf, cx + 2, 13.5, 6.5, 2.4);
      trunk(buf, Math.round(cx) - 1, 9, 14);
      const shades = season === Season.Winter ? LEAVES.wet : LEAVES.jungle;
      blob(buf, cx - 2.5, 6.5, 4, 3.6, shades, seed);
      blob(buf, cx + 2.5, 6, 4, 3.6, shades, seed + 1);
      blob(buf, cx, 4, 4.2, 3.5, shades, seed + 2);
      break;
    }
    case Feature.DeadTree: {
      const cx = 7 + Math.floor(r(1) * 2);
      shadowEllipse(buf, cx + 2, 13.5, 3, 1.4);
      for (let y = 6; y <= 14; y++) {
        put(buf, cx, y, pack(hex('#5d554c')));
        put(buf, cx + 1, y, pack(hex('#433d37')));
      }
      bareCrown(buf, cx + 0.5, 6, seed, snow);
      break;
    }
    case Feature.BerryBush:
    case Feature.Shrub: {
      const cx = 8 + (r(1) - 0.5) * 4;
      const cy = 10.5 + (r(2) - 0.5) * 2;
      const rad = f === Feature.BerryBush ? 3.6 : 2.6 + r(3);
      shadowEllipse(buf, cx + 1.5, cy + 2.5, rad, 1.6);
      if (deciduousBare && f === Feature.BerryBush) {
        for (let k = 0; k < 6; k++) {
          const ang = -Math.PI / 2 + (k - 2.5) * 0.5;
          for (let s = 0; s < rad + 0.5; s++) put(buf, Math.round(cx + Math.cos(ang) * s), Math.round(cy + 2 + Math.sin(ang) * s), pack(BRANCH));
        }
      } else {
        const shades = season === Season.Autumn && biome.winter >= 0.1 ? (f === Feature.Shrub ? LEAVES.yellow : LEAVES.red) : leavesFor(season === Season.Autumn ? Season.Summer : season, biome, variant).map((c) => lerp(c, LEAVES.bush[1], 0.4));
        blob(buf, cx, cy, rad, rad * 0.85, shades, seed, 0.35);
        if (f === Feature.BerryBush && (season === Season.Summer || season === Season.Autumn || biome.winter < 0.1)) {
          const berry = variant % 2 ? '#b8323a' : '#4a4fa0';
          for (let k = 0; k < 5; k++) put(buf, Math.round(cx - rad + 1 + r(k + 10) * (rad * 2 - 2)), Math.round(cy - rad + 1 + r(k + 20) * (rad * 1.6)), pack(hex(berry)));
        }
      }
      if (snow > 0.4) {
        for (let x = 0; x < TILE; x++) {
          for (let y = 0; y < TILE; y++) {
            if (get(buf, x, y) >>> 24 === 255 && (get(buf, x, y - 1) >>> 24) !== 255 && hash2(x, y, seed + 9) < snow) put(buf, x, y, pack(SNOW[3]));
          }
        }
      }
      break;
    }
    case Feature.Boulder:
    case Feature.StoneDeposit:
    case Feature.IronDeposit:
    case Feature.CoalDeposit:
    case Feature.GoldDeposit: {
      const rocks = f === Feature.Boulder ? 1 : 3;
      const base =
        f === Feature.CoalDeposit ? pal('#2a2826', '#363330', '#45413c', '#57524b')
          : f === Feature.IronDeposit ? pal('#4e3e36', '#5e4a3f', '#705a4b', '#836b5a')
            : pal('#56524c', '#67625b', '#7a746b', '#8f887d');
      for (let k = 0; k < rocks; k++) {
        const cx = rocks === 1 ? 8 + (r(1) - 0.5) * 3 : 4.5 + k * 3.5 + (r(k + 1) - 0.5) * 2;
        const cy = rocks === 1 ? 10 : 9 + (r(k + 4) - 0.5) * 5;
        const rad = rocks === 1 ? 3.5 + r(2) * 1.5 : 2.3 + r(k + 7) * 1.2;
        shadowEllipse(buf, cx + 1.5, cy + rad * 0.7, rad, rad * 0.5);
        blob(buf, cx, cy, rad, rad * 0.8, base, seed + k, 0.3);
      }
      const speck =
        f === Feature.IronDeposit ? ['#b0572a', '#c9733a'] : f === Feature.CoalDeposit ? ['#111111', '#6b6b78'] : f === Feature.GoldDeposit ? ['#e6c040', '#fff0a0'] : [];
      if (speck.length) {
        for (let k = 0; k < 8; k++) {
          const x = Math.floor(r(k + 30) * 16);
          const y = Math.floor(r(k + 40) * 16);
          if (get(buf, x, y) >>> 24 === 255) put(buf, x, y, pack(hex(speck[k % speck.length])));
        }
      }
      if (snow > 0.35) {
        for (let x = 0; x < TILE; x++) {
          for (let y = 0; y < TILE; y++) {
            if (get(buf, x, y) >>> 24 === 255 && (get(buf, x, y - 1) >>> 24) !== 255 && hash2(x, y, seed + 9) < snow) put(buf, x, y, pack(SNOW[3]));
          }
        }
      }
      break;
    }
    case Feature.Reeds: {
      const stalk =
        season === Season.Autumn ? pal('#7d7038', '#988a4a') : season === Season.Winter && biome.winter >= 0.1 ? pal('#8f8466', '#a89c7c') : pal('#3f5a26', '#55752e');
      const n = 6 + Math.floor(r(1) * 4);
      for (let k = 0; k < n; k++) {
        const x = 2 + Math.floor(r(k + 10) * 12);
        const base = 12 + Math.floor(r(k + 20) * 3);
        const h = 4 + Math.floor(r(k + 30) * 5);
        for (let y = base - h; y <= base; y++) put(buf, x, y, pack(stalk[y < base - h / 2 ? 1 : 0]));
        if ((season === Season.Summer || season === Season.Autumn) && r(k + 40) < 0.4) {
          put(buf, x, base - h - 1, pack(hex('#5a3a22')));
          put(buf, x, base - h, pack(hex('#5a3a22')));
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
  /** ground[art][variant] -> 256 pixels */
  ground: Pixels[][];
  /** feature[feature][variant] -> 256 pixels (alpha 0 = empty, SHADOW_ALPHA = shadow) */
  feature: Pixels[][];
}

export function buildSeasonArt(season: Season, biome: Biome): SeasonArt {
  const ground: Pixels[][] = [];
  for (let a = 0; a < ART_COUNT; a++) {
    ground.push([]);
    for (let v = 0; v < VARIANTS; v++) ground[a].push(makeGround(a, season, biome, v));
  }
  const feature: Pixels[][] = [];
  for (let f = 0; f < FEATURE_COUNT; f++) {
    feature.push([]);
    for (let v = 0; v < VARIANTS; v++) feature[f].push(f === Feature.None ? new Uint32Array(TILE * TILE) : makeFeature(f, season, biome, v));
  }
  return { season, ground, feature };
}
