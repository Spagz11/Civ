import { Rng } from '../core/rng';
import type { TileMap } from '../world/mapgen';
import { Ground } from '../world/terrain';
import type { Building, Colony, Pen } from './colony';
import { Item } from './items';
import { Season } from './time';

/** Farm animals. Each pen keeps one kind. */
export enum Species {
  Cow = 0,
  Pig = 1,
  Chicken = 2,
  Sheep = 3,
  Goat = 4,
}
export const SPECIES_COUNT = 5;

export interface SpeciesSpec {
  name: string;
  plural: string;
  /** Feed an adult eats a day, in units; young eat half. */
  feed: number;
  /** Meat from slaughtering an adult (young give a third). */
  meat: number;
  /** Milk, eggs or wool, collected from the pen. */
  product: Item;
  /** Product per day: per adult female for milk and eggs, per adult for wool. */
  productRate: number;
  gestation: number; // days
  litter: [number, number];
  adultAt: number; // days old
  /** Tiles of pen each animal needs. */
  space: number;
  speed: number; // tiles per second when walking
  herd: [number, number];
  /** Ground wild herds live on. */
  habitat: Ground[];
  note: string;
}

const OPEN = [Ground.Grass, Ground.Meadow];
export const SPECIES: SpeciesSpec[] = [
  { name: 'Cow', plural: 'Cows', feed: 2, meat: 24, product: Item.Milk, productRate: 1, gestation: 18, litter: [1, 1], adultAt: 20, space: 4, speed: 0.9, herd: [3, 5], habitat: OPEN, note: 'Milk every day; lots of meat; eats a lot' },
  { name: 'Pig', plural: 'Pigs', feed: 1.5, meat: 16, product: Item.None, productRate: 0, gestation: 9, litter: [2, 4], adultAt: 10, space: 3, speed: 1, herd: [3, 6], habitat: [Ground.ForestFloor, Ground.Grass, Ground.Marsh], note: 'Big litters, fast growth; raised for meat' },
  { name: 'Chicken', plural: 'Chickens', feed: 0.25, meat: 2, product: Item.Eggs, productRate: 0.8, gestation: 5, litter: [1, 3], adultAt: 6, space: 1, speed: 1.2, herd: [4, 8], habitat: [Ground.Grass, Ground.Meadow, Ground.ForestFloor], note: 'Eggs most days; cheap to feed' },
  { name: 'Sheep', plural: 'Sheep', feed: 1, meat: 10, product: Item.Wool, productRate: 0.3, gestation: 14, litter: [1, 2], adultAt: 14, space: 2.5, speed: 1, herd: [4, 7], habitat: [Ground.Meadow, Ground.Grass, Ground.Tundra], note: 'Wool for clothing and trade' },
  { name: 'Goat', plural: 'Goats', feed: 0.8, meat: 8, product: Item.Milk, productRate: 0.4, gestation: 12, litter: [1, 2], adultAt: 12, space: 2.5, speed: 1.1, herd: [3, 6], habitat: [Ground.Rock, Ground.Tundra, Ground.Grass, Ground.Dirt], note: 'Hardy; some milk; eats little' },
];

export enum AnimalState {
  Wild = 0,
  Penned = 1,
  /** Roped and following a herder home. */
  Led = 2,
  /** Held still by a herder (being caught or slaughtered). */
  Held = 3,
}

export interface PenCount {
  males: number;
  females: number;
  young: number;
  pregnant: number;
  total: number;
  capacity: number;
  /** Feed the herd eats a day. */
  need: number;
  /** Part of that grazed from the pen in the growing seasons. */
  graze: number;
}

export interface AnimalEvents {
  onPenNews?: (pen: Building, text: string, bad: boolean) => void;
}

/**
 * Every animal on the map, wild or kept, in parallel typed arrays. Wild herds roam near
 * where they were found; herders rope them and lead them into a pen. Penned animals
 * wander inside the fence, eat from the trough (or graze in the growing seasons), breed
 * when fed and a male and a female are kept, and give milk, eggs or wool.
 */
export class Animals {
  readonly capacity: number;
  count = 0;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly tx: Float32Array;
  readonly ty: Float32Array;
  readonly homeX: Float32Array;
  readonly homeY: Float32Array;
  readonly species: Uint8Array;
  readonly female: Uint8Array;
  readonly alive: Uint8Array;
  readonly state: Uint8Array;
  readonly age: Float32Array; // days
  readonly pregnant: Float32Array; // days left, 0 if not
  readonly pen: Int16Array; // building id, -1 wild
  readonly leader: Int32Array; // person leading or holding it
  readonly claimed: Int32Array; // person on their way to it
  readonly dir: Uint8Array;
  readonly anim: Float32Array;
  readonly timer: Float32Array;
  readonly seed: Uint32Array;
  aliveCount = 0;
  private readonly rng: Rng;
  private lastDay = -1;
  private readonly free: number[] = [];

