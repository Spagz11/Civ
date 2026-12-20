import { Noise2D, clamp01, smoothstep } from '../core/noise';
import { Rng, hash2 } from '../core/rng';
import type { Biome } from './biomes';
import { Feature, Ground, isWater } from './terrain';

export interface TileMap {
  width: number;
  height: number;
  seed: number;
  biome: Biome;
  ground: Uint8Array;
  feature: Uint8Array;
  /** 0..255 elevation, used for hillshading and later for movement cost. */
  elevation: Uint8Array;
  /** 0..255 soil fertility for farming. */
  fertility: Uint8Array;
  /** Tile where the first people arrive (on the map edge). */
  landing: { x: number; y: number };
}

export const MAP_SIZE = 256;

/**
 * Builds the local map for a settlement site. The biome shapes everything: how rugged,
 * how wet, how forested, which ores, whether one side is sea.
 */
export function generateMap(seed: number, biome: Biome, size = MAP_SIZE): TileMap {
  const W = size;
  const H = size;
  const N = W * H;
  const rng = new Rng(seed);
  const elevNoise = new Noise2D(seed ^ 0x1234);
  const ridgeNoise = new Noise2D(seed ^ 0x5678);
  const moistNoise = new Noise2D(seed ^ 0x9abc);
  const forestNoise = new Noise2D(seed ^ 0xdef0);
  const detailNoise = new Noise2D(seed ^ 0x2468);
  const warpNoise = new Noise2D(seed ^ 0x1357);
  const oreNoise = new Noise2D(seed ^ 0x7777);
  const clayNoise = new Noise2D(seed ^ 0x4242);

  const elev = new Float32Array(N);
  const moist = new Float32Array(N);

  // Mountains gather on one or two sides of the map, leaving a buildable heartland.
  const randomMountain = rng.range(0, Math.PI * 2);
  const mountainAngle = biome.mountainAngle ?? randomMountain;
  const mdx = Math.cos(mountainAngle);
  const mdy = Math.sin(mountainAngle);
  // The sea, for coastal sites, lies on a different side.
  const randomSea = mountainAngle + Math.PI + rng.range(-0.6, 0.6);
  const seaAngle = biome.seaAngle ?? randomSea;
  const sdx = Math.cos(seaAngle);
  const sdy = Math.sin(seaAngle);
  const ldx = Math.cos(biome.lakeAngle ?? 0);
  const ldy = Math.sin(biome.lakeAngle ?? 0);

  const r = biome.ruggedness;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const u = x / W;
      const v = y / H;
      // Domain warp makes coastlines and ridges less blobby.
      const wx = u * 4 + (warpNoise.fbm(u * 3, v * 3, 3) - 0.5) * 1.2;
      const wy = v * 4 + (warpNoise.fbm(u * 3 + 9, v * 3 + 9, 3) - 0.5) * 1.2;
      let e = elevNoise.fbm(wx, wy, 6) * 0.75;
      // Directional bias: higher toward the mountain side.
      const side = (u - 0.5) * mdx + (v - 0.5) * mdy; // -0.7 .. 0.7
      const ridge = ridgeNoise.ridged(wx * 0.9, wy * 0.9, 5);
      const mountainMask = smoothstep(-0.1, 0.55, side + (r - 0.5) * 0.5);
      e += ridge * mountainMask * r * 0.85;
      e += side * r * 0.25;
      // Flatten the heartland so there is room to build.
      e = e * (0.75 + r * 0.25);
      if (biome.seaCoast) {
        const seaSide = (u - 0.5) * sdx + (v - 0.5) * sdy;
        e -= smoothstep(0.05, 0.5, seaSide) * 0.55;
      } else if (biome.lakeSide) {
        // A lake on one side: a wide, ragged bowl reaching in from that edge.
        const lakeSide = (u - 0.5) * ldx + (v - 0.5) * ldy + (warpNoise.fbm(u * 5 + 3, v * 5, 3) - 0.5) * 0.25;
        e -= smoothstep(0.18, 0.55, lakeSide) * 0.45;
      }
      elev[i] = e;
      moist[i] = clamp01(moistNoise.fbm(u * 5, v * 5, 4) * 0.8 + biome.moisture * 0.6 - 0.2);
    }
  }

  // Normalise elevation to 0..1 using its sorted distribution, so water and mountain
  // amounts are set by the biome rather than by noise luck.
  const sorted = Float32Array.from(elev).sort();
  const pct = (p: number): number => sorted[Math.min(N - 1, Math.max(0, Math.floor(p * N)))];
  const seaFrac = biome.seaCoast ? 0.2 : biome.lakeSide ? Math.max(biome.lakes, 0.13) : biome.lakes;
  const waterLevel = pct(seaFrac);
  const deepLevel = pct(seaFrac * 0.55);
  const mountainFrac = 0.015 + biome.ruggedness * 0.16;
  const mountainLevel = pct(1 - mountainFrac);
  const hillLevel = pct(1 - mountainFrac - 0.04 - biome.ruggedness * 0.14);
  const lo = sorted[0];
  const hi = sorted[N - 1];

  const ground = new Uint8Array(N);
  const feature = new Uint8Array(N);
  const elevation = new Uint8Array(N);
  const fertility = new Uint8Array(N);

  for (let i = 0; i < N; i++) {
    const e = elev[i];
    elevation[i] = Math.round(((e - lo) / (hi - lo)) * 255);
    if (e < deepLevel) ground[i] = Ground.DeepWater;
    else if (e < waterLevel) ground[i] = Ground.ShallowWater;
    else if (e >= mountainLevel) ground[i] = Ground.Mountain;
    else if (e >= hillLevel) ground[i] = Ground.Rock;
    else ground[i] = Ground.Grass;
  }

  carveRivers(ground, elev, moist, W, H, biome, rng);

  // Land classification from moisture, warmth and height.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const g = ground[i];
      if (g !== Ground.Grass) continue;
      const m = moist[i];
      const e = elev[i];
      const d = detailNoise.fbm(x / 20, y / 20, 3);
      const nearWater = waterDistance(ground, W, H, x, y, 3);
      const coastal = nearWater <= 1 && (biome.seaCoast || biome.id === 'subtropical' || d > 0.55);
      if (coastal && e < waterLevel + (hillLevel - waterLevel) * 0.12) {
        ground[i] = Ground.Sand;
      } else if (biome.warmth < 0.15) {
        ground[i] = d > 0.62 ? Ground.Rock : Ground.Tundra;
      } else if (m > 0.72 && nearWater <= 3 && biome.moisture > 0.5) {
        ground[i] = Ground.Marsh;
      } else if (biome.moisture > 0.85 && m > 0.62) {
        ground[i] = Ground.Marsh;
      } else if (nearWater <= 5 && clayNoise.fbm(x / 10, y / 10, 2) > 0.74 && biome.warmth > 0.2) {
        ground[i] = Ground.Clay;
      } else if (m < 0.32 || (biome.lushness < -0.5 && m < 0.5)) {
        ground[i] = d > 0.66 ? Ground.Dirt : Ground.Meadow;
      } else if (d < 0.13) {
        ground[i] = Ground.Dirt;
      }
    }
  }

  // Fertility: wet, low, near rivers is best; rock, sand and tundra are poor.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const g = ground[i];
      let f = 0;
      switch (g) {
        case Ground.Grass: f = 0.55; break;
        case Ground.ForestFloor: f = 0.5; break;
        case Ground.Meadow: f = 0.35; break;
        case Ground.Clay: f = 0.4; break;
        case Ground.Dirt: f = 0.3; break;
        case Ground.Marsh: f = 0.25; break;
        case Ground.Tundra: f = 0.08; break;
        case Ground.Rock: f = 0.1; break;
        case Ground.Sand: f = 0.05; break;
        default: f = 0;
      }
      if (f > 0) {
        const wd = waterDistance(ground, W, H, x, y, 6);
        f += (6 - Math.min(6, wd)) * 0.04;
        f += (moist[i] - 0.5) * 0.3;
        f *= 0.6 + Math.min(1, biome.warmth * 1.4) * 0.4;
        f += (detailNoise.value(x / 9, y / 9) - 0.5) * 0.2;
      }
      fertility[i] = Math.round(clamp01(f) * 255);
    }
  }

  // Vegetation. Forests thin out gradually at their edges, have clearings and groves of
  // different species, and lone trees and thickets dot the open land.
  const speciesNoise = new Noise2D(seed ^ 0x3c3c);
  const clearingNoise = new Noise2D(seed ^ 0x5a5a);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const g = ground[i];
      if (isWater(g) || g === Ground.Mountain) continue;
      const fn = forestNoise.fbm(x / 30, y / 30, 5) + (forestNoise.value(x / 5, y / 5) - 0.5) * 0.06;
      const h = hash2(x, y, seed);
      const h2 = hash2(x, y, seed + 99);
      const density = biome.forest;
      const threshold = 0.72 - density * 0.42;
      // 0 outside, rising smoothly to 1 deep in the forest.
      const core = smoothstep(threshold - 0.06, threshold + 0.14, fn);
      const clearing = smoothstep(0.66, 0.76, clearingNoise.fbm(x / 14, y / 14, 3));
      const cover = core * (1 - clearing * 0.9);
      const canGrow = g !== Ground.Sand && g !== Ground.Marsh;
      if (canGrow && h < cover * 0.92) {
        if (cover > 0.55 && (g === Ground.Grass || g === Ground.Dirt || g === Ground.Meadow || g === Ground.Clay)) ground[i] = Ground.ForestFloor;
        feature[i] = pickTree(biome, speciesNoise.fbm(x / 22, y / 22, 3), h2, elevation[i] / 255);
        continue;
      }
      if (canGrow && core > 0.15 && h < cover * 0.92 + (1 - cover * 0.92) * 0.5) {
        // Undergrowth between the trunks and along forest edges.
        feature[i] = h2 < 0.55 ? Feature.Fern : h2 < 0.75 && biome.warmth > 0.2 ? Feature.BerryBush : Feature.Shrub;
        continue;
      }
      // Open land: lone trees, small copses and thickets.
      const copse = smoothstep(0.7, 0.82, speciesNoise.value(x / 6 + 40, y / 6 + 40));
      if (g === Ground.Marsh && h < 0.33) feature[i] = Feature.Reeds;
      else if (g === Ground.Marsh && h < 0.36) feature[i] = Feature.DeadTree;
      else if ((g === Ground.Grass || g === Ground.Meadow || g === Ground.Dirt) && h < 0.006 + density * 0.012 + copse * 0.35 * Math.max(0.2, density)) {
        feature[i] = h2 < 0.12 && biome.warmth > 0.3 ? Feature.FruitTree : pickTree(biome, speciesNoise.fbm(x / 22, y / 22, 3), hash2(x, y, seed + 5), elevation[i] / 255);
      } else if ((g === Ground.Grass || g === Ground.Meadow || g === Ground.Tundra || g === Ground.Dirt) && h < 0.015 + copse * 0.2 + (1 - density) * 0.01) {
        feature[i] = h2 < 0.3 && biome.warmth > 0.2 ? Feature.BerryBush : Feature.Shrub;
      }
    }
  }

  // Reeds along shallow shores.
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (ground[i] !== Ground.ShallowWater || feature[i]) continue;
      if (biome.warmth < 0.15) continue;
      const besideLand = !isWater(ground[i - 1]) || !isWater(ground[i + 1]) || !isWater(ground[i - W]) || !isWater(ground[i + W]);
      if (besideLand && hash2(x, y, seed + 5) < 0.18 + biome.moisture * 0.2) feature[i] = Feature.Reeds;
    }
  }

  // Minerals: boulders and deposits on rocky ground, clustered in veins.
  const richness = biome.minerals;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const g = ground[i];
      if (g !== Ground.Rock && g !== Ground.Mountain) {
        if ((g === Ground.Grass || g === Ground.Meadow || g === Ground.Tundra || g === Ground.Dirt) && !feature[i] && hash2(x, y, seed + 7) < 0.004) {
          feature[i] = Feature.Boulder;
        }
        continue;
      }
      if (feature[i]) continue;
      const h = hash2(x, y, seed + 11);
      const vein = oreNoise.fbm(x / 7, y / 7, 3);
      const kindNoise = oreNoise.value(x / 23 + 50, y / 23 + 50);
      // A mountain tile is only minable at the cliff edge, so deposits sit near walkable ground.
      const edge = g === Ground.Rock || touches(ground, W, H, x, y, Ground.Rock) || touchesWalkable(ground, W, H, x, y);
      if (!edge) continue;
      if (vein > 0.68 - richness * 0.04) {
        if (kindNoise < 0.38) feature[i] = Feature.IronDeposit;
        else if (kindNoise < 0.6) feature[i] = Feature.CoalDeposit;
        else if (kindNoise > 0.82 && richness > 0.9) feature[i] = Feature.GoldDeposit;
        else feature[i] = Feature.StoneDeposit;
      } else if (g === Ground.Rock && h < 0.07) {
        feature[i] = Feature.Boulder;
      } else if (g === Ground.Rock && h < 0.1 && biome.forest > 0.2) {
        feature[i] = Feature.TreeConifer;
      }
    }
  }

  const landing = findLanding(ground, feature, W, H, rng);
  // Clear a little space around the landing spot for the arrival camp.
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const x = landing.x + dx;
      const y = landing.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (feature[i] && feature[i] !== Feature.IronDeposit && feature[i] !== Feature.CoalDeposit && feature[i] !== Feature.GoldDeposit) {
        if (ground[i] !== Ground.ShallowWater) feature[i] = Feature.None;
      }
    }
  }

  return { width: W, height: H, seed, biome, ground, feature, elevation, fertility, landing };
}

