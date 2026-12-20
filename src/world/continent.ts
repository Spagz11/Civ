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
  Lake = 12,
}
export const LAND_COUNT = 13;
export const landName = (l: Land): string => ['Sea', 'Coast', 'Plains', 'Forest', 'Hills', 'Mountains', 'Marsh', 'Snowfields', 'Steppe', 'Pine forest', 'Tundra', 'Jungle', 'Lake'][l];
/** The current version of the continent generator. */
export const WORLD_GEN = 2;
export const isWaterLand = (l: number): boolean => l === Land.Sea || l === Land.Lake;

/** How much rain must gather before it runs as a stream, a river, a great river. */
/** The continent's size in cells, and how much bigger it is than the old 200 x 124 one. */
const CW = 300;
const CH = 186;
const AREA = (CW * CH) / (200 * 124);
const STREAM = 75 * AREA;
const RIVER = 230 * AREA;
const GREAT_RIVER = 760 * AREA;
export const RIVER_NAMES = ['', 'A stream', 'A river', 'A great river'];

export type ShapeKind = 'heartland' | 'coast' | 'gulf' | 'inlandSea' | 'riverlands' | 'island';
/** The lie of the land across the whole world map. */
export interface WorldShape {
  kind: ShapeKind;
  /** Map sides open to the ocean: 0 north, 1 east, 2 south, 3 west. */
  seaSides: number[];
  /** How far the sea reaches in from its side, as a share of the map. */
  seaDepth: number;
  /** Share of the map under water. */
  water: number;
  /** River lands: which end the great river runs toward (1 east or south, 0 west or north). */
  mouth: number;
  name: string;
}
const SIDE_NAMES = ['north', 'east', 'south', 'west'];

function pickShape(rng: Rng): WorldShape {
  const roll = rng.next();
  const side = rng.int(0, 4);
  const mouth = rng.int(0, 2);
  if (roll < 0.2) return { kind: 'heartland', seaSides: [], seaDepth: 0, water: 0.035, mouth, name: 'Landlocked heartland: rivers and lakes, no sea' };
  if (roll < 0.42) return { kind: 'coast', seaSides: [side], seaDepth: rng.range(0.22, 0.34), water: 0.2, mouth, name: `Mainland with a coast to the ${SIDE_NAMES[side]}` };
  if (roll < 0.56) {
    const other = (side + (rng.chance(0.5) ? 1 : 3)) % 4;
    return { kind: 'gulf', seaSides: [side, other], seaDepth: rng.range(0.2, 0.3), water: 0.3, mouth, name: `Coasts to the ${SIDE_NAMES[side]} and ${SIDE_NAMES[other]}` };
  }
  if (roll < 0.68) return { kind: 'inlandSea', seaSides: [], seaDepth: 0, water: 0.16, mouth, name: 'Lands around an inland sea' };
  if (roll < 0.88) {
    const sea = rng.chance(0.5);
    return { kind: 'riverlands', seaSides: [], seaDepth: 0, water: sea ? 0.06 : 0.03, mouth, name: 'A great river valley' };
  }
  return { kind: 'island', seaSides: [], seaDepth: 0, water: 0.42, mouth, name: 'An island continent' };
}

/** A binary min-heap of cell indices by priority. */
class MinHeap {
  private readonly ids: Int32Array;
  private readonly pri: Float32Array;
  size = 0;
  constructor(cap: number) {
    this.ids = new Int32Array(cap);
    this.pri = new Float32Array(cap);
  }
  push(id: number, p: number): void {
    let k = this.size++;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (this.pri[up] <= p) break;
      this.ids[k] = this.ids[up];
      this.pri[k] = this.pri[up];
      k = up;
    }
    this.ids[k] = id;
    this.pri[k] = p;
  }
  pop(): number {
    const top = this.ids[0];
    const id = this.ids[--this.size];
    const p = this.pri[this.size];
    let k = 0;
    while (true) {
      let c = 2 * k + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && this.pri[c + 1] < this.pri[c]) c++;
      if (this.pri[c] >= p) break;
      this.ids[k] = this.ids[c];
      this.pri[k] = this.pri[c];
      k = c;
    }
    this.ids[k] = id;
    this.pri[k] = p;
    return top;
  }
}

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
  /** Borders a lake. */
  lake: boolean;
  /** Biggest river through it: 0 none, 1 stream, 2 river, 3 great river. */
  riverSize: number;
  /** Id of the town that stands in it, or -1. */
  owner: number;
  /** Id of the kingdom whose land it is, or -1 for wild land anyone may settle. */
  realm: number;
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
  kingdom: number;
}