  constructor(
    private readonly map: TileMap,
    private readonly colony: Colony,
    capacity = 4000,
    private readonly events: AnimalEvents = {},
  ) {
    this.capacity = capacity;
    const f = (): Float32Array => new Float32Array(capacity);
    this.x = f();
    this.y = f();
    this.tx = f();
    this.ty = f();
    this.homeX = f();
    this.homeY = f();
    this.age = f();
    this.pregnant = f();
    this.anim = f();
    this.timer = f();
    this.species = new Uint8Array(capacity);
    this.female = new Uint8Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.state = new Uint8Array(capacity);
    this.dir = new Uint8Array(capacity);
    this.seed = new Uint32Array(capacity);
    this.pen = new Int16Array(capacity).fill(-1);
    this.leader = new Int32Array(capacity).fill(-1);
    this.claimed = new Int32Array(capacity).fill(-1);
    this.rng = new Rng(map.seed ^ 0xa417a1);
  }

  spawn(sp: Species, x: number, y: number, female: boolean, ageDays: number): number {
    const id = this.free.length ? this.free.pop()! : this.count < this.capacity ? this.count++ : -1;
    if (id < 0) return -1;
    this.x[id] = this.tx[id] = this.homeX[id] = x;
    this.y[id] = this.ty[id] = this.homeY[id] = y;
    this.species[id] = sp;
    this.female[id] = female ? 1 : 0;
    this.alive[id] = 1;
    this.state[id] = AnimalState.Wild;
    this.age[id] = ageDays;
    this.pregnant[id] = 0;
    this.pen[id] = -1;
    this.leader[id] = -1;
    this.claimed[id] = -1;
    this.dir[id] = this.rng.int(0, 8);
    this.anim[id] = 0;
    this.timer[id] = this.rng.range(0, 6);
    this.seed[id] = this.rng.int(1, 2 ** 31);
    this.aliveCount++;
    return id;
  }

  kill(id: number): void {
    if (!this.alive[id]) return;
    this.alive[id] = 0;
    this.aliveCount--;
    this.free.push(id);
  }

  isAdult(id: number): boolean {
    return this.age[id] >= SPECIES[this.species[id]].adultAt;
  }

  // ---------- wild herds ----------

  /** Scatters wild herds of every kind around the land, some near the landing and more far off. */
  spawnWildHerds(): void {
    const { width: W, height: H, landing } = this.map;
    const r = this.rng;
    for (let sp = 0; sp < SPECIES_COUNT; sp++) {
      const spec = SPECIES[sp];
      for (let h = 0; h < 4; h++) {
        const near = h === 0 ? [14, 32] : h === 1 ? [25, 55] : [40, 110];
        for (let tries = 0; tries < 60; tries++) {
          const a = r.range(0, Math.PI * 2);
          const d = r.range(near[0], near[1]);
          const cx = Math.round(landing.x + Math.cos(a) * d);
          const cy = Math.round(landing.y + Math.sin(a) * d);
          if (cx < 2 || cy < 2 || cx >= W - 2 || cy >= H - 2) continue;
          if (!spec.habitat.includes(this.map.ground[cy * W + cx])) continue;
          this.spawnHerd(sp, cx, cy);
          break;
        }
      }
    }
  }

  private spawnHerd(sp: Species, cx: number, cy: number): void {
    const spec = SPECIES[sp];
    const n = this.rng.int(spec.herd[0], spec.herd[1] + 1);
    for (let k = 0; k < n; k++) {
      const x = cx + 0.5 + this.rng.range(-2, 2);
      const y = cy + 0.5 + this.rng.range(-2, 2);
      // Always at least one of each sex in a herd.
      const female = k === 0 ? true : k === 1 ? false : this.rng.chance(0.6);
      const id = this.spawn(sp, x, y, female, this.rng.range(spec.adultAt * 0.5, spec.adultAt * 4));
      if (id >= 0) {
        this.homeX[id] = cx + 0.5;
        this.homeY[id] = cy + 0.5;
      }
    }
  }