/** Chooses a tree species from the biome, a grove-scale noise value and the height. */
function pickTree(biome: Biome, grove: number, h: number, height: number): Feature {
  if (biome.warmth > 0.8) return h < 0.8 ? Feature.TreeJungle : Feature.TreeBroadleaf;
  // Conifers dominate cold places and high ground; groves of one kind form where the noise says.
  const coniferShare = Math.min(1, biome.conifer + height * 0.4 + (grove - 0.5) * 0.9);
  if (h < coniferShare) return grove > 0.55 && biome.warmth > 0.25 ? Feature.TreePine : Feature.TreeConifer;
  if (biome.warmth < 0.6 && grove < 0.42 && h > 0.6) return Feature.TreeBirch;
  if (h > 0.97) return Feature.FruitTree;
  return Feature.TreeBroadleaf;
}

function touches(ground: Uint8Array, W: number, H: number, x: number, y: number, g: Ground): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (ground[ny * W + nx] === g) return true;
    }
  }
  return false;
}

function touchesWalkable(ground: Uint8Array, W: number, H: number, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const g = ground[ny * W + nx];
      if (g !== Ground.Mountain && g !== Ground.DeepWater) return true;
    }
  }
  return false;
}

/** Manhattan-ish distance to the nearest water tile, capped at maxDist. */
function waterDistance(ground: Uint8Array, W: number, H: number, x: number, y: number, maxDist: number): number {
  for (let d = 1; d <= maxDist; d++) {
    for (let k = -d; k <= d; k++) {
      const pts: Array<[number, number]> = [
        [x + k, y - d], [x + k, y + d], [x - d, y + k], [x + d, y + k],
      ];
      for (const [nx, ny] of pts) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (isWater(ground[ny * W + nx])) return d;
      }
    }
  }
  return maxDist + 1;
}