/** One of the realms of the continent: a people's capital, its towns and its land. */
export interface Kingdom {
  id: number;
  name: string;
  race: RaceId;
  color: string;
  capital: number;
  seats: number[];
  provinces: number[];
}

/** What each people calls its realm. */
const REALM_TITLES: Record<RaceId, string[]> = {
  human: ['Kingdom', 'Duchy', 'March', 'Free Cities'],
  elf: ['Elvenrealm', 'Court', 'Greenwood'],
  dwarf: ['Hold', 'Underkingdom', 'Deephold'],
  orc: ['Horde', 'Warclan', 'Khanate'],
  goblin: ['Gobbery', 'Warren League', 'Scrapclans'],
  ratkin: ['Swarm', 'Nest League', 'Undercity'],
  felari: ['Pride', 'Sultanate', 'Sun Court'],
};

/** Banner colors for the kingdoms, muted to sit on the map. */
const REALM_COLORS = [
  '#c8553d', '#d8a04a', '#7aa04a', '#4a8aa8', '#8a5aa8', '#c87a9a', '#5aa890', '#b0b05a', '#a8683a', '#6a7ac8',
  '#d07050', '#90c060', '#c0a8e0', '#e0c060', '#60b0c0', '#b05a5a', '#a0a0a0', '#d890b0', '#70d0a0', '#c09060',
  '#8090e0', '#e08860', '#90a040', '#b070c0',
];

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
  [Land.Lake]: ['Lakes', 'Waters', 'Meres'],
};

export class Continent {
  readonly W = CW;
  readonly H = CH;
  readonly height: Float32Array;
  readonly temp: Float32Array;
  readonly moist: Float32Array;
  readonly land: Uint8Array;
  /** River size per cell: 0 none, 1 stream, 2 river, 3 great river. */
  readonly river: Uint8Array;
  /** Rain gathered upstream of each cell. */
  readonly flow: Float32Array;
  readonly shape: WorldShape;
  /** Province id per cell, -1 for sea. */
  readonly province: Int16Array;
  readonly provinces: Province[] = [];
  readonly seats: Seat[] = [];
  readonly seaLevel: number;
  private readonly rng: Rng;