  /** Wild animals of a kind, nearest first, that nobody is already after. */
  nearestWild(sp: Species, fromX: number, fromY: number, wantFemale: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.state[i] !== AnimalState.Wild || this.species[i] !== sp || this.claimed[i] >= 0) continue;
      let d = (this.x[i] - fromX) ** 2 + (this.y[i] - fromY) ** 2;
      if (wantFemale >= 0 && this.female[i] !== wantFemale) d += 400 ** 2;
      if (!this.isAdult(i)) d += 30 ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  wildCount(sp: Species): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.alive[i] && this.state[i] === AnimalState.Wild && this.species[i] === sp) n++;
    return n;
  }

  // ---------- pens ----------

  /** Who is in a pen, and what the herd needs. */
  penCount(b: Building): PenCount {
    const pen = b.pen!;
    const spec = SPECIES[pen.species];
    let males = 0;
    let females = 0;
    let young = 0;
    let pregnant = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.pen[i] !== b.id) continue;
      if (!this.isAdult(i)) young++;
      else if (this.female[i]) {
        females++;
        if (this.pregnant[i] > 0) pregnant++;
      } else males++;
    }
    const total = males + females + young;
    const need = (males + females) * spec.feed + young * spec.feed * 0.5;
    const s = this.colony.season;
    let grass = 0;
    const W = this.map.width;
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (OPEN.includes(this.map.ground[y * W + x]) || this.map.ground[y * W + x] === Ground.Tundra) grass++;
    const season = s === Season.Spring || s === Season.Summer ? 1 : s === Season.Autumn ? 0.5 : 0;
    const graze = Math.min(need * 0.6, grass * 0.35 * season);
    return { males, females, young, pregnant, total, capacity: Math.max(2, Math.floor((b.w * b.h) / spec.space)), need, graze };
  }

  /** An animal to slaughter that leaves at least a breeding pair, or -1. */
  pickSlaughter(b: Building): number {
    const pen = b.pen!;
    const c = this.penCount(b);
    // The keep number counts grown animals: young are left to grow up first.
    const adults = c.males + c.females;
    if (adults <= Math.max(2, pen.keep) && c.total < c.capacity) return -1;
    if (adults <= 2) return -1;
    // Take from whichever sex is more plentiful, oldest first; never the last male or female.
    const takeMale = c.males > 1 && (c.males > Math.ceil(c.females / 3) || c.females <= 1);
    const takeFemale = c.females > 1;
    let best = -1;
    let bestAge = -1;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.pen[i] !== b.id || this.state[i] !== AnimalState.Penned || this.claimed[i] >= 0 || !this.isAdult(i)) continue;
      if (this.female[i] ? !takeFemale || (takeMale && c.males > 1) : !takeMale) continue;
      if (this.pregnant[i] > 0) continue;
      if (this.age[i] > bestAge) {
        bestAge = this.age[i];
        best = i;
      }
    }
    return best;
  }

  /** Which sex the pen most needs next: 1 female, 0 male, -1 either. */
  penWants(b: Building): number {
    const c = this.penCount(b);
    if (c.females === 0) return 1;
    if (c.males === 0) return 0;
    return c.females <= c.males * 3 ? 1 : -1;
  }

  /** Puts a led animal into its pen, by the trough. */
  release(id: number, b: Building): void {
    this.state[id] = AnimalState.Penned;
    this.pen[id] = b.id;
    this.leader[id] = -1;
    this.claimed[id] = -1;
    this.x[id] = b.pen!.trough.x + 0.5;
    this.y[id] = b.pen!.trough.y + 0.5;
    this.tx[id] = this.x[id];
    this.ty[id] = this.y[id];
    this.timer[id] = 1;
  }

  /** A pen was removed: its animals go back to the wild. */
  freePen(penId: number): void {
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.pen[i] !== penId) continue;
      this.pen[i] = -1;
      this.state[i] = AnimalState.Wild;
      this.homeX[i] = this.x[i];
      this.homeY[i] = this.y[i];
    }
  }

  // ---------- each frame ----------

  /** People's positions, for led animals to follow. */
  update(dt: number, px: Float32Array, py: Float32Array, palive: Uint8Array): void {
    const W = this.map.width;
    const c = this.colony;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const st = this.state[i];
      const spec = SPECIES[this.species[i]];
      if (st === AnimalState.Held) {
        this.anim[i] = 0;
        const l = this.leader[i];
        if (l < 0 || !palive[l]) this.letGo(i);
        continue;
      }
      if (st === AnimalState.Led) {
        const l = this.leader[i];
        if (l < 0 || !palive[l]) {
          this.letGo(i);
          continue;
        }
        this.moveToward(i, px[l], py[l], spec.speed * 1.8, dt, 0.8);
        continue;
      }
      // Wild and penned animals graze, then amble to a new spot.
      this.timer[i] -= dt;
      const dx = this.tx[i] - this.x[i];
      const dy = this.ty[i] - this.y[i];
      if (dx * dx + dy * dy > 0.01) {
        const before = Math.floor(this.y[i]) * W + Math.floor(this.x[i]);
        this.moveToward(i, this.tx[i], this.ty[i], spec.speed * (this.isAdult(i) ? 0.45 : 0.55), dt, 0);
        // Wild ones don't wander into buildings or water.
        if (st === AnimalState.Wild) {
          const here = Math.floor(this.y[i]) * W + Math.floor(this.x[i]);
          if (here !== before && !this.wildCanStand(here)) {
            this.x[i] -= (dx / Math.hypot(dx, dy)) * 0.2;
            this.y[i] -= (dy / Math.hypot(dx, dy)) * 0.2;
            this.tx[i] = this.x[i];
            this.ty[i] = this.y[i];
          }
        }
      } else {
        this.anim[i] = 0;
        if (this.timer[i] > 0) continue;
        this.timer[i] = this.rng.range(3, 12);
        if (st === AnimalState.Penned) {
          const b = c.buildingById(this.pen[i]);
          if (!b) {
            this.pen[i] = -1;
            this.state[i] = AnimalState.Wild;
            continue;
          }
          this.tx[i] = b.x + 0.45 + this.rng.range(0, b.w - 0.9);
          this.ty[i] = b.y + 0.45 + this.rng.range(0, b.h - 0.9);
        } else {
          for (let t = 0; t < 4; t++) {
            const nx = this.homeX[i] + this.rng.range(-5, 5);
            const ny = this.homeY[i] + this.rng.range(-5, 5);
            if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= this.map.height - 1) continue;
            if (!this.wildCanStand(Math.floor(ny) * W + Math.floor(nx))) continue;
            this.tx[i] = nx;
            this.ty[i] = ny;
            break;
          }
        }
      }
    }
  }

  private wildCanStand(t: number): boolean {
    const g = this.map.ground[t];
    if (g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain) return false;
    return this.colony.buildingAt[t] < 0 && this.colony.siteAt[t] < 0 && !this.colony.blocked[t];
  }

  /** A held or led animal whose person is gone goes back to where it belongs. */
  letGo(i: number): void {
    this.leader[i] = -1;
    this.claimed[i] = -1;
    if (this.pen[i] >= 0 && this.colony.buildingById(this.pen[i])) this.state[i] = AnimalState.Penned;
    else {
      this.pen[i] = -1;
      this.state[i] = AnimalState.Wild;
      this.homeX[i] = this.x[i];
      this.homeY[i] = this.y[i];
    }
    this.tx[i] = this.x[i];
    this.ty[i] = this.y[i];
  }

  private moveToward(i: number, x: number, y: number, speed: number, dt: number, stopAt: number): void {
    const dx = x - this.x[i];
    const dy = y - this.y[i];
    const d = Math.hypot(dx, dy);
    if (d <= stopAt + 0.01) {
      this.anim[i] = 0;
      return;
    }
    const step = Math.min(d - stopAt, speed * dt);
    this.x[i] += (dx / d) * step;
    this.y[i] += (dy / d) * step;
    this.anim[i] += step;
    this.dir[i] = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  }

  /** Scares a wild animal off, away from someone. */
  flee(i: number, fromX: number, fromY: number): void {
    const dx = this.x[i] - fromX;
    const dy = this.y[i] - fromY;
    const d = Math.hypot(dx, dy) || 1;
    this.tx[i] = this.x[i] + (dx / d) * 4;
    this.ty[i] = this.y[i] + (dy / d) * 4;
    this.homeX[i] = this.tx[i];
    this.homeY[i] = this.ty[i];
    this.timer[i] = 4;
  }

  // ---------- each day ----------

  /** Feeding, breeding, births, growing up, milk, eggs and wool. Call every frame; runs once a day. */
  newDay(day: number): void {
    if (day === this.lastDay) return;
    const first = this.lastDay < 0;
    this.lastDay = day;
    if (first) return;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      this.age[i] += 1;
    }
    for (const b of this.colony.pens()) this.penDay(b, b.pen!);
    this.wildDay();
  }

  private penDay(b: Building, pen: Pen): void {
    const spec = SPECIES[pen.species];
    const c = this.penCount(b);
    if (!c.total) {
      pen.fed = true;
      pen.hungryDays = 0;
      return;
    }
    // Eat: grazing first, then the trough.
    const fromTrough = Math.max(0, c.need - c.graze);
    const eaten = Math.min(pen.feed, fromTrough);
    pen.feed -= eaten;
    pen.fed = eaten >= fromTrough - 0.01;
    if (!pen.fed) {
      pen.hungryDays++;
      this.events.onPenNews?.(b, `The ${spec.plural.toLowerCase()} are hungry: bring fodder, grain or vegetables to the trough.`, true);
      if (pen.hungryDays >= 3) {
        // The weakest starves: the youngest first.
        let worst = -1;
        for (let i = 0; i < this.count; i++) {
          if (!this.alive[i] || this.pen[i] !== b.id || this.state[i] !== AnimalState.Penned) continue;
          if (worst < 0 || this.age[i] < this.age[worst]) worst = i;
        }
        if (worst >= 0) {
          this.kill(worst);
          this.events.onPenNews?.(b, `A ${spec.name.toLowerCase()} starved to death in its pen.`, true);
        }
      }
      return;
    }
    pen.hungryDays = 0;
    // Give milk, eggs, wool.
    if (spec.product !== Item.None) {
      const givers = spec.product === Item.Wool ? c.males + c.females : c.females;
      pen.products = Math.min(80, pen.products + givers * spec.productRate);
    }
    // Births.
    let room = c.capacity - c.total;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.pen[i] !== b.id || this.pregnant[i] <= 0) continue;
      this.pregnant[i] -= 1;
      if (this.pregnant[i] > 0) continue;
      this.pregnant[i] = 0;
      const n = this.rng.int(spec.litter[0], spec.litter[1] + 1);
      let born = 0;
      for (let k = 0; k < n && room > 0; k++) {
        const id = this.spawn(pen.species, this.x[i] + this.rng.range(-0.3, 0.3), this.y[i] + this.rng.range(-0.3, 0.3), this.rng.chance(0.5), 0);
        if (id < 0) break;
        this.state[id] = AnimalState.Penned;
        this.pen[id] = b.id;
        room--;
        born++;
      }
      if (born) this.events.onPenNews?.(b, `${born} ${born > 1 ? 'young' : 'young one'} born in the ${spec.name.toLowerCase()} pen.`, false);
    }
    // Mating: needs a grown male and room to spare.
    if (c.males > 0 && room > 0) {
      for (let i = 0; i < this.count; i++) {
        if (!this.alive[i] || this.pen[i] !== b.id || !this.female[i] || this.pregnant[i] > 0 || !this.isAdult(i)) continue;
        if (this.rng.chance(0.3)) this.pregnant[i] = spec.gestation;
      }
    }
  }

  /** Wild herds grow back slowly, and a new herd wanders in when a kind is nearly gone. */
  private wildDay(): void {
    const per = new Array(SPECIES_COUNT).fill(0);
    for (let i = 0; i < this.count; i++) if (this.alive[i] && this.state[i] === AnimalState.Wild) per[this.species[i]]++;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.state[i] !== AnimalState.Wild || !this.female[i] || !this.isAdult(i)) continue;
      const spec = SPECIES[this.species[i]];
      if (per[this.species[i]] < 40 && this.rng.chance(0.25 / spec.gestation)) {
        const id = this.spawn(this.species[i], this.x[i], this.y[i], this.rng.chance(0.5), 0);
        if (id >= 0) {
          this.homeX[id] = this.homeX[i];
          this.homeY[id] = this.homeY[i];
          per[this.species[i]]++;
        }
      }
    }
    for (let sp = 0; sp < SPECIES_COUNT; sp++) {
      if (per[sp] >= 3 || !this.rng.chance(0.08)) continue;
      const { width: W, height: H, landing } = this.map;
      for (let t = 0; t < 40; t++) {
        const a = this.rng.range(0, Math.PI * 2);
        const d = this.rng.range(45, 110);
        const cx = Math.round(landing.x + Math.cos(a) * d);
        const cy = Math.round(landing.y + Math.sin(a) * d);
        if (cx < 2 || cy < 2 || cx >= W - 2 || cy >= H - 2) continue;
        if (!SPECIES[sp].habitat.includes(this.map.ground[cy * W + cx])) continue;
        this.spawnHerd(sp, cx, cy);
        break;
      }
    }
  }

  pick(x: number, y: number, radius: number): number {
    let best = -1;
    let bestD = radius * radius;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const d = (this.x[i] - x) ** 2 + (this.y[i] - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }
}