/** Rivers enter from one map edge and leave by another, meandering around mountains. */
function carveRivers(ground: Uint8Array, elev: Float32Array, moist: Float32Array, W: number, H: number, biome: Biome, rng: Rng): void {
  const meander = new Noise2D(rng.int(1, 1e9));
  let extra = biome.rivers;
  if (biome.riverSize) {
    // The continent's own river crosses the map the way it really runs, as wide as it really is.
    carveMain(ground, elev, moist, W, H, biome, rng, meander);
    extra = Math.max(0, biome.rivers - 1);
  }
  for (let r = 0; r < extra; r++) {
    // Pick entry and exit points on opposite edges, preferring low ground.
    const vertical = rng.chance(0.5);
    const lowestOn = (fixed: number, isRow: boolean): number => {
      let best = W >> 1;
      let bestE = Infinity;
      for (let t = 0; t < 24; t++) {
        const a = rng.int(W * 0.15, W * 0.85);
        const i = isRow ? fixed * W + a : a * W + fixed;
        const e = elev[i] + rng.next() * 0.04;
        if (e < bestE) { bestE = e; best = a; }
      }
      return best;
    };
    let x: number, y: number, tx: number, ty: number;
    if (vertical) {
      x = lowestOn(0, true); y = 0;
      tx = lowestOn(H - 1, true); ty = H - 1;
    } else {
      x = 0; y = lowestOn(0, false);
      tx = W - 1; ty = lowestOn(W - 1, false);
    }
    if (rng.chance(0.5)) { [x, tx] = [tx, x]; [y, ty] = [ty, y]; }
    const radius = biome.moisture > 0.7 ? 1.6 : 1.2;
    const seedOff = rng.range(0, 100);
    // Float position; each step walks one tile along a smoothly bending heading.
    let fx = x;
    let fy = y;
    let steps = 0;
    while (steps++ < W * 4) {
      const remaining = Math.hypot(tx - fx, ty - fy);
      if (remaining < 1.5) {
        paintDisc(ground, moist, W, H, tx, ty, radius);
        break;
      }
      const toTarget = Math.atan2(ty - fy, tx - fx);
      const bend =
        ((meander.fbm(steps / 55 + seedOff, seedOff, 2) - 0.5) * 3.2 + (meander.value(steps / 14 + seedOff, 7) - 0.5) * 0.9) *
        Math.min(1, remaining / 40);
      let ang = toTarget + bend;
      // Steer around high ground: test a few headings, take the lowest.
      let bestAng = ang;
      let bestE = Infinity;
      for (const off of [0, -0.4, 0.4, -0.8, 0.8]) {
        const a = ang + off;
        const nx = Math.round(fx + Math.cos(a) * 4);
        const ny = Math.round(fy + Math.sin(a) * 4);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const e = elev[ny * W + nx] + Math.abs(off) * 0.04;
        if (e < bestE) { bestE = e; bestAng = a; }
      }
      ang = bestAng;
      const nfx = Math.max(0, Math.min(W - 1, fx + Math.cos(ang)));
      const nfy = Math.max(0, Math.min(H - 1, fy + Math.sin(ang)));
      // Fill the tiles between, 4-connected, so the channel has no diagonal gaps.
      let cx = Math.round(fx);
      let cy = Math.round(fy);
      const ex = Math.round(nfx);
      const ey = Math.round(nfy);
      paintDisc(ground, moist, W, H, cx, cy, radius);
      while (cx !== ex || cy !== ey) {
        if (cx !== ex) cx += Math.sign(ex - cx);
        else cy += Math.sign(ey - cy);
        paintDisc(ground, moist, W, H, cx, cy, radius);
      }
      fx = nfx;
      fy = nfy;
    }
  }
}