  /**
   * gen: which version of the generator made this world, so a saved game keeps its continent.
   * 1: kingdoms of 3-8 provinces. 2: smaller kingdoms and wide frontiers left wild for settlers.
   */
  constructor(
    readonly seed: number,
    readonly gen = WORLD_GEN,
  ) {
    const { W, H } = this;
    const N = W * H;
    this.rng = new Rng(seed ^ 0xc0471e);
    this.height = new Float32Array(N);
    this.temp = new Float32Array(N);
    this.moist = new Float32Array(N);
    this.land = new Uint8Array(N).fill(Land.Plains);
    this.river = new Uint8Array(N);
    this.flow = new Float32Array(N);
    this.province = new Int16Array(N).fill(-1);
    this.shape = pickShape(this.rng);
    // Each world lies at its own latitude: some reach the ice, some barely know snow.
    const lat = this.rng.range(-0.06, 0.24);
    const hn = new Noise2D(seed ^ 0x11a1);
    const rn = new Noise2D(seed ^ 0x22b2);
    const wn = new Noise2D(seed ^ 0x33c3);
    const mn = new Noise2D(seed ^ 0x44d4);
    const tn = new Noise2D(seed ^ 0x55e5);
    const sn = new Noise2D(seed ^ 0x66f6);
    const shape = this.shape;
    // Mountain chains run along a few random lines across the land.
    const chains: Array<[number, number, number, number]> = [];
    const nChains = this.rng.int(2, 5);
    for (let k = 0; k < nChains; k++) chains.push([this.rng.range(0.15, 0.85), this.rng.range(0.15, 0.85), this.rng.range(0, Math.PI), this.rng.range(0.2, 0.5)]);
    // The great river's valley, for river lands: a bending line from one edge to the far one.
    const valley = this.rng.chance(0.5) ? 0 : 1; // 0 runs west-east, 1 north-south
    const valleyAt = this.rng.range(0.35, 0.65);
    const inland = { x: this.rng.range(0.38, 0.62), y: this.rng.range(0.4, 0.6), rx: this.rng.range(0.18, 0.3), ry: this.rng.range(0.2, 0.32) };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const u = x / W;
        const v = y / H;
        const wx = u * 3.2 + (wn.fbm(u * 2.5, v * 2.5, 3) - 0.5) * 1.1;
        const wy = v * 2 + (wn.fbm(u * 2.5 + 7, v * 2.5 + 7, 3) - 0.5) * 1.1;
        let h = hn.fbm(wx, wy, 6);
        const rag = (sn.fbm(u * 6, v * 6, 3) - 0.5) * 0.3;
        if (shape.kind === 'island') {
          // Sea all round the edges, with ragged bays.
          const ex = Math.min(u, 1 - u) / 0.5;
          const ey = Math.min(v, 1 - v) / 0.5;
          const edge = Math.min(ex * 1.15, ey * 1.25);
          h = h * 0.75 + smoothstep(0.05, 0.55, edge + rag * 1.15) * 0.45 - 0.2;
        } else {
          // The land runs on past the map's edges, except where a sea lies.
          h = h * 0.8 + 0.1;
          for (const side of shape.seaSides) {
            const d = side === 0 ? v : side === 1 ? 1 - u : side === 2 ? 1 - v : u;
            h -= smoothstep(shape.seaDepth, 0, d + rag) * 0.5;
            // The land slopes gently down toward the sea, so rivers find it.
            h -= (1 - d) * 0.06;
          }
          if (shape.kind === 'inlandSea') {
            const dx = (u - inland.x) / inland.rx;
            const dy = (v - inland.y) / inland.ry;
            h -= smoothstep(1.15, 0.2, Math.hypot(dx, dy) + rag * 1.6) * 0.42;
          }
          if (shape.kind === 'riverlands') {
            const along = valley === 0 ? u : v;
            const across = (valley === 0 ? v : u) - valleyAt - (rn.fbm(along * 2.2, 3.3, 3) - 0.5) * 0.45;
            h -= smoothstep(0.22, 0, Math.abs(across)) * 0.16;
            // The whole basin slopes down to the valley floor, and the valley falls toward its mouth.
            h -= (0.5 - Math.min(0.5, Math.abs(across))) * 0.22;
            h -= (shape.mouth === 1 ? along : 1 - along) * 0.22;
          }
        }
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
    // Sea level: the share of the map under water depends on the shape of the world.
    const sorted = Float32Array.from(this.height).sort();
    this.seaLevel = sorted[Math.floor(N * shape.water)];
    const sea = this.seaLevel;
    const landTop = sorted[N - 1];
    if (shape.kind === 'riverlands') {
      // The great river's bed: a channel down the valley floor, falling steadily to its mouth.
      const len = valley === 0 ? W : H;
      for (let t = 0; t < len; t++) {
        const along = t / len;
        const across = valleyAt + (rn.fbm(along * 2.2, 3.3, 3) - 0.5) * 0.45;
        const c = Math.round(across * (valley === 0 ? H : W));
        const toMouth = shape.mouth === 1 ? 1 - along : along;
        for (let o = -1; o <= 1; o++) {
          const x = valley === 0 ? t : c + o;
          const y = valley === 0 ? c + o : t;
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const i = y * W + x;
          this.height[i] = Math.min(this.height[i], sea + 0.004 + toMouth * 0.05 + Math.abs(o) * 0.003);
        }
      }
    }
    this.classifyWater();
    // Distance to open water, for coastal rain and the coast class.
    const seaDist = this.distanceTo((i) => this.land[i] === Land.Sea, 24);
    const lakeDist = this.distanceTo((i) => this.land[i] === Land.Lake, 10);
    const hillAt = sorted[Math.floor(N * 0.9)];
    const mountAt = sorted[Math.floor(N * 0.965)];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const h = this.height[i];
        const above = Math.max(0, (h - sea) / Math.max(0.01, landTop - sea));
        // Cold north, warm south; heights are colder; far from the sea, summers and winters bite harder.
        const inlandness = shape.seaSides.length || shape.kind === 'island' ? 0 : 0.04;
        this.temp[i] = clamp01(0.02 + lat + (y / H) * 0.9 + (tn.fbm(x / 30, y / 30, 3) - 0.5) * 0.22 - above * 0.45 - inlandness);
        this.moist[i] = clamp01(mn.fbm(x / 34, y / 34, 4) * 0.95 - 0.05 + Math.max(0, 1 - seaDist[i] / 18) * 0.25 + Math.max(0, 1 - lakeDist[i] / 6) * 0.1);
        if (this.land[i] === Land.Sea || this.land[i] === Land.Lake) continue;
        const t = this.temp[i];
        const m = this.moist[i];
        let l: Land;
        if (h >= mountAt) l = t < 0.28 ? Land.Snow : Land.Mountains;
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
    this.drain();
    this.makeProvinces();
    this.placeSeats();
  }

