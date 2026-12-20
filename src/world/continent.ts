import { Noise2D, clamp01, smoothstep } from '../core/noise';
import { Rng, hash2 } from '../core/rng';
import { BIOMES, type Biome, type BiomeId } from './biomes';
import { RACE_LIST, type RaceId } from './races';

/**
 * The continent: one landmass under a single world seed, cold in the north and warm in the
 * south, with mountain chains, rivers running to the sea, and some seventy provinces. The
 * seven peoples hold towns in the lands they like; any unclaimed province can be settled.
 * What a spot is like here (climate, forest, hills, a coast, a river) shapes the local map.
 */

export enum Land {
  Sea = 0,
  Coast = 1,
  Plains = 2,
  Forest = 3,
  Hills = 4,
  Mountains = 5,
  Marsh = 6,
  Snow = 7,
  Steppe = 8,
  Taiga = 9,
  Tundra = 10,
  Jungle = 11,
}
export const LAND_COUNT = 12;
export const landName = (l: Land): string => ['Sea', 'Coast', 'Plains', 'Forest', 'Hills', 'Mountains', 'Marsh', 'Snowfields', 'Steppe', 'Pine forest', 'Tundra', 'Jungle'][l];

export interface Province {
  id: number;
  name: string;
  /** Seed point, in cells. */
  cx: number;
  cy: number;
  cells: number;
  /** Most common kind of land. */
  land: Land;
  biome: BiomeId;
  /** Averages over the province, 0..1. */
  temp: number;
  moist: number;
  /** Shares of the province's cells. */
  forest: number;
  hills: number;
  mountains: number;
  river: boolean;
  coast: boolean;
  /** Id of the town that holds it, or -1 if unclaimed. */
  owner: number;
  neighbors: number[];
}

/** A town of one of the peoples, somewhere on the continent. */
export interface Seat {
  id: number;
  name: string;
  race: RaceId;
  /** 1 hamlet, 2 town, 3 capital city. */
  size: number;
  x: number;
  y: number;
  province: number;
}

/** Where each people likes to live. */
export const HOME_LAND: Record<RaceId, Land[]> = {
  human: [Land.Plains, Land.Coast, Land.Forest],
  elf: [Land.Forest, Land.Jungle],
  dwarf: [Land.Mountains, Land.Hills],
  orc: [Land.Hills, Land.Steppe, Land.Plains],
  goblin: [Land.Forest, Land.Marsh, Land.Jungle],
  ratkin: [Land.Marsh, Land.Coast],
  felari: [Land.Coast, Land.Plains, Land.Steppe, Land.Jungle],
};

/** Town names that sound like their people. */
const TOWN_PARTS: Record<RaceId, [string[], string[]]> = {
  human: [['Ash', 'Bram', 'Cold', 'Dun', 'Elm', 'Fair', 'Grey', 'Hollow', 'Iron', 'Mill', 'Oak', 'Red', 'Stone', 'Thorn', 'West', 'Wych'], ['ford', 'brook', 'wick', 'stead', 'ham', 'bury', 'well', 'gate', 'moor', 'field']],
  elf: [['Ael', 'Cel', 'Ith', 'Lor', 'Mel', 'Sil', 'Thal', 'Yl', 'Ner', 'Quel'], ['adrel', 'thalas', 'indor', 'enwe', 'aris', 'ondë', 'orien', 'uviel']],
  dwarf: [['Khaz', 'Bar', 'Dur', 'Grim', 'Kar', 'Thor', 'Ul', 'Zir', 'Mor', 'Brun'], ['dun', 'grad', 'heim', 'karak', 'dum', 'gol', 'barak', 'zahr']],
  orc: [['Gor', 'Uruk', 'Skar', 'Mog', 'Grak', 'Thrak', 'Bol', 'Zug', 'Krag'], ["'gash", 'mok', 'ruk', 'thar', 'dush', 'grom', 'nak']],
  goblin: [['Snot', 'Grub', 'Muck', 'Nib', 'Rot', 'Fizz', 'Gob', 'Wart', 'Skab'], ['hole', 'warren', 'pit', 'nook', 'den', 'heap', 'burrow']],
  ratkin: [['Skrit', 'Vermin', 'Gnaw', 'Squeal', 'Blight', 'Tik', 'Mire', 'Rust'], ['nest', 'deep', 'sewer', 'warren', 'hollow', 'mire']],
  felari: [['Sha', 'Mira', 'Pur', 'Rha', 'Tas', 'Lyn', 'Nyx', 'Sar'], ['shan', "'ri", 'vael', 'sara', 'tani', 'mau', 'rrin']],
};