/** Widths (radius in tiles) of a stream, a river and a great river, and of the deep channel in each. */
const MAIN_WIDTH = [0, 1.2, 2.6, 6];
const MAIN_DEEP = [0, 0, 0.9, 3.6];

function carveMain(ground: Uint8Array, elev: Float32Array, moist: Float32Array, W: number, H: number, biome: Biome, rng: Rng, meander: Noise2D): void {
  const size = biome.riverSize ?? 1;
  const a = biome.riverAngle ?? 0;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  // Through the middle, or off to one side.
  const off = (biome.riverOffset ?? 0) * W;
  const cx = W / 2 - dy * off;
  const cy = H / 2 + dx * off;
  // From where the line enters the map to where it leaves.
  const reach = (sign: number): [number, number] => {
    let t = 0;
    while (true) {
      const x = cx + dx * t * sign;
      const y = cy + dy * t * sign;
      if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return [Math.max(0, Math.min(W - 1, Math.round(x))), Math.max(0, Math.min(H - 1, Math.round(y)))];
      t += 1;
    }
  };
  const [sx, sy] = reach(-1);
  const [ex, ey] = reach(1);
  const radius = MAIN_WIDTH[size];
  const deep = MAIN_DEEP[size];
  const seedOff = rng.range(0, 100);
  const path: Array<[number, number]> = [];
  let fx = sx;
  let fy = sy;
  for (let steps = 0; steps < W * 4; steps++) {
    const remaining = Math.hypot(ex - fx, ey - fy);
    path.push([fx, fy]);
    if (remaining < 1.5) break;
    const toTarget = Math.atan2(ey - fy, ex - fx);
    // Big rivers swing in wide, lazy bends; streams wriggle.
    const scale = size === 3 ? 90 : size === 2 ? 60 : 40;
    const bend = ((meander.fbm(steps / scale + seedOff, seedOff, 2) - 0.5) * (size === 3 ? 2.4 : 3)) * Math.min(1, remaining / 50) * Math.min(1, steps / 20);
    const ang = toTarget + bend;
    fx = Math.max(0, Math.min(W - 1, fx + Math.cos(ang)));
    fy = Math.max(0, Math.min(H - 1, fy + Math.sin(ang)));
  }
  // The width swells and narrows a little along the way.
  const swell = new Noise2D(Math.floor(seedOff * 1000));
  let k = 0;
  for (const [px, py] of path) {
    const r = radius * (0.85 + swell.value(k / 30, 1) * 0.3);
    paintDisc(ground, moist, W, H, Math.round(px), Math.round(py), r);
    if (deep > 0) paintDeep(ground, W, H, Math.round(px), Math.round(py), deep * (0.85 + swell.value(k / 30, 1) * 0.3));
    k++;
  }
  // Fords: shallows where people can wade across a deep river.
  if (deep > 0 && path.length > 20) {
    const fords = size === 3 ? 3 : 2;
    for (let f = 0; f < fords; f++) {
      const at = Math.floor(path.length * ((f + 1) / (fords + 1) + rng.range(-0.08, 0.08)));
      for (let j = Math.max(0, at - 2); j <= Math.min(path.length - 1, at + 2); j++) {
        const [px, py] = path[j];
        const R = Math.ceil(radius + 1);
        for (let oy = -R; oy <= R; oy++)
          for (let ox = -R; ox <= R; ox++) {
            const x = Math.round(px) + ox;
            const y = Math.round(py) + oy;
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            if (ground[y * W + x] === Ground.DeepWater && ox * ox + oy * oy <= R * R) ground[y * W + x] = Ground.ShallowWater;
          }
      }
    }
  }
  // The land along a big river lies low and flat.
  if (size >= 2) {
    for (let i = 0; i < W * H; i++) if (ground[i] === Ground.Rock && moist[i] > 0.85) ground[i] = Ground.Grass;
  }
  void elev;
}