  /** Open water below sea level: seas where it reaches a sea coast or spreads wide, lakes otherwise. */
  private classifyWater(): void {
    const { W, H } = this;
    const N = W * H;
    const comp = new Int32Array(N).fill(-1);
    const seaSides = this.shape.kind === 'island' ? [0, 1, 2, 3] : this.shape.seaSides;
    for (let s = 0; s < N; s++) {
      if (comp[s] >= 0 || this.height[s] >= this.seaLevel) continue;
      const cells: number[] = [s];
      comp[s] = s;
      let open = false;
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k];
        const x = i % W;
        const y = (i / W) | 0;
        if ((y === 0 && seaSides.includes(0)) || (x === W - 1 && seaSides.includes(1)) || (y === H - 1 && seaSides.includes(2)) || (x === 0 && seaSides.includes(3))) open = true;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (comp[j] >= 0 || this.height[j] >= this.seaLevel) continue;
          comp[j] = s;
          cells.push(j);
        }
      }
      // Small hollows become lakes; a wide one, or one open to the ocean, is a sea.
      const kind = open || cells.length >= 700 * AREA ? Land.Sea : Land.Lake;
      for (const i of cells) this.land[i] = kind;
    }
  }

  /**
   * Water runs downhill: every patch of land drains, through its neighbours, to a lake, the sea
   * or off the map's edge. Hollows fill up into lakes. Where enough rain gathers, it runs as a
   * stream, a river or, where a great basin drains, a great river.
   */
  private drain(): void {
    const { W, H } = this;
    const N = W * H;
    const filled = new Float32Array(N);
    const down = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    const order: number[] = [];
    const heap = new MinHeap(N);
    const isWater = (i: number): boolean => this.land[i] === Land.Sea || this.land[i] === Land.Lake;
    for (let i = 0; i < N; i++) {
      const x = i % W;
      const y = (i / W) | 0;
      if (isWater(i) || x === 0 || y === 0 || x === W - 1 || y === H - 1) {
        filled[i] = this.height[i];
        done[i] = 1;
        heap.push(i, filled[i]);
      }
    }
    while (heap.size) {
      const i = heap.pop();
      order.push(i);
      const x = i % W;
      const y = (i / W) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (done[j]) continue;
        done[j] = 1;
        // A little jitter makes water wander across flats instead of running in straight lines.
        filled[j] = Math.max(this.height[j] + hash2(nx, ny, this.seed + 17) * 0.004, filled[i] + 1e-5);
        down[j] = i;
        heap.push(j, filled[j]);
      }
    }
    // Hollows deep enough, in country wet enough, hold lakes.
    for (let i = 0; i < N; i++) {
      if (isWater(i) || filled[i] - this.height[i] < 0.014 || this.moist[i] < 0.3) continue;
      const l = this.land[i];
      if (l === Land.Mountains || l === Land.Snow) continue;
      this.land[i] = Land.Lake;
    }
    // Rain gathers downstream.
    // Frozen land and dry land give little water.
    for (let i = 0; i < N; i++) this.flow[i] = isWater(i) ? 0 : (0.25 + this.moist[i] * 1.2) * (this.temp[i] < 0.12 ? 0.25 : this.temp[i] < 0.2 ? 0.6 : 1);
    for (let k = order.length - 1; k >= 0; k--) {
      const i = order[k];
      const d = down[i];
      if (d >= 0 && !isWater(i)) this.flow[d] += this.flow[i];
    }
    for (let i = 0; i < N; i++) {
      if (isWater(i)) continue;
      const f = this.flow[i];
      this.river[i] = f >= GREAT_RIVER ? 3 : f >= RIVER ? 2 : f >= STREAM ? 1 : 0;
    }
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


  /** Splits the land into provinces around scattered seed points, with ragged borders. */
  private makeProvinces(): void {
    const { W, H } = this;
    const seeds: Array<[number, number]> = [];
    const step = 17;
    for (let gy = 0; gy < H; gy += step) {
      for (let gx = 0; gx < W; gx += step) {
        for (let t = 0; t < 8; t++) {
          const x = Math.floor(gx + this.rng.range(1, step - 1));
          const y = Math.floor(gy + this.rng.range(1, step - 1));
          if (x >= W || y >= H) continue;
          if (isWaterLand(this.land[y * W + x])) continue;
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
          if (isWaterLand(this.land[i])) continue;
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
      if (count[k] < 40 * AREA) {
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
    const sums = Array.from({ length: n }, () => ({ cells: 0, temp: 0, moist: 0, river: 0, coast: 0, lake: 0, bigRiver: 0 }));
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
        s.bigRiver = Math.max(s.bigRiver, this.river[i]);
        landCount[p][this.land[i]]++;
        for (const [nx, ny] of [[x + 1, y], [x, y + 1], [x - 1, y], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const q = this.province[ny * W + nx];
          if (q < 0) {
            if (this.land[ny * W + nx] === Land.Sea) s.coast++;
            else s.lake++;
          } else if (q !== p) nb[p].add(q);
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
        lake: s.lake >= 4,
        riverSize: s.river >= 3 ? s.bigRiver : 0,
        owner: -1,
        realm: -1,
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

  readonly kingdoms: Kingdom[] = [];
  /** Roads between the towns: 1 on a road cell. */
  readonly road: Uint8Array = new Uint8Array(CW * CH);

  /**
   * The kingdoms: about twenty capitals, each in lands its people like, spread apart. Each grows
   * a territory of neighbouring provinces, raises a few more towns in it, and roads join each
   * town to its capital and each capital to its nearest neighbours. Wild land is left between.
   */
  private placeSeats(): void {
    const { W, H } = this;
    const races = RACE_LIST.map((r) => r.id);
    const nK = this.rng.int(18, 23);
    // Every people has at least two realms; the rest go by chance.
    const kRaces: RaceId[] = [...races, ...races];
    while (kRaces.length < nK) kRaces.push(races[this.rng.int(0, races.length)]);
    for (let k = kRaces.length - 1; k > 0; k--) {
      const j = this.rng.int(0, k + 1);
      [kRaces[k], kRaces[j]] = [kRaces[j], kRaces[k]];
    }
    const siteScore = (race: RaceId, x: number, y: number): number => {
      const i = y * W + x;
      const l = this.land[i] as Land;
      let score = HOME_LAND[race].includes(l) ? 4 : 0;
      if (this.river[i]) score += 1;
      const p = this.province[i];
      if (race === 'dwarf' && p >= 0 && this.provinces[p].mountains > 0.1) score += 2;
      if (race !== 'dwarf' && (l === Land.Mountains || l === Land.Tundra)) score -= 3;
      return score + this.rng.next() * 1.5;
    };
    const openCell = (x: number, y: number): boolean => {
      const l = this.land[y * W + x] as Land;
      return !isWaterLand(l) && l !== Land.Snow && this.province[y * W + x] >= 0;
    };
    // Frontiers first: wide stretches of good, mild land that no kingdom may take, so settlers
    // always have real room between the realms. Each is a province and its neighbours.
    const FRONTIER = -2;
    const goodLand = (pr: Province): boolean => pr.land !== Land.Mountains && pr.land !== Land.Snow && pr.land !== Land.Tundra && pr.mountains < 0.35;
    const fronts: Province[] = [];
    const wantFronts = this.gen >= 2 ? this.rng.int(7, 11) : 0;
    const byMild = (wantFronts ? this.provinces : [])
      .filter(goodLand)
      .map((pr) => ({ pr, s: 1 - Math.abs(pr.temp - 0.55) * 2 + this.rng.next() * 0.8 + (pr.river ? 0.2 : 0) }))
      .sort((a, b) => b.s - a.s);
    for (let gap = 40; fronts.length < wantFronts && gap >= 20; gap -= 5) {
      for (const { pr } of byMild) {
        if (fronts.length >= wantFronts) break;
        if (pr.realm !== -1 || fronts.some((f) => Math.hypot(f.cx - pr.cx, f.cy - pr.cy) < gap)) continue;
        fronts.push(pr);
        pr.realm = FRONTIER;
        for (const n of pr.neighbors) if (goodLand(this.provinces[n])) this.provinces[n].realm = FRONTIER;
      }
    }
    // Capitals, well apart; the spacing relaxes if the land is crowded.
    let spacing = 30;
    for (const race of kRaces) {
      let best: { x: number; y: number; score: number } | null = null;
      for (let tries = 0; tries < 3 && !best; tries++, spacing *= 0.8) {
        for (let t = 0; t < 700; t++) {
          const x = this.rng.int(3, W - 3);
          const y = this.rng.int(3, H - 3);
          if (!openCell(x, y)) continue;
          const p = this.province[y * W + x];
          if (this.provinces[p].realm !== -1) continue;
          if (this.seats.some((o) => Math.hypot(o.x - x, o.y - y) < spacing)) continue;
          const score = siteScore(race, x, y);
          if (!best || score > best.score) best = { x, y, score };
        }
      }
      if (!best) continue;
      const id = this.kingdoms.length;
      const seatId = this.seats.length;
      const p = this.province[best.y * W + best.x];
      const cap = townName(race, this.seed + seatId * 131);
      const titles = REALM_TITLES[race];
      this.seats.push({ id: seatId, name: cap, race, size: 3, x: best.x, y: best.y, province: p, kingdom: id });
      this.kingdoms.push({ id, name: `${titles[Math.floor(hash2(id, 7, this.seed) * titles.length)]} of ${cap}`, race, color: REALM_COLORS[id % REALM_COLORS.length], capital: seatId, seats: [seatId], provinces: [p] });
      this.provinces[p].owner = seatId;
      this.provinces[p].realm = id;
    }
    // Territories grow a province at a time, in turns, until each reaches its size; a good share
    // of the land stays wild for settlers.
    const landProvs = this.provinces.length;
    const maxHeld = Math.floor(landProvs * (this.gen >= 2 ? 0.4 : 0.6));
    const target = this.kingdoms.map(() => (this.gen >= 2 ? this.rng.int(2, 6) : this.rng.int(3, 9)));
    let held = this.kingdoms.length;
    for (let grew = true; grew && held < maxHeld; ) {
      grew = false;
      for (const k of this.kingdoms) {
        if (k.provinces.length >= target[k.id] || held >= maxHeld) continue;
        const capSeat = this.seats[k.capital];
        let bestP = -1;
        let bestS = -Infinity;
        for (const q of k.provinces) {
          for (const n of this.provinces[q].neighbors) {
            const pr = this.provinces[n];
            if (pr.realm !== -1) continue;
            const d = Math.hypot(pr.cx - capSeat.x, pr.cy - capSeat.y);
            const s2 = -d / 10 + (HOME_LAND[k.race].includes(pr.land) ? 1.5 : 0) - pr.mountains * 2 + hash2(n, k.id, this.seed) * 0.8;
            if (s2 > bestS) {
              bestS = s2;
              bestP = n;
            }
          }
        }
        if (bestP < 0) continue;
        this.provinces[bestP].realm = k.id;
        k.provinces.push(bestP);
        held++;
        grew = true;
      }
    }
    for (const pr of this.provinces) if (pr.realm === FRONTIER) pr.realm = -1;
    // More towns in each realm: a town, then hamlets, each in its own province.
    for (const k of this.kingdoms) {
      const extra = Math.min(3, 1 + Math.floor(k.provinces.length / 3));
      const spots = k.provinces.filter((q) => this.provinces[q].owner < 0);
      for (let n = 0; n < extra && spots.length; n++) {
        const q = spots.splice(this.rng.int(0, spots.length), 1)[0];
        let best: { x: number; y: number; score: number } | null = null;
        for (let i = 0; i < W * H; i++) {
          if (this.province[i] !== q) continue;
          const x = i % W;
          const y = (i / W) | 0;
          if (!openCell(x, y) || hash2(x, y, this.seed + 17) > 0.25) continue;
          if (this.seats.some((o) => Math.hypot(o.x - x, o.y - y) < 9)) continue;
          const score = siteScore(k.race, x, y);
          if (!best || score > best.score) best = { x, y, score };
        }
        if (!best) continue;
        const seatId = this.seats.length;
        this.seats.push({ id: seatId, name: townName(k.race, this.seed + seatId * 131), race: k.race, size: n === 0 ? 2 : 1, x: best.x, y: best.y, province: q, kingdom: k.id });
        k.seats.push(seatId);
        this.provinces[q].owner = seatId;
      }
    }
    this.buildRoads();
  }

  /** Roads: each town to its capital, and each capital to its two nearest. */
  private buildRoads(): void {
    const pairs: Array<[number, number]> = [];
    const seen = new Set<string>();
    const add = (a: number, b: number): void => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (a === b || seen.has(key)) return;
      seen.add(key);
      pairs.push([a, b]);
    };
    for (const k of this.kingdoms) for (const s of k.seats) add(s, k.capital);
    for (const k of this.kingdoms) {
      const c = this.seats[k.capital];
      const near = this.kingdoms
        .filter((o) => o !== k)
        .map((o) => ({ o, d: Math.hypot(this.seats[o.capital].x - c.x, this.seats[o.capital].y - c.y) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 2);
      for (const { o, d } of near) if (d < 110) add(k.capital, o.capital);
    }
    // Shortest first, so long roads reuse the short ones.
    pairs.sort((a, b) => Math.hypot(this.seats[a[0]].x - this.seats[a[1]].x, this.seats[a[0]].y - this.seats[a[1]].y) - Math.hypot(this.seats[b[0]].x - this.seats[b[1]].x, this.seats[b[0]].y - this.seats[b[1]].y));
    for (const [a, b] of pairs) this.roadBetween(this.seats[a], this.seats[b]);
  }

  /** Lays a road along the easiest way between two towns, if there is one over land. */
  private roadBetween(a: Seat, b: Seat): void {
    const { W, H } = this;
    const N = W * H;
    const cost = (i: number): number => {
      const l = this.land[i] as Land;
      if (isWaterLand(l)) return 0;
      if (this.road[i]) return 0.35;
      let c = l === Land.Mountains ? 9 : l === Land.Snow ? 7 : l === Land.Marsh ? 3 : l === Land.Hills ? 2.4 : l === Land.Forest || l === Land.Jungle || l === Land.Taiga ? 1.7 : l === Land.Tundra ? 1.4 : 1;
      if (this.river[i]) c += 1.5; // a bridge or ford
      return c;
    };
    const g = new Float32Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const heap = new MinHeap(N * 4);
    const start = a.y * W + a.x;
    const goal = b.y * W + b.x;
    g[start] = 0;
    heap.push(start, 0);
    const hx = (i: number): number => Math.hypot((i % W) - b.x, ((i / W) | 0) - b.y) * 0.35;
    let expanded = 0;
    while (heap.size && expanded < 60000) {
      const i = heap.pop();
      if (i === goal) break;
      expanded++;
      const x = i % W;
      const y = (i / W) | 0;
      for (let d = 0; d < 8; d++) {
        const nx = x + [1, -1, 0, 0, 1, 1, -1, -1][d];
        const ny = y + [0, 0, 1, -1, 1, -1, 1, -1][d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        const c = cost(j);
        if (!c) continue;
        const ng = g[i] + c * (d >= 4 ? 1.414 : 1);
        if (ng < g[j]) {
          g[j] = ng;
          from[j] = i;
          if (heap.size < N * 4 - 1) heap.push(j, ng + hx(j));
        }
      }
    }
    if (from[goal] < 0) return;
    for (let i = goal; i >= 0 && i !== start; i = from[i]) this.road[i] = 1;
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
    if (p.owner >= 0) return `The town of ${this.seats[p.owner].name} stands in ${p.name}.`;
    if (p.realm >= 0) return `${p.name} is held by the ${this.kingdoms[p.realm].name}. Settle in the wild lands between the kingdoms.`;
    const l = this.land[Math.floor(y) * this.W + Math.floor(x)] as Land;
    if (l === Land.Mountains || l === Land.Snow) return 'Too steep and bare to settle: pick lower ground.';
    return null;
  }

  /** A good place to start: unclaimed, mild, fertile, near the founder's own people. */
  suggest(founder: RaceId): { x: number; y: number } {
    const { W } = this;
    let best = { x: this.provinces[0]?.cx ?? 100, y: this.provinces[0]?.cy ?? 60, score: -Infinity };
    for (const p of this.provinces) {
      if (p.owner >= 0 || p.realm >= 0) continue;
      const i = p.cy * W + p.cx;
      const l = this.land[i] as Land;
      if (l === Land.Mountains || l === Land.Snow || isWaterLand(l)) continue;
      const mild = 1 - Math.abs(p.temp - 0.55) * 2.2;
      const kin = Math.min(...this.seats.filter((s) => s.race === founder).map((s) => Math.hypot(s.x - p.cx, s.y - p.cy)));
      const score = mild * 3 + (p.river ? 1 : 0) + p.forest - Math.abs(kin - 30) / 20 + (BIOMES[p.biome].difficulty === 'Easy' ? 1 : 0);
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
    let lakeX = 0;
    let lakeY = 0;
    let lakeN = 0;
    const R = 6;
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
        if (l === Land.Lake) {
          if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) {
            lakeX += dx;
            lakeY += dy;
            lakeN++;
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
      }
    }
    // The river past this spot: how big, which way it runs, and how far off the middle.
    let riverSize = 0;
    let riverAngle = 0;
    let riverOffset = 0;
    let lo = -1;
    let hi = -1;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const i = ny * W + nx;
        if (!this.river[i]) continue;
        if (this.river[i] > riverSize) riverSize = this.river[i];
        if (lo < 0 || this.flow[i] < this.flow[lo]) lo = i;
        if (hi < 0 || this.flow[i] > this.flow[hi]) hi = i;
      }
    if (riverSize) {
      rivers = 1;
      // Follow it a few cells each way to get its heading.
      const walk = (from: number, up: boolean): number => {
        let i = from;
        for (let k = 0; k < 3; k++) {
          const cx = i % W;
          const cy = (i / W) | 0;
          let best = -1;
          for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const j = ny * W + nx;
            if (!this.river[j] && !isWaterLand(this.land[j])) continue;
            const better = up ? this.flow[j] < this.flow[i] && this.river[j] && (best < 0 || this.flow[j] > this.flow[best]) : this.flow[j] > this.flow[i] || isWaterLand(this.land[j]);
            if (better && (up || best < 0)) best = j;
          }
          if (best < 0) break;
          i = best;
        }
        return i;
      };
      const a = walk(lo, true);
      const b2 = walk(hi, false);
      riverAngle = a === b2 ? hash2(x, y, this.seed + 3) * Math.PI * 2 : Math.atan2(((b2 / W) | 0) - ((a / W) | 0), (b2 % W) - (a % W));
      // A river on a neighbouring cell runs along that side of the map, not through the middle.
      if (!this.river[y * W + x]) {
        const cx = (hi % W) - x;
        const cy = ((hi / W) | 0) - y;
        riverOffset = Math.sign(-cx * Math.sin(riverAngle) + cy * Math.cos(riverAngle)) * 0.3 || 0.3;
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
      riverSize,
      riverAngle,
      riverOffset,
      lakeSide: lakeN > 0 && seaN === 0,
    };
    if (seaN) b.seaAngle = Math.atan2(seaY, seaX);
    if (lakeN) b.lakeAngle = Math.atan2(lakeY, lakeX);
    // Lake country is dotted with ponds and meres.
    if (p?.lake || this.shape.kind === 'heartland') b.lakes = Math.max(b.lakes, 0.06);
    if (riverSize >= 2) b.moisture = clamp01(b.moisture + 0.05);
    if (mN) b.mountainAngle = Math.atan2(mY, mX);
    // A lowland site with no river nearby still gets a stream now and then.
    if (!b.rivers && hash2(x, y, this.seed) < 0.3 && b.moisture > 0.35 && b.winter < 0.85) b.rivers = 1;
    b.layout = layoutOf(b);
    b.difficulty = b.winter > 0.85 ? 'Very hard' : b.winter > 0.6 || b.moisture < 0.25 ? 'Hard' : b.ruggedness > 0.55 || b.moisture > 0.85 ? 'Normal' : 'Easy';
    return b;
  }

  /** Why the land lies as it does, for the site picker. */
  get shapeName(): string {
    return this.shape.name;
  }

  /** A seed for the local map, from the world seed and the spot. */
  siteSeed(x: number, y: number): number {
    return (Math.floor(hash2(x, y, this.seed) * 2 ** 31) ^ this.seed) >>> 0;
  }
}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
/** The compass side an angle (screen axes) points to. */
export function compass(a: number): string {
  return COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

/** A few words on the lie of a site's land: its sea, river or lake, or none. */
export function layoutOf(b: Biome): string {
  const parts: string[] = [];
  if (b.seaCoast && b.seaAngle !== undefined) parts.push(`Sea coast to the ${compass(b.seaAngle)}`);
  if (b.riverSize === 3) parts.push(b.riverOffset ? 'A great river along one side' : 'A great river through the middle');
  else if (b.riverSize === 2) parts.push(b.riverOffset ? 'A river along one side' : 'A river through the middle');
  else if (b.riverSize === 1) parts.push('A stream');
  if (b.lakeSide && b.lakeAngle !== undefined) parts.push(`A lake to the ${compass(b.lakeAngle)}`);
  if (!b.seaCoast) parts.unshift('Landlocked');
  return parts.join(' · ');
}
