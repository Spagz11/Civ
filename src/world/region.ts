import { Noise2D } from '../core/noise';
import { Rng, hash2 } from '../core/rng';
import { ITEM_COUNT, ITEM_VALUE, Item, TRADE_GOODS } from '../sim/items';
import { RACE_LIST, type RaceId } from './races';

/**
 * The lands around the settlement: a small painted map of the region with the towns of the
 * other peoples. Each town has its own needs, so the same good fetches different prices in
 * different places, and every town's caravans walk in from its side of the map.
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
}

export const TOWN_SIZES = ['Hamlet', 'Town', 'City'] as const;

export interface Town {
  id: number;
  name: string;
  race: RaceId;
  /** 1 hamlet, 2 town, 3 city. */
  size: number;
  x: number;
  y: number;
  /** Travel days to the settlement. */
  days: number;
  /** -100 hostile to 100 close friends. */
  relation: number;
  /** Price multipliers this town settles back to, and where they are now. */
  base: Float32Array;
  mult: Float32Array;
  /** Goods the town has to sell. */
  stock: Float32Array;
  /** Coin the town can spend on our goods. */
  coin: number;
  makes: Item[];
  wants: Item[];
  /** Game day its next caravan sets out to arrive, or -1 before there is a trading post. */
  nextVisit: number;
  visits: number;
  traded: number;
}

/** What each people makes plenty of, and what it lacks. */
const MAKES: Record<RaceId, Item[]> = {
  human: [Item.Grain, Item.Wool, Item.Milk, Item.Rations],
  elf: [Item.Fruit, Item.Berries, Item.Wood, Item.Vegetables],
  dwarf: [Item.Stone, Item.Ale],
  orc: [Item.Meat, Item.Wood, Item.Wool],
  goblin: [Item.Fish, Item.Fodder, Item.Eggs],
  ratkin: [Item.Grain, Item.Vegetables, Item.Fish],
  felari: [Item.Cloth, Item.Fruit, Item.Milk],
};
const WANTS: Record<RaceId, Item[]> = {
  human: [Item.Ale, Item.Meat, Item.Stone],
  elf: [Item.Cloth, Item.Stone, Item.Eggs],
  dwarf: [Item.Grain, Item.Meat, Item.Wood, Item.Cloth],
  orc: [Item.Ale, Item.Cloth, Item.Grain, Item.Rations],
  goblin: [Item.Meat, Item.Ale, Item.Rations],
  ratkin: [Item.Cloth, Item.Meat, Item.Milk],
  felari: [Item.Fish, Item.Eggs, Item.Ale, Item.Wool],
};

/** Where each people likes to live. */
const HOME_LAND: Record<RaceId, Land[]> = {
  human: [Land.Plains, Land.Coast],
  elf: [Land.Forest],
  dwarf: [Land.Mountains, Land.Hills],
  orc: [Land.Hills, Land.Plains],
  goblin: [Land.Forest, Land.Marsh],
  ratkin: [Land.Marsh, Land.Coast],
  felari: [Land.Coast, Land.Plains, Land.Forest],
};

/** How warmly each people greets newcomers of another race, before any trade. */
function firstRelation(of: RaceId, founder: RaceId): number {
  if (of === founder) return 35;
  let r = 0;
  if (of === 'human' || founder === 'human') r += 8;
  if (of === 'ratkin' || founder === 'ratkin') r -= 22;
  const pair = (a: RaceId, b: RaceId): boolean => (of === a && founder === b) || (of === b && founder === a);
  if (pair('elf', 'dwarf')) r -= 15;
  if (pair('elf', 'orc')) r -= 25;
  if (pair('dwarf', 'goblin')) r -= 15;
  if (pair('orc', 'goblin')) r += 10;
  if (pair('felari', 'elf')) r += 10;
  return r;
}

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

function townName(race: RaceId, seed: number): string {
  const [a, b] = TOWN_PARTS[race];
  return a[Math.floor(hash2(seed, 1, 77) * a.length)] + b[Math.floor(hash2(seed, 2, 77) * b.length)];
}