function paintDeep(ground: Uint8Array, W: number, H: number, cx: number, cy: number, radius: number): void {
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      ground[y * W + x] = Ground.DeepWater;
    }
}

function paintDisc(ground: Uint8Array, moist: Float32Array, W: number, H: number, cx: number, cy: number, radius: number): void {
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      paintWater(ground, moist, W, H, cx + dx, cy + dy);
    }
  }
}

function paintWater(ground: Uint8Array, moist: Float32Array, W: number, H: number, x: number, y: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = y * W + x;
  if (ground[i] === Ground.ShallowWater) return;
  if (ground[i] !== Ground.DeepWater) ground[i] = Ground.ShallowWater;
  // Riverbanks are wetter.
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      moist[ni] = Math.min(1, moist[ni] + 0.012 * (5 - Math.max(Math.abs(dx), Math.abs(dy))));
    }
  }
}

/** The first people arrive at a walkable, open spot on a map edge, preferring flat fertile ground. */
function findLanding(ground: Uint8Array, feature: Uint8Array, W: number, H: number, rng: Rng): { x: number; y: number } {
  let best = { x: W >> 1, y: H >> 1 };
  let bestScore = -Infinity;
  for (let t = 0; t < 600; t++) {
    const side = rng.int(0, 4);
    const along = rng.int(12, W - 12);
    const inset = 6;
    const x = side === 0 ? along : side === 1 ? along : side === 2 ? inset : W - 1 - inset;
    const y = side === 0 ? inset : side === 1 ? H - 1 - inset : along;
    let score = 0;
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) { score -= 2; continue; }
        const i = ny * W + nx;
        const g = ground[i];
        if (g === Ground.DeepWater || g === Ground.Mountain) score -= 4;
        else if (g === Ground.ShallowWater) score -= 1.5;
        else if (g === Ground.Grass || g === Ground.Meadow || g === Ground.Dirt) score += 1;
        else if (g === Ground.ForestFloor) score += 0.4;
        if (feature[i]) score -= 0.3;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = { x, y };
    }
  }
  return best;
}