export function townName(race: RaceId, seed: number): string {
  const [a, b] = TOWN_PARTS[race];
  return a[Math.floor(hash2(seed, 1, 77) * a.length)] + b[Math.floor(hash2(seed, 2, 77) * b.length)];
}

const PROV_A = ['Ar', 'Bel', 'Cor', 'Dra', 'Esk', 'Fal', 'Gal', 'Hel', 'Ir', 'Kel', 'Lun', 'Mar', 'Nor', 'Os', 'Pel', 'Rav', 'Sar', 'Tor', 'Ul', 'Vor', 'Wen', 'Yr', 'Ast', 'Bri', 'Cael', 'Mor'];
const PROV_B = ['an', 'eth', 'or', 'ia', 'wyn', 'mark', 'dale', 'ros', 'ith', 'en', 'ath', 'uin', 'ell', 'ow'];
const PROV_KIND: Record<Land, string[]> = {
  [Land.Sea]: ['Sea'],
  [Land.Coast]: ['Shore', 'Strand', 'Coast'],
  [Land.Plains]: ['Fields', 'Downs', 'Vale', 'Lowlands'],
  [Land.Forest]: ['Wood', 'Weald', 'Forest'],
  [Land.Hills]: ['Hills', 'Uplands', 'Fells'],
  [Land.Mountains]: ['Peaks', 'Crags', 'Heights'],
  [Land.Marsh]: ['Fen', 'Mire', 'Marshes'],
  [Land.Snow]: ['Icefields', 'Glacier'],
  [Land.Steppe]: ['Steppe', 'Barrens', 'Plain'],
  [Land.Taiga]: ['Pinewood', 'Firs', 'Taiga'],
  [Land.Tundra]: ['Wastes', 'Tundra', 'Frostlands'],
  [Land.Jungle]: ['Wilds', 'Jungle', 'Thickets'],
};

export class Continent {
  readonly W = 200;
  readonly H = 124;
  readonly height: Float32Array;
  readonly temp: Float32Array;
  readonly moist: Float32Array;
  readonly land: Uint8Array;
  readonly river: Uint8Array;
  /** Province id per cell, -1 for sea. */
  readonly province: Int16Array;
  readonly provinces: Province[] = [];
  readonly seats: Seat[] = [];
  readonly seaLevel: number;
  private readonly rng: Rng;