export class Region {
  readonly W = 192;
  readonly H = 112;
  readonly height: Float32Array;
  readonly land: Uint8Array;
  readonly river: Uint8Array;
  readonly home: { x: number; y: number };
  readonly towns: Town[] = [];
  private readonly rng: Rng;

  constructor(
    readonly seed: number,
    readonly founder: RaceId,
    winter: number,
  ) {
    const { W, H } = this;
    this.rng = new Rng(seed ^ 0x7e61);
    this.home = { x: Math.floor(W / 2), y: Math.floor(H / 2) };
    this.height = new Float32Array(W * H);
    this.land = new Uint8Array(W * H);
    this.river = new Uint8Array(W * H);
    const hn = new Noise2D(seed ^ 0x1111);
    const mn = new Noise2D(seed ^ 0x2222);
    const rn = new Noise2D(seed ^ 0x3333);
    // A sea on one side, chosen by the seed, so every region has a coast somewhere.
    const seaAngle = hash2(seed, 5, 1) * Math.PI * 2;
    const sx = Math.cos(seaAngle);
    const sy = Math.sin(seaAngle);
    const moist = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const nx = (x - W / 2) / (W / 2);
        const ny = (y - H / 2) / (H / 2);
        const toward = nx * sx + ny * sy * 0.8; // -1 .. 1, positive toward the sea
        let h = hn.fbm(x / 48, y / 48, 5) * 0.75 + rn.ridged(x / 36, y / 36, 4) * 0.35;
        h -= Math.max(0, toward - 0.25) * 0.9;
        // The settlement sits on good land.
        const dh = Math.hypot(x - this.home.x, (y - this.home.y) * 1.3);
        if (dh < 14) h = h * (dh / 14) + 0.5 * (1 - dh / 14);
        this.height[i] = h;
        moist[i] = mn.fbm(x / 40, y / 40, 4);
      }
    }
    const snowLine = 0.95 - winter * 0.25;
    for (let i = 0; i < W * H; i++) {
      const h = this.height[i];
      const m = moist[i];
      let l: Land;
      if (h < 0.3) l = Land.Sea;
      else if (h < 0.34) l = Land.Coast;
      else if (h > snowLine) l = Land.Snow;
      else if (h > 0.74) l = Land.Mountains;
      else if (h > 0.63) l = Land.Hills;
      else if (m > 0.62 && h < 0.45) l = Land.Marsh;
      else if (m > 0.5) l = Land.Forest;
      else l = Land.Plains;
      this.land[i] = l;
    }
    this.carveRivers();
    this.placeTowns();
  }

  private carveRivers(): void {
    const { W, H } = this;
    for (let k = 0; k < 5; k++) {
      // Start high up, run downhill to the sea.
      let best = -1;
      for (let t = 0; t < 200; t++) {
        const i = this.rng.int(0, W * H);
        if (this.land[i] === Land.Mountains || this.land[i] === Land.Hills) {
          best = i;
          break;
        }
      }
      if (best < 0) continue;
      let i = best;
      for (let step = 0; step < 400; step++) {
        this.river[i] = 1;
        if (this.land[i] === Land.Sea) break;
        const x = i % W;
        const y = Math.floor(i / W);
        let next = -1;
        let low = this.height[i] + 0.02; // allow small rises so rivers cross flats
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (this.river[j]) continue;
          const hj = this.height[j] + hash2(nx, ny, this.seed) * 0.015;
          if (hj < low) {
            low = hj;
            next = j;
          }
        }
        if (next < 0) break;
        i = next;
      }
    }
  }

  private placeTowns(): void {
    const { W, H } = this;
    const races = RACE_LIST.map((r) => r.id);
    // Kin live nearest; a second town of the founder's people keeps trade going early.
    const order: RaceId[] = [this.founder, ...races.filter((r) => r !== this.founder), this.rng.pick(races)];
    order.forEach((race, k) => {
      let best: { x: number; y: number; score: number } | null = null;
      for (let t = 0; t < 120; t++) {
        const x = this.rng.int(6, W - 6);
        const y = this.rng.int(6, H - 6);
        const l = this.land[y * W + x] as Land;
        if (l === Land.Sea || l === Land.Snow) continue;
        const d = Math.hypot(x - this.home.x, y - this.home.y);
        const lo = k === 0 ? 14 : 20;
        if (d < lo || d > 88) continue;
        if (this.towns.some((o) => Math.hypot(o.x - x, o.y - y) < 18)) continue;
        let score = HOME_LAND[race].includes(l) ? 3 : 0;
        score -= d / 30 + (k === 0 ? d / 10 : 0);
        score += this.rng.next();
        if (!best || score > best.score) best = { x, y, score };
      }
      if (!best) return;
      const id = this.towns.length;
      const size = k === 0 ? 2 : 1 + Math.floor(this.rng.next() * 2.6);
      const dist = Math.hypot(best.x - this.home.x, best.y - this.home.y);
      const base = new Float32Array(ITEM_COUNT).fill(1);
      for (const it of TRADE_GOODS) base[it] = 0.85 + this.rng.next() * 0.3;
      for (const it of MAKES[race]) base[it] *= 0.62;
      for (const it of WANTS[race]) base[it] *= 1.55;
      // Distant towns pay more for what they lack: the road is long.
      for (const it of TRADE_GOODS) base[it] *= 1 + dist / 300;
      const town: Town = {
        id,
        name: townName(race, this.seed + id * 131),
        race,
        size,
        x: best.x,
        y: best.y,
        days: Math.max(1, Math.round(dist / 11)),
        relation: firstRelation(race, this.founder),
        base,
        mult: base.slice(),
        stock: new Float32Array(ITEM_COUNT),
        coin: 0,
        makes: MAKES[race],
        wants: WANTS[race],
        nextVisit: -1,
        visits: 0,
        traded: 0,
      };
      this.restock(town, 1);
      town.coin = this.coinTarget(town);
      this.towns.push(town);
    });
  }

  private coinTarget(t: Town): number {
    return 160 * t.size + 60;
  }

  private stockTarget(t: Town, it: Item): number {
    if (t.makes.includes(it)) return 50 * t.size;
    if (t.wants.includes(it)) return 2;
    return 12 * t.size;
  }

  /** Moves a town's stock toward what it normally has; frac 1 fills it at once. */
  private restock(t: Town, frac: number): void {
    for (const it of TRADE_GOODS) {
      const target = this.stockTarget(t, it);
      t.stock[it] += (target - t.stock[it]) * frac;
    }
  }

  /** What a town pays us for one unit. skill is our best trader's bargaining. */
  bid(t: Town, it: Item, skill = 1): number {
    const rel = 1 + t.relation / 500;
    return Math.max(0.1, ITEM_VALUE[it] * t.mult[it] * 0.85 * rel * (0.9 + 0.1 * skill));
  }

  /** What a town asks of us for one unit. */
  ask(t: Town, it: Item, skill = 1): number {
    const rel = 1 + t.relation / 500;
    return Math.max(0.2, (ITEM_VALUE[it] * t.mult[it] * 1.2) / (rel * (0.9 + 0.1 * skill)));
  }

  /** Daily: prices drift back, towns make goods and earn coin. */
  newDay(): void {
    for (const t of this.towns) {
      for (const it of TRADE_GOODS) t.mult[it] += (t.base[it] - t.mult[it]) * 0.06;
      this.restock(t, 0.08);
      t.coin += (this.coinTarget(t) - t.coin) * 0.1;
      // Old grudges fade slowly, and so does goodwill not kept up by trade.
      const start = firstRelation(t.race, this.founder);
      t.relation += (start - t.relation) * 0.004;
    }
  }

  /** Words for how a town feels about us. */
  static attitude(rel: number): string {
    return rel >= 50 ? 'Friendly' : rel >= 20 ? 'Warm' : rel >= -5 ? 'Neutral' : rel >= -35 ? 'Wary' : 'Hostile';
  }
}

export const landName = (l: Land): string => ['Sea', 'Coast', 'Plains', 'Forest', 'Hills', 'Mountains', 'Marsh', 'Snowfields'][l];