  constructor(readonly seed: number) {
    const { W, H } = this;
    const N = W * H;
    this.rng = new Rng(seed ^ 0xc0471e);
    this.height = new Float32Array(N);
    this.temp = new Float32Array(N);
    this.moist = new Float32Array(N);
    this.land = new Uint8Array(N);
    this.river = new Uint8Array(N);
    this.province = new Int16Array(N).fill(-1);
    const hn = new Noise2D(seed ^ 0x11a1);
    const rn = new Noise2D(seed ^ 0x22b2);
    const wn = new Noise2D(seed ^ 0x33c3);
    const mn = new Noise2D(seed ^ 0x44d4);
    const tn = new Noise2D(seed ^ 0x55e5);
    // Mountain chains run along a few random lines across the land.
    const chains: Array<[number, number, number, number]> = [];
    for (let k = 0; k < 3; k++) chains.push([this.rng.range(0.2, 0.8), this.rng.range(0.2, 0.8), this.rng.range(0, Math.PI), this.rng.range(0.25, 0.5)]);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const u = x / W;
        const v = y / H;
        const wx = u * 3.2 + (wn.fbm(u * 2.5, v * 2.5, 3) - 0.5) * 1.1;
        const wy = v * 2 + (wn.fbm(u * 2.5 + 7, v * 2.5 + 7, 3) - 0.5) * 1.1;
        let h = hn.fbm(wx, wy, 6);
        // Sea all round the edges, with ragged bays.
        const ex = Math.min(u, 1 - u) / 0.5;
        const ey = Math.min(v, 1 - v) / 0.5;
        const edge = Math.min(ex * 1.15, ey * 1.25);
        h = h * 0.75 + smoothstep(0.05, 0.55, edge + (hn.fbm(u * 6, v * 6, 3) - 0.5) * 0.35) * 0.45 - 0.2;
        // Ridges along the chains.
        let chain = 0;
        for (const [cx, cy, a, len] of chains) {
          const dx = u - cx;
          const dy = (v - cy) * (H / W);
          const along = dx * Math.cos(a) + dy * Math.sin(a);
          const across = -dx * Math.sin(a) + dy * Math.cos(a);
          const w = 0.035 + rn.fbm(u * 4, v * 4, 2) * 0.03;
          chain = Math.max(chain, smoothstep(w * 2.2, 0, Math.abs(across)) * smoothstep(len, len * 0.6, Math.abs(along)));
        }
        h += chain * rn.ridged(wx * 1.6, wy * 1.6, 4) * 0.42;
        this.height[i] = h;
      }
    }
    // Sea level: about 42% of the map is water.
    const sorted = Float32Array.from(this.height).sort();
    this.seaLevel = sorted[Math.floor(N * 0.42)];
    const sea = this.seaLevel;
    const landTop = sorted[N - 1];
    // Distance to the sea, for coastal rain and the coast class.
    const seaDist = this.distanceTo((i) => this.height[i] < sea, 24);
    const hillAt = sorted[Math.floor(N * 0.9)];
    const mountAt = sorted[Math.floor(N * 0.965)];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const h = this.height[i];
        const above = Math.max(0, (h - sea) / Math.max(0.01, landTop - sea));
        // Cold north, warm south; heights are colder.
        this.temp[i] = clamp01(0.02 + (y / H) * 0.95 + (tn.fbm(x / 30, y / 30, 3) - 0.5) * 0.22 - above * 0.45);
        this.moist[i] = clamp01(mn.fbm(x / 34, y / 34, 4) * 0.95 - 0.05 + Math.max(0, 1 - seaDist[i] / 18) * 0.25);
        const t = this.temp[i];
        const m = this.moist[i];
        let l: Land;
        if (h < sea) l = Land.Sea;
        else if (h >= mountAt) l = t < 0.28 ? Land.Snow : Land.Mountains;
        else if (h >= hillAt) l = Land.Hills;
        else if (t < 0.08) l = Land.Snow;
        else if (t < 0.17) l = Land.Tundra;
        else if (seaDist[i] <= 1 && h < sea + 0.012) l = Land.Coast;
        else if (m > 0.7 && h < sea + 0.06) l = Land.Marsh;
        else if (t > 0.76 && m > 0.52) l = Land.Jungle;
        else if (m < 0.32 && t > 0.35) l = Land.Steppe;
        else if (m > 0.5) l = t < 0.36 ? Land.Taiga : Land.Forest;
        else l = Land.Plains;
        this.land[i] = l;
      }
    }
    this.carveRivers();
    this.makeProvinces();
    this.placeSeats();
  }

  /** Breadth-first distance (in cells) to the nearest cell matching a test, capped. */
  private distanceTo(test: (i: number) => boolean, cap: number): Uint8Array {
    const { W, H } = this;
    const d = new Uint8Array(W * H).fill(cap);
    const q: number[] = [];
    for (let i = 0; i < W * H; i++)
      if (test(i)) {
        d[i] = 0;
        q.push(i);
      }
    for (let k = 0; k < q.length; k++) {
      const i = q[k];
      if (d[i] >= cap) continue;
      const x = i % W;
      const y = (i / W) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (d[j] > d[i] + 1) {
          d[j] = d[i] + 1;
          q.push(j);
        }
      }
    }
    return d;
  }

  /** Rivers rise in hills and mountains and run downhill to the sea. */
  private carveRivers(): void {
    const { W, H } = this;
    const starts: number[] = [];
    for (let i = 0; i < W * H; i++) if ((this.land[i] === Land.Mountains || this.land[i] === Land.Hills) && hash2(i, 3, this.seed) < 0.05) starts.push(i);
    for (let k = 0; k < 26 && starts.length; k++) {
      let i = starts.splice(this.rng.int(0, starts.length), 1)[0];
      if (this.river[i]) continue;
      const path: number[] = [];
      let ok = false;
      for (let step = 0; step < 500; step++) {
        path.push(i);
        if (this.land[i] === Land.Sea) {
          ok = true;
          break;
        }
        if (this.river[i] && path.length > 1) {
          ok = true; // joins another river
          break;
        }
        const x = i % W;
        const y = (i / W) | 0;
        let next = -1;
        let low = this.height[i] + 0.012;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (path.includes(j)) continue;
          const hj = this.height[j] + hash2(nx, ny, this.seed ^ k) * 0.01;
          if (hj < low) {
            low = hj;
            next = j;
          }
        }
        if (next < 0) break;
        i = next;
      }
      // Rivers too short to matter, or stuck in a hollow, are dropped.
      if (!ok || path.length < 8) continue;
      for (const j of path) if (this.land[j] !== Land.Sea) this.river[j] = 1;
    }
  }

  /** Splits the land into provinces around scattered seed points, with ragged borders. */
  private makeProvinces(): void {
    const { W, H } = this;
    const seeds: Array<[number, number]> = [];
    const step = 13;
    for (let gy = 0; gy < H; gy += step) {
      for (let gx = 0; gx < W; gx += step) {
        for (let t = 0; t < 8; t++) {
          const x = Math.floor(gx + this.rng.range(1, step - 1));
          const y = Math.floor(gy + this.rng.range(1, step - 1));
          if (x >= W || y >= H) continue;
          if (this.land[y * W + x] === Land.Sea) continue;
          seeds.push([x, y]);
          break;
        }
      }
    }
    const warp = new Noise2D(this.seed ^ 0x9f9f);
    const assign = (alive: boolean[]): void => {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (this.land[i] === Land.Sea) continue;
          const px = x + (warp.fbm(x / 9, y / 9, 3) - 0.5) * 9;
          const py = y + (warp.fbm(x / 9 + 30, y / 9 + 30, 3) - 0.5) * 9;
          let best = -1;
          let bestD = Infinity;
          for (let k = 0; k < seeds.length; k++) {
            if (!alive[k]) continue;
            const d = (seeds[k][0] - px) ** 2 + (seeds[k][1] - py) ** 2;
            if (d < bestD) {
              bestD = d;
              best = k;
            }
          }
          this.province[i] = best;
        }
      }
    };
    const alive = seeds.map(() => true);
    assign(alive);
    // Tiny provinces (slivers of coast, islets) fold into their neighbours.
    const count = new Int32Array(seeds.length);
    for (let i = 0; i < W * H; i++) if (this.province[i] >= 0) count[this.province[i]]++;
    let changed = false;
    for (let k = 0; k < seeds.length; k++)
      if (count[k] < 40) {
        alive[k] = false;
        changed = true;
      }
    if (changed) assign(alive);
    // Renumber densely.
    const remap = new Int16Array(seeds.length).fill(-1);
    let n = 0;
    for (let k = 0; k < seeds.length; k++) if (alive[k]) remap[k] = n++;
    for (let i = 0; i < W * H; i++) if (this.province[i] >= 0) this.province[i] = remap[this.province[i]];
    // Islands cut off from their seed stay with it; that is fine for a sketch of the world.
    const landCount: number[][] = Array.from({ length: n }, () => new Array(LAND_COUNT).fill(0));
    const sums = Array.from({ length: n }, () => ({ cells: 0, temp: 0, moist: 0, river: 0, coast: 0 }));
    const nb = Array.from({ length: n }, () => new Set<number>());
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const p = this.province[i];
        if (p < 0) continue;
        const s = sums[p];
        s.cells++;
        s.temp += this.temp[i];
        s.moist += this.moist[i];
        if (this.river[i]) s.river++;
        landCount[p][this.land[i]]++;
        for (const [nx, ny] of [[x + 1, y], [x, y + 1], [x - 1, y], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const q = this.province[ny * W + nx];
          if (q < 0) s.coast++;
          else if (q !== p) nb[p].add(q);
        }
      }
    }
    let id = 0;
    for (let k = 0; k < seeds.length; k++) {
      if (!alive[k]) continue;
      const p = id++;
      const s = sums[p];
      const lc = landCount[p];
      let land = Land.Plains;
      for (let l = 1; l < LAND_COUNT; l++) if (l !== Land.Coast && lc[l] > lc[land]) land = l as Land;
      const share = (...ls: Land[]): number => ls.reduce((a, l) => a + lc[l], 0) / Math.max(1, s.cells);
      const prov: Province = {
        id: p,
        name: '',
        cx: seeds[k][0],
        cy: seeds[k][1],
        cells: s.cells,
        land,
        biome: 'temperate',
        temp: s.temp / Math.max(1, s.cells),
        moist: s.moist / Math.max(1, s.cells),
        forest: share(Land.Forest, Land.Taiga, Land.Jungle),
        hills: share(Land.Hills),
        mountains: share(Land.Mountains, Land.Snow),
        river: s.river >= 3,
        coast: s.coast >= 4,
        owner: -1,
        neighbors: [...nb[p]],
      };
      prov.biome = this.biomeOf(prov, lc);
      const kinds = PROV_KIND[land];
      const nm = PROV_A[Math.floor(hash2(p, 1, this.seed) * PROV_A.length)] + PROV_B[Math.floor(hash2(p, 2, this.seed) * PROV_B.length)];
      prov.name = `${nm} ${kinds[Math.floor(hash2(p, 3, this.seed) * kinds.length)]}`;
      // The seed point might have been swallowed; move it to a cell of its own.
      if (this.province[prov.cy * W + prov.cx] !== p) {
        for (let i = 0; i < W * H; i++)
          if (this.province[i] === p) {
            prov.cx = i % W;
            prov.cy = (i / W) | 0;
            break;
          }
      }
      this.provinces.push(prov);
    }
  }

  /** The kind of settlement site a province makes. */
  private biomeOf(p: Province, lc: number[]): BiomeId {
    const s = (l: Land): number => lc[l] / Math.max(1, p.cells);
    if (s(Land.Tundra) + s(Land.Snow) > 0.4 || p.temp < 0.16) return 'tundra';
    if (p.mountains > 0.25) return 'alpine';
    if (p.hills + p.mountains > 0.3) return 'highlands';
    if (s(Land.Marsh) > 0.28) return 'marsh';
    if (s(Land.Taiga) > 0.35 || (p.temp < 0.33 && p.forest > 0.3)) return 'taiga';
    if (s(Land.Jungle) > 0.3 || p.temp > 0.8) return 'subtropical';
    if (s(Land.Steppe) > 0.35) return 'steppe';
    if (p.coast && s(Land.Coast) + 0.1 > 0.15) return 'coast';
    if (p.forest > 0.38) return 'temperate';
    return 'grassland';
  }

  /** Each people's capital, then lesser towns, in the lands they like. */
  private placeSeats(): void {
    const { W, H } = this;
    const races = RACE_LIST.map((r) => r.id);
    for (const size of [3, 2, 1]) {
      for (const race of races) {
        let best: { x: number; y: number; score: number } | null = null;
        const kin = this.seats.filter((s) => s.race === race);
        for (let t = 0; t < 400; t++) {
          const x = this.rng.int(3, W - 3);
          const y = this.rng.int(3, H - 3);
          const i = y * W + x;
          const l = this.land[i] as Land;
          if (l === Land.Sea || l === Land.Snow) continue;
          const p = this.province[i];
          if (p < 0 || this.provinces[p].owner >= 0) continue;
          if (this.seats.some((o) => Math.hypot(o.x - x, o.y - y) < 15)) continue;
          let score = HOME_LAND[race].includes(l) ? 4 : 0;
          if (this.river[i]) score += 1;
          if (race === 'dwarf' && this.provinces[p].mountains > 0.1) score += 2;
          if (race !== 'dwarf' && (l === Land.Mountains || l === Land.Tundra)) score -= 3;
          // Kin live in a loose cluster: lesser towns not too far from the capital.
          for (const k of kin) score -= Math.max(0, Math.hypot(k.x - x, k.y - y) - 30) / 10;
          score += this.rng.next() * 1.5;
          if (!best || score > best.score) best = { x, y, score };
        }
        if (!best) continue;
        const id = this.seats.length;
        const p = this.province[best.y * W + best.x];
        this.seats.push({ id, name: townName(race, this.seed + id * 131), race, size, x: best.x, y: best.y, province: p });
        this.provinces[p].owner = id;
      }
    }
  }

  provinceAt(x: number, y: number): Province | null {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return null;
    const p = this.province[Math.floor(y) * this.W + Math.floor(x)];
    return p >= 0 ? this.provinces[p] : null;
  }

  /** Why a cell can't be settled, or null if it can. */
  settleProblem(x: number, y: number): string | null {
    const p = this.provinceAt(x, y);
    if (!p) return 'That is open sea.';
    if (p.owner >= 0) {
      const s = this.seats[p.owner];
      return `${p.name} belongs to ${s.name} (${s.race === 'elf' ? 'elves' : s.race === 'dwarf' ? 'dwarves' : `${s.race}s`}).`;
    }
    const l = this.land[Math.floor(y) * this.W + Math.floor(x)] as Land;
    if (l === Land.Mountains || l === Land.Snow) return 'Too steep and bare to settle: pick lower ground.';
    return null;
  }

  /** A good place to start: unclaimed, mild, fertile, near the founder's own people. */
  suggest(founder: RaceId): { x: number; y: number } {
    const { W } = this;
    let best = { x: this.provinces[0]?.cx ?? 100, y: this.provinces[0]?.cy ?? 60, score: -Infinity };
    for (const p of this.provinces) {
      if (p.owner >= 0) continue;
      const i = p.cy * W + p.cx;
      const l = this.land[i] as Land;
      if (l === Land.Mountains || l === Land.Snow || l === Land.Sea) continue;
      const mild = 1 - Math.abs(p.temp - 0.55) * 2.2;
      const kin = Math.min(...this.seats.filter((s) => s.race === founder).map((s) => Math.hypot(s.x - p.cx, s.y - p.cy)));
      const score = mild * 3 + (p.river ? 1 : 0) + p.forest - Math.abs(kin - 22) / 15 + (BIOMES[p.biome].difficulty === 'Easy' ? 1 : 0);
      if (score > best.score) best = { x: p.cx, y: p.cy, score };
    }
    return { x: best.x, y: best.y };
  }

  /**
   * The settlement site at a cell, as a biome for the local map: the province's kind of land,
   * tuned by what is actually around this spot.
   */
  siteBiome(x: number, y: number): Biome {
    const { W, H } = this;
    const p = this.provinceAt(x, y);
    const base = BIOMES[p?.biome ?? 'temperate'];
    // Look at the land within a few cells.
    let n = 0;
    let temp = 0;
    let moist = 0;
    let trees = 0;
    let rough = 0;
    let rivers = 0;
    let seaX = 0;
    let seaY = 0;
    let seaN = 0;
    let mX = 0;
    let mY = 0;
    let mN = 0;
    const R = 4;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || dx * dx + dy * dy > R * R) continue;
        const i = ny * W + nx;
        const l = this.land[i] as Land;
        if (l === Land.Sea) {
          if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) {
            seaX += dx;
            seaY += dy;
            seaN++;
          }
          continue;
        }
        n++;
        temp += this.temp[i];
        moist += this.moist[i];
        if (l === Land.Forest || l === Land.Taiga || l === Land.Jungle) trees++;
        if (l === Land.Hills) rough += 0.6;
        if (l === Land.Mountains || l === Land.Snow) {
          rough += 1;
          mX += dx;
          mY += dy;
          mN++;
        }
        if (this.river[i] && Math.abs(dx) <= 1 && Math.abs(dy) <= 1) rivers = 1;
      }
    }
    n = Math.max(1, n);
    const t = temp / n;
    const winter = clamp01((0.62 - t) / 0.5);
    const b: Biome = {
      ...base,
      warmth: t,
      moisture: clamp01(base.moisture * 0.5 + (moist / n) * 0.5),
      forest: clamp01(base.forest * 0.4 + (trees / n) * 0.75),
      ruggedness: clamp01(base.ruggedness * 0.5 + (rough / n) * 0.9),
      winter: base.id === 'subtropical' ? 0 : Math.max(0, Math.min(1, winter)),
      rivers: Math.max(rivers, base.id === 'marsh' || base.id === 'subtropical' ? 2 : 0),
      seaCoast: seaN > 0,
    };
    if (seaN) b.seaAngle = Math.atan2(seaY, seaX);
    if (mN) b.mountainAngle = Math.atan2(mY, mX);
    // A lowland site with no river nearby still gets a stream now and then.
    if (!b.rivers && hash2(x, y, this.seed) < 0.3 && b.moisture > 0.35 && b.winter < 0.85) b.rivers = 1;
    b.difficulty = b.winter > 0.85 ? 'Very hard' : b.winter > 0.6 || b.moisture < 0.25 ? 'Hard' : b.ruggedness > 0.55 || b.moisture > 0.85 ? 'Normal' : 'Easy';
    return b;
  }

  /** A seed for the local map, from the world seed and the spot. */
  siteSeed(x: number, y: number): number {
    return (Math.floor(hash2(x, y, this.seed) * 2 ** 31) ^ this.seed) >>> 0;
  }
}
