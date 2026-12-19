import { Rng, hash2 } from '../core/rng';
import { RACE_IDS } from '../render/peopleArt';
import type { TileMap } from '../world/mapgen';
import { type Colony, type Site, type Zone, ZONE_INFO } from './colony';
import { CARRY, ITEM_NAMES, Item, isFood } from './items';
import { PathFinder, buildCostGrid, tileCost } from './pathfinding';
import { DAY_SECONDS, SUNRISE, SUNSET } from './time';

/** What a person is doing right now. */
export enum Activity {
  Idle = 0,
  WaitingForPath = 1,
  Walking = 2,
  Eating = 3,
  Sleeping = 4,
  Resting = 5,
  Working = 6,
}

/** Why a person is walking somewhere. */
export enum Goal {
  None = 0,
  Wander = 1,
  Food = 2,
  Bed = 3,
  Work = 4,
}

/** The step of a job a person is on. */
export enum Task {
  None = 0,
  Harvest = 1, // walk to a tree/bush/rock in a zone and work it
  Store = 2, // carry what you hold to a stockpile
  Clear = 3, // clear a construction site
  Fetch = 4, // pick up materials from a stockpile for a site
  Deliver = 5, // bring them to the site
  Build = 6, // put in construction work
  Pickup = 7, // pick up goods lying loose
  Farm = 8, // till, sow, harvest or clear a farm tile
}

const TASK_TEXT: Record<number, string> = {
  [Task.Harvest]: 'Harvesting',
  [Task.Store]: 'Hauling to storage',
  [Task.Clear]: 'Clearing a building site',
  [Task.Fetch]: 'Fetching materials',
  [Task.Deliver]: 'Delivering materials',
  [Task.Build]: 'Building',
  [Task.Pickup]: 'Picking up goods',
  [Task.Farm]: 'Farming',
};
const FARM_TEXT: Record<string, string> = { clear: 'Clearing a field', till: 'Tilling the soil', plant: 'Sowing grain', harvest: 'Harvesting grain' };

// Needs, per game second. One meal a day; about 9 hours of sleep restores a day's energy.
const HUNGER_RATE = 0.62 / DAY_SECONDS;
const EAT_AT = 0.55;
const MEAL = 0.62;
const EAT_TIME = 25;
const STARVE_RATE = 1 / (3 * DAY_SECONDS);
const ENERGY_DRAIN = 1 / (0.62 * DAY_SECONDS);
const ENERGY_GAIN = 1 / (0.34 * DAY_SECONDS);
const WALK_SPEED = 1.5; // tiles per game second on open ground
const BUILD_STINT = 10; // seconds of construction per visit
const CARRY_SLOWDOWN = 0.85;
const WARM_GAIN = 1 / (0.3 * DAY_SECONDS);
const COLD_LOSS = 1 / (0.9 * DAY_SECONDS);
const FREEZE_RATE = 1 / (3 * DAY_SECONDS);

export interface PopulationEvents {
  onDeath?: (id: number, cause: string) => void;
  /** A tile's feature was removed (tree felled): the map must be redrawn there. */
  onLandChanged?: (tile: number) => void;
  onBuilt?: (site: Site) => void;
  /** Someone had goods to store and found no room. */
  onStorageFull?: (item: Item) => void;
}

/**
 * Everyone in the settlement, stored as parallel typed arrays so thousands of people stay
 * fast. Nobody is controlled directly: people look after their needs (eat, sleep), then do
 * the work of the job they were given, or labor (building, hauling) if they have none.
 */
export class Population {
  readonly capacity: number;
  count = 0;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly race: Uint8Array;
  readonly look: Uint8Array;
  readonly dir: Uint8Array;
  readonly anim: Float32Array;
  readonly activity: Uint8Array;
  readonly goal: Uint8Array;
  readonly hunger: Float32Array;
  readonly energy: Float32Array;
  readonly health: Float32Array;
  /** 1 warm, 0 freezing; only drops in cold winters. */
  readonly warmth: Float32Array;
  readonly age: Float32Array; // game years
  readonly female: Uint8Array;
  readonly seed: Uint32Array;
  readonly alive: Uint8Array;
  readonly homeX: Float32Array;
  readonly homeY: Float32Array;
  readonly bedX: Float32Array;
  readonly bedY: Float32Array;
  readonly house: Int16Array; // building id of their bed, or -1
  /** Which way their bed's head points (0 up, 1 right, 2 down, 3 left), 255 for a bedroll. */
  readonly bedFacing: Uint8Array;
  readonly roam: Float32Array;
  readonly timer: Float32Array;
  readonly laneX: Float32Array;
  readonly laneY: Float32Array;
  // Work
  readonly job: Int16Array; // zone id, or -1 for the labor pool
  readonly task: Uint8Array;
  readonly taskTile: Int32Array;
  readonly taskSite: Int16Array;
  readonly carryItem: Uint8Array;
  readonly carryAmt: Uint16Array;
  readonly reserved: Uint16Array; // amount promised at taskTile (pickup or drop)
  private readonly paths: (Int32Array | null)[];
  private readonly pathPos: Int32Array;
  private readonly pathTarget: Int32Array;
  private readonly pathQueue: number[] = [];
  readonly finder: PathFinder;
  private readonly rng: Rng;
  aliveCount = 0;
  /** When true (stress test), people eat without needing stored food. */
  freeFood = false;
  private assignTimer = 0;

  constructor(
    private readonly map: TileMap,
    readonly colony: Colony,
    capacity: number,
    private readonly events: PopulationEvents = {},
  ) {
    this.capacity = capacity;
    const f32 = (): Float32Array => new Float32Array(capacity);
    this.x = f32();
    this.y = f32();
    this.anim = f32();
    this.hunger = f32();
    this.energy = f32();
    this.health = f32();
    this.warmth = f32();
    this.age = f32();
    this.homeX = f32();
    this.homeY = f32();
    this.bedX = f32();
    this.bedY = f32();
    this.roam = f32();
    this.timer = f32();
    this.laneX = f32();
    this.laneY = f32();
    this.race = new Uint8Array(capacity);
    this.look = new Uint8Array(capacity);
    this.dir = new Uint8Array(capacity);
    this.activity = new Uint8Array(capacity);
    this.goal = new Uint8Array(capacity);
    this.female = new Uint8Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.seed = new Uint32Array(capacity);
    this.house = new Int16Array(capacity).fill(-1);
    this.bedFacing = new Uint8Array(capacity).fill(255);
    this.job = new Int16Array(capacity).fill(-1);
    this.task = new Uint8Array(capacity);
    this.taskTile = new Int32Array(capacity).fill(-1);
    this.taskSite = new Int16Array(capacity).fill(-1);
    this.carryItem = new Uint8Array(capacity);
    this.carryAmt = new Uint16Array(capacity);
    this.reserved = new Uint16Array(capacity);
    this.paths = new Array(capacity).fill(null);
    this.pathPos = new Int32Array(capacity);
    this.pathTarget = new Int32Array(capacity);
    this.finder = new PathFinder(map.width, map.height, buildCostGrid(map));
    this.rng = new Rng(map.seed ^ 0x5eed);
  }

  spawn(race: number, x: number, y: number, opts: { bedX?: number; bedY?: number; roam?: number; age?: number } = {}): number {
    if (this.count >= this.capacity) return -1;
    const id = this.count++;
    const r = this.rng;
    this.x[id] = x;
    this.y[id] = y;
    this.race[id] = race;
    this.seed[id] = r.int(1, 2 ** 31);
    this.look[id] = Math.floor(hash2(this.seed[id], 1, 99) * 4);
    this.dir[id] = r.int(0, 8);
    this.activity[id] = Activity.Idle;
    this.hunger[id] = r.range(0.1, 0.45);
    this.energy[id] = r.range(0.7, 1);
    this.health[id] = 1;
    this.warmth[id] = 1;
    this.age[id] = opts.age ?? r.range(2.5, 9);
    this.female[id] = r.chance(0.5) ? 1 : 0;
    this.alive[id] = 1;
    this.homeX[id] = x;
    this.homeY[id] = y;
    this.bedX[id] = opts.bedX ?? x;
    this.bedY[id] = opts.bedY ?? y;
    this.roam[id] = opts.roam ?? 14;
    this.timer[id] = r.range(0, 4);
    this.laneX[id] = r.range(-0.28, 0.28);
    this.laneY[id] = r.range(-0.28, 0.28);
    this.aliveCount++;
    return id;
  }

  raceId(id: number): (typeof RACE_IDS)[number] {
    return RACE_IDS[this.race[id]];
  }

  describe(id: number): string {
    const a = this.activity[id];
    if (a === Activity.Sleeping) return 'Sleeping';
    if (a === Activity.Eating) return 'Eating';
    const g = this.goal[id];
    if (g === Goal.Food) return 'Going to eat';
    if (g === Goal.Bed) return 'Going to bed';
    if (this.task[id] !== Task.None) {
      const z = this.job[id] >= 0 ? this.colony.zoneById(this.job[id]) : undefined;
      if (this.task[id] === Task.Harvest && z) return ZONE_INFO[z.kind].verb;
      if (this.task[id] === Task.Farm) {
        const t = this.taskTile[id] >= 0 ? this.colony.farmTask(this.taskTile[id]) : null;
        return t ? FARM_TEXT[t.kind] : 'Farming';
      }
      const carry = this.carryAmt[id] ? ` (${this.carryAmt[id]} ${ITEM_NAMES[this.carryItem[id]].toLowerCase()})` : '';
      return TASK_TEXT[this.task[id]] + carry;
    }
    if (g === Goal.Wander) return 'Wandering';
    return a === Activity.Resting ? 'Idle' : 'Thinking';
  }

  jobName(id: number): string {
    const z = this.job[id] >= 0 ? this.colony.zoneById(this.job[id]) : undefined;
    return z ? ZONE_INFO[z.kind].name : 'Laborer';
  }

  pick(x: number, y: number, radius = 0.7): number {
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

  /** Total stored food, or plenty in the stress test. */
  private hasFood(): boolean {
    return this.freeFood || this.colony.foodTotal() >= 1;
  }

  update(dt: number, timeOfDay: number, pathBudgetMs = 3): void {
    const night = timeOfDay < SUNRISE + 0.01 || timeOfDay > SUNSET + 0.03;
    const c = this.colony;
    const heated = new Set<number>();
    if (c.cold) for (const b of c.buildings) if (b.heated) heated.add(b.id);
    const chill = COLD_LOSS * (0.4 + this.map.biome.winter);
    this.assignTimer -= dt;
    if (this.assignTimer <= 0) {
      this.assignTimer = 2;
      this.assignJobs();
    }
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const act = this.activity[i];
      this.hunger[i] = Math.min(1, this.hunger[i] + HUNGER_RATE * dt);
      if (act === Activity.Sleeping) this.energy[i] = Math.min(1, this.energy[i] + ENERGY_GAIN * dt);
      else this.energy[i] = Math.max(0, this.energy[i] - ENERGY_DRAIN * dt);
      if (c.cold) {
        const sheltered = act === Activity.Sleeping && (this.house[i] >= 0 ? heated.has(this.house[i]) : c.campHeated);
        this.warmth[i] = sheltered ? Math.min(1, this.warmth[i] + WARM_GAIN * dt) : Math.max(0, this.warmth[i] - chill * dt);
        if (this.warmth[i] <= 0) {
          this.health[i] -= FREEZE_RATE * dt;
          if (this.health[i] <= 0) {
            this.kill(i, 'frozen to death');
            continue;
          }
        }
      } else if (this.warmth[i] < 1) this.warmth[i] = Math.min(1, this.warmth[i] + WARM_GAIN * dt);
      if (this.hunger[i] >= 1) {
        this.health[i] -= STARVE_RATE * dt;
        if (this.health[i] <= 0) {
          this.kill(i, 'starved');
          continue;
        }
      } else if (this.health[i] < 1 && this.warmth[i] > 0) {
        this.health[i] = Math.min(1, this.health[i] + STARVE_RATE * 0.5 * dt);
      }

      switch (act) {
        case Activity.Idle:
        case Activity.Resting:
          this.timer[i] -= dt;
          if (this.timer[i] > 0 && !(night && this.goal[i] !== Goal.Bed) && this.hunger[i] < 0.8) break;
          this.decide(i, night);
          break;
        case Activity.WaitingForPath:
          break;
        case Activity.Walking:
          this.walk(i, dt);
          break;
        case Activity.Eating:
          this.timer[i] -= dt;
          if (this.timer[i] <= 0) {
            this.finishMeal(i);
            this.rest(i, this.rng.range(2, 6));
          }
          break;
        case Activity.Working:
          this.timer[i] -= dt;
          this.anim[i] += dt * 2;
          if (this.timer[i] <= 0) this.finishWork(i);
          break;
        case Activity.Sleeping:
          if (!night && this.energy[i] > 0.75) this.rest(i, this.rng.range(1, 6));
          else if (this.hunger[i] > 0.9 && this.hasFood()) this.rest(i, 0);
          break;
      }
      if (this.activity[i] !== Activity.Walking && this.activity[i] !== Activity.Working) this.anim[i] = 0;
    }
    this.runPathQueue(pathBudgetMs);
  }

  // ---------- jobs ----------

  /** Fills and trims each zone's workforce to what the player asked for. */
  assignJobs(): void {
    const c = this.colony;
    const zoneIds = new Set(c.zones.map((z) => z.id));
    // People whose zone was removed go back to the labor pool.
    for (let i = 0; i < this.count; i++) if (this.alive[i] && this.job[i] >= 0 && !zoneIds.has(this.job[i])) this.job[i] = -1;
    for (const z of c.zones) {
      z.workers = z.workers.filter((p) => this.alive[p] && this.job[p] === z.id);
      while (z.workers.length > z.wanted) this.job[z.workers.pop()!] = -1;
      while (z.workers.length < z.wanted) {
        const cx = z.x + z.w / 2;
        const cy = z.y + z.h / 2;
        let best = -1;
        let bestD = Infinity;
        for (let i = 0; i < this.count; i++) {
          if (!this.alive[i] || this.job[i] >= 0) continue;
          const d = (this.x[i] - cx) ** 2 + (this.y[i] - cy) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        if (best < 0) break;
        this.job[best] = z.id;
        z.workers.push(best);
      }
    }
  }

  laborers(): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.alive[i] && this.job[i] < 0) n++;
    return n;
  }

  // ---------- deciding what to do next ----------

  private decide(i: number, night: boolean): void {
    const W = this.map.width;
    // 1. Eat.
    if (this.hunger[i] >= EAT_AT && this.hasFood()) {
      if (this.freeFood) {
        this.startMeal(i, -1);
        return;
      }
      const food = this.colony.findFood(this.x[i], this.y[i]);
      if (food >= 0) {
        this.releaseReservation(i);
        this.colony.reservePickup(food, 1);
        this.taskTile[i] = food;
        this.reserved[i] = 1;
        this.task[i] = Task.None;
        this.request(i, food, Goal.Food);
        return;
      }
    }
    // 2. Sleep.
    if (night || this.energy[i] < 0.12) {
      const bed = Math.floor(this.bedY[i]) * W + Math.floor(this.bedX[i]);
      if (this.near(i, bed, 0.8)) {
        this.activity[i] = Activity.Sleeping;
        this.goal[i] = Goal.None;
        this.x[i] = this.bedX[i];
        this.y[i] = this.bedY[i];
        // Lie along the bed, head on the pillow.
        if (this.bedFacing[i] !== 255) this.dir[i] = [6, 0, 2, 4][this.bedFacing[i]];
        return;
      }
      this.request(i, bed, Goal.Bed);
      return;
    }
    // 3. Work: finish carrying first, then the job, then labor.
    if (this.carryAmt[i] > 0 && this.continueCarry(i)) return;
    if (this.job[i] >= 0) {
      const z = this.colony.zoneById(this.job[i]);
      if (z && this.planHarvest(i, z)) return;
    }
    if (this.planLabor(i)) return;
    // 4. Nothing to do: wander near home.
    this.planWander(i);
  }

  private continueCarry(i: number): boolean {
    const c = this.colony;
    if (this.task[i] === Task.Deliver) {
      const s = c.siteById(this.taskSite[i]);
      if (s) {
        this.request(i, this.siteTile(s, i), Goal.Work);
        return true;
      }
    }
    // Carry it to storage.
    const it = this.carryItem[i] as Item;
    const dest = c.findStorage(this.x[i], this.y[i], it);
    if (dest < 0) {
      // Nowhere to store: put it down here for later.
      if (c.stockpiles.length) this.events.onStorageFull?.(it);
      c.drop(this.tileOf(i), it, this.carryAmt[i]);
      this.carryAmt[i] = 0;
      this.carryItem[i] = Item.None;
      this.task[i] = Task.None;
      return false;
    }
    this.releaseReservation(i);
    const n = Math.min(this.carryAmt[i], c.spaceFor(dest, it));
    c.reserveDrop(dest, it, n);
    this.reserved[i] = n;
    this.taskTile[i] = dest;
    this.task[i] = Task.Store;
    this.request(i, dest, Goal.Work);
    return true;
  }

  private planHarvest(i: number, z: Zone): boolean {
    const c = this.colony;
    const farm = z.kind === 'farm';
    const t = farm ? c.findFarmWork(z, this.x[i], this.y[i]) : c.findHarvest(z, this.x[i], this.y[i]);
    if (t < 0) return false;
    c.claimedBy[t] = i;
    this.taskTile[i] = t;
    this.task[i] = farm ? Task.Farm : Task.Harvest;
    this.request(i, this.approach(t), Goal.Work);
    return true;
  }

  private planLabor(i: number): boolean {
    const c = this.colony;
    // Construction, oldest site first.
    for (const s of c.sites) {
      const stage = c.siteStage(s);
      if (stage === 'clearing') {
        for (const t of c.siteClearTiles(s)) {
          if (c.claimedBy[t] >= 0) continue;
          c.claimedBy[t] = i;
          this.taskTile[i] = t;
          this.taskSite[i] = s.id;
          this.task[i] = Task.Clear;
          this.request(i, this.approach(t), Goal.Work);
          return true;
        }
        continue;
      }
      if (stage === 'materials') {
        for (const key of Object.keys(s.need)) {
          const it = Number(key) as Item;
          const short = c.siteShortfall(s, it);
          if (short <= 0) continue;
          const src = c.findItem(this.x[i], this.y[i], (t) => t === it, true);
          const from = src >= 0 ? src : c.findItem(this.x[i], this.y[i], (t) => t === it, false);
          if (from < 0) continue;
          const n = Math.min(CARRY, short, c.itemAmt[from] - c.outgoing[from]);
          if (n <= 0) continue;
          c.reservePickup(from, n);
          s.incoming[it] = (s.incoming[it] ?? 0) + n;
          this.reserved[i] = n;
          this.taskTile[i] = from;
          this.taskSite[i] = s.id;
          this.carryItem[i] = it;
          this.task[i] = Task.Fetch;
          this.request(i, from, Goal.Work);
          return true;
        }
        continue;
      }
      // Building.
      this.taskSite[i] = s.id;
      this.task[i] = Task.Build;
      this.request(i, this.siteTile(s, i), Goal.Work);
      return true;
    }
    // Haul goods lying around into storage.
    if (c.loose.size && c.stockpiles.length) {
      const src = c.findItem(this.x[i], this.y[i], (t) => t !== Item.None, false);
      if (src >= 0 && c.findStorage(this.x[i], this.y[i], c.itemType[src]) >= 0) {
        const n = Math.min(CARRY, c.itemAmt[src] - c.outgoing[src]);
        c.reservePickup(src, n);
        this.reserved[i] = n;
        this.taskTile[i] = src;
        this.task[i] = Task.Pickup;
        this.request(i, src, Goal.Work);
        return true;
      }
    }
    return false;
  }

  private planWander(i: number): void {
    const W = this.map.width;
    const here = this.tileOf(i);
    for (let t = 0; t < 8; t++) {
      const a = this.rng.range(0, Math.PI * 2);
      const d = this.rng.range(2, this.roam[i]);
      const tx = Math.floor(this.homeX[i] + Math.cos(a) * d);
      const ty = Math.floor(this.homeY[i] + Math.sin(a) * d);
      if (tx < 0 || ty < 0 || tx >= W || ty >= this.map.height) continue;
      const target = ty * W + tx;
      if (target === here || !this.finder.walkable(target)) continue;
      this.request(i, target, Goal.Wander);
      return;
    }
    this.rest(i, this.rng.range(2, 6));
  }

  // ---------- arriving and working ----------

  private arriveWork(i: number): void {
    const c = this.colony;
    const t = this.taskTile[i];
    switch (this.task[i]) {
      case Task.Harvest:
      case Task.Clear: {
        const kind = this.task[i] === Task.Clear ? 'clear' : (c.zoneById(this.job[i])?.kind ?? 'logging');
        const y = c.harvestYield(t, kind);
        if (!y) {
          this.abandon(i);
          return;
        }
        this.faceTile(i, t);
        this.activity[i] = Activity.Working;
        this.timer[i] = y.seconds * this.rng.range(0.85, 1.15);
        return;
      }
      case Task.Farm: {
        const f = c.farmTask(t);
        if (!f) {
          this.abandon(i);
          return;
        }
        this.faceTile(i, t);
        this.activity[i] = Activity.Working;
        this.timer[i] = f.seconds * this.rng.range(0.85, 1.15);
        return;
      }
      case Task.Store: {
        const n = c.store(t, this.carryItem[i], this.carryAmt[i]);
        c.releaseDrop(t, this.reserved[i]);
        this.reserved[i] = 0;
        this.carryAmt[i] -= n;
        if (!this.carryAmt[i]) this.carryItem[i] = Item.None;
        this.task[i] = Task.None;
        this.rest(i, 0.5);
        return;
      }
      case Task.Fetch: {
        const s = c.siteById(this.taskSite[i]);
        const want = this.reserved[i];
        c.releasePickup(t, want);
        this.reserved[i] = 0;
        const got = c.itemType[t] === this.carryItem[i] ? c.take(t, want) : 0;
        if (s) s.incoming[this.carryItem[i] as Item] = Math.max(0, (s.incoming[this.carryItem[i] as Item] ?? 0) - want + got);
        if (!s || !got) {
          if (got) {
            this.carryAmt[i] = got;
            this.task[i] = Task.None;
          } else this.abandon(i);
          this.rest(i, 0.5);
          return;
        }
        this.carryAmt[i] = got;
        this.task[i] = Task.Deliver;
        this.request(i, this.siteTile(s, i), Goal.Work);
        return;
      }
      case Task.Deliver: {
        const s = c.siteById(this.taskSite[i]);
        const it = this.carryItem[i] as Item;
        if (s) {
          s.incoming[it] = Math.max(0, (s.incoming[it] ?? 0) - this.carryAmt[i]);
          s.delivered[it] = (s.delivered[it] ?? 0) + this.carryAmt[i];
          this.carryAmt[i] = 0;
          this.carryItem[i] = Item.None;
          this.task[i] = Task.None;
        } else {
          this.task[i] = Task.None; // site cancelled: keep carrying, it goes back to storage
        }
        this.rest(i, 0.5);
        return;
      }
      case Task.Build: {
        const s = c.siteById(this.taskSite[i]);
        if (!s || c.siteStage(s) !== 'building') {
          this.abandon(i);
          return;
        }
        this.activity[i] = Activity.Working;
        this.timer[i] = BUILD_STINT;
        return;
      }
      case Task.Pickup: {
        c.releasePickup(t, this.reserved[i]);
        const it = c.itemType[t];
        const got = c.stockpileAt[t] < 0 ? c.take(t, this.reserved[i]) : 0;
        this.reserved[i] = 0;
        this.task[i] = Task.None;
        if (got) {
          this.carryItem[i] = it;
          this.carryAmt[i] = got;
          this.continueCarry(i);
        } else this.rest(i, 0.5);
        return;
      }
      default:
        this.rest(i, 1);
    }
  }

  private finishWork(i: number): void {
    const c = this.colony;
    const t = this.taskTile[i];
    if (this.task[i] === Task.Build) {
      const s = c.siteById(this.taskSite[i]);
      this.task[i] = Task.None;
      if (s) {
        s.work += BUILD_STINT;
        if (s.work >= s.workNeeded) this.completeSite(s);
      }
      this.rest(i, 0.5);
      return;
    }
    if (this.task[i] === Task.Farm) {
      c.claimedBy[t] = -1;
      const f = c.farmTask(t);
      const res = f ? c.farmDone(t, f.kind) : null;
      this.task[i] = Task.None;
      if (res?.landChanged) {
        this.finder.cost[t] = tileCost(this.map.ground[t], this.map.feature[t]);
        this.events.onLandChanged?.(t);
      }
      if (res && res.amount && res.item !== Item.None) {
        if (f!.kind === 'clear') c.drop(t, res.item, res.amount);
        else {
          this.carryItem[i] = res.item;
          this.carryAmt[i] = res.amount;
          if (this.continueCarry(i)) return;
        }
      }
      this.rest(i, 0.5);
      return;
    }
    const kind = this.task[i] === Task.Clear ? 'clear' : (c.zoneById(this.job[i])?.kind ?? 'logging');
    const y = c.harvestYield(t, kind);
    c.claimedBy[t] = -1;
    if (!y) {
      this.abandon(i);
      return;
    }
    if (c.harvested(t, kind)) {
      this.finder.cost[t] = tileCost(this.map.ground[t], this.map.feature[t]);
      this.events.onLandChanged?.(t);
    }
    if (this.task[i] === Task.Clear) {
      // Site clearing leaves the wood or stone on the ground for haulers.
      if (y.item !== Item.None) c.drop(t, y.item, y.amount);
      this.task[i] = Task.None;
      this.rest(i, 0.5);
      return;
    }
    this.carryItem[i] = y.item;
    this.carryAmt[i] = y.amount;
    this.task[i] = Task.None;
    if (!this.continueCarry(i)) this.rest(i, 0.5);
  }

  private completeSite(s: Site): void {
    const b = this.colony.complete(s);
    const W = this.map.width;
    if (b.kind === 'house') {
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) this.finder.room[y * W + x] = b.id;
      this.finder.door[b.door.y * W + b.door.x] = 1;
      // Furniture you can't walk through.
      if (b.hearth) this.finder.cost[b.hearth.y * W + b.hearth.x] = 0;
    }
    // Give the new beds to people who have none, nearest first.
    for (const bed of b.beds) {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < this.count; i++) {
        if (!this.alive[i] || this.house[i] >= 0) continue;
        const d = (this.x[i] - bed.x) ** 2 + (this.y[i] - bed.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best < 0) break;
      bed.owner = best;
      this.house[best] = b.id;
      this.bedX[best] = bed.x;
      this.bedY[best] = bed.y;
      this.bedFacing[best] = bed.facing;
    }
    this.events.onBuilt?.(s);
  }

  /** Drops the current job step, releasing anything it had claimed. */
  private abandon(i: number): void {
    const c = this.colony;
    const t = this.taskTile[i];
    if (t >= 0 && c.claimedBy[t] === i) c.claimedBy[t] = -1;
    this.releaseReservation(i);
    if (this.carryAmt[i] && this.task[i] !== Task.Deliver && this.task[i] !== Task.Store) {
      // keep carrying; decide() will store it
    }
    this.task[i] = Task.None;
    this.rest(i, this.rng.range(1, 3));
  }

  private releaseReservation(i: number): void {
    const c = this.colony;
    const t = this.taskTile[i];
    const n = this.reserved[i];
    if (n && t >= 0) {
      if (this.task[i] === Task.Store) c.releaseDrop(t, n);
      else {
        c.releasePickup(t, n);
        if (this.task[i] === Task.Fetch) {
          const s = c.siteById(this.taskSite[i]);
          const it = this.carryItem[i] as Item;
          if (s) s.incoming[it] = Math.max(0, (s.incoming[it] ?? 0) - n);
          if (!this.carryAmt[i]) this.carryItem[i] = Item.None;
        }
      }
    }
    this.reserved[i] = 0;
  }

  // ---------- eating ----------

  private startMeal(i: number, tile: number): void {
    this.activity[i] = Activity.Eating;
    this.goal[i] = Goal.None;
    this.taskTile[i] = tile;
    this.timer[i] = EAT_TIME * this.rng.range(0.8, 1.2);
    if (tile >= 0) this.faceTile(i, tile);
  }

  private finishMeal(i: number): void {
    const c = this.colony;
    const t = this.taskTile[i];
    if (t >= 0 && this.reserved[i]) {
      c.releasePickup(t, this.reserved[i]);
      this.reserved[i] = 0;
    }
    let ate = false;
    if (t >= 0 && isFood(c.itemType[t]) && c.take(t, 1)) ate = true;
    else if (this.freeFood) ate = true;
    else {
      const other = c.findFood(this.x[i], this.y[i]);
      if (other >= 0 && c.take(other, 1)) ate = true;
    }
    if (ate) this.hunger[i] = Math.max(0, this.hunger[i] - MEAL);
    this.taskTile[i] = -1;
  }

  // ---------- movement ----------

  private request(i: number, target: number, goal: Goal): void {
    this.goal[i] = goal;
    this.pathTarget[i] = target;
    this.activity[i] = Activity.WaitingForPath;
    this.pathQueue.push(i);
  }

  private runPathQueue(budgetMs: number): void {
    if (!this.pathQueue.length) return;
    const start = performance.now();
    let k = 0;
    while (k < this.pathQueue.length) {
      const i = this.pathQueue[k++];
      if (!this.alive[i] || this.activity[i] !== Activity.WaitingForPath) continue;
      const from = this.tileOf(i);
      const path = this.finder.find(from, this.pathTarget[i], this.goal[i] === Goal.Wander ? 2500 : 16000);
      if (path && path.length) {
        this.paths[i] = path;
        this.pathPos[i] = 0;
        this.activity[i] = Activity.Walking;
      } else if (path) {
        this.arrive(i);
      } else {
        // Can't get there: give up this step.
        if (this.goal[i] === Goal.Work) this.abandon(i);
        else if (this.goal[i] === Goal.Food) {
          this.releaseReservation(i);
          this.rest(i, this.rng.range(2, 5));
        } else this.rest(i, this.rng.range(1, 4));
      }
      if (performance.now() - start > budgetMs) break;
    }
    this.pathQueue.splice(0, k);
  }

  private walk(i: number, dt: number): void {
    const W = this.map.width;
    const path = this.paths[i];
    if (!path) {
      this.rest(i, 1);
      return;
    }
    let remaining = dt;
    while (remaining > 0) {
      const node = path[this.pathPos[i]];
      const last = this.pathPos[i] === path.length - 1;
      const tx = (node % W) + 0.5 + (last ? 0 : this.laneX[i]);
      const ty = Math.floor(node / W) + 0.5 + (last ? 0 : this.laneY[i]);
      const dx = tx - this.x[i];
      const dy = ty - this.y[i];
      const dist = Math.hypot(dx, dy);
      const here = this.tileOf(i);
      const speed = (WALK_SPEED / Math.max(1, this.finder.cost[here] || 1)) * (this.carryAmt[i] ? CARRY_SLOWDOWN : 1);
      const step = speed * remaining;
      if (dist > 0.001) this.dir[i] = dirOf(dx, dy);
      if (step >= dist) {
        this.x[i] = tx;
        this.y[i] = ty;
        remaining -= dist / speed;
        this.anim[i] += dist;
        if (++this.pathPos[i] >= path.length) {
          this.paths[i] = null;
          this.arrive(i);
          return;
        }
      } else {
        this.x[i] += (dx / dist) * step;
        this.y[i] += (dy / dist) * step;
        this.anim[i] += step;
        remaining = 0;
      }
    }
  }

  private arrive(i: number): void {
    const goal = this.goal[i];
    this.goal[i] = Goal.None;
    if (goal === Goal.Work) {
      this.arriveWork(i);
      return;
    }
    if (goal === Goal.Food) {
      this.startMeal(i, this.taskTile[i]);
      return;
    }
    if (goal === Goal.Bed) {
      this.activity[i] = Activity.Idle;
      this.timer[i] = 0;
      this.goal[i] = Goal.Bed;
      return;
    }
    this.rest(i, this.rng.range(3, 15));
  }

  private rest(i: number, seconds: number): void {
    this.activity[i] = Activity.Resting;
    this.goal[i] = Goal.None;
    this.timer[i] = seconds;
  }

  // ---------- helpers ----------

  tileOf(i: number): number {
    return Math.floor(this.y[i]) * this.map.width + Math.floor(this.x[i]);
  }

  private near(i: number, tile: number, r: number): boolean {
    const W = this.map.width;
    const dx = (tile % W) + 0.5 - this.x[i];
    const dy = Math.floor(tile / W) + 0.5 - this.y[i];
    return dx * dx + dy * dy <= r * r;
  }

  /** Where to stand to work a tile: on it if walkable, else the nearest open neighbour. */
  private approach(t: number): number {
    if (this.finder.walkable(t)) return t;
    const W = this.map.width;
    const x = t % W;
    const y = Math.floor(t / W);
    let best = t;
    let bestC = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= W || ny >= this.map.height) continue;
        const n = ny * W + nx;
        const c = this.finder.cost[n];
        if (c > 0 && c + (dx && dy ? 0.4 : 0) < bestC) {
          bestC = c;
          best = n;
        }
      }
    }
    return best;
  }

  /** A tile inside a site to work from, spread out per person. */
  private siteTile(s: Site, i: number): number {
    const W = this.map.width;
    for (let t = 0; t < 6; t++) {
      const x = s.x + Math.floor(hash2(i, t, s.id) * s.w);
      const y = s.y + Math.floor(hash2(i, t + 9, s.id) * s.h);
      const n = y * W + x;
      if (this.finder.walkable(n)) return n;
    }
    return this.approach(s.y * W + s.x);
  }

  private faceTile(i: number, t: number): void {
    const W = this.map.width;
    this.dir[i] = dirOf((t % W) + 0.5 - this.x[i], Math.floor(t / W) + 0.5 - this.y[i]);
  }

  private kill(i: number, cause: string): void {
    const c = this.colony;
    this.releaseReservation(i);
    const t = this.taskTile[i];
    if (t >= 0 && c.claimedBy[t] === i) c.claimedBy[t] = -1;
    if (this.carryAmt[i]) c.drop(this.tileOf(i), this.carryItem[i], this.carryAmt[i]);
    this.carryAmt[i] = 0;
    if (this.house[i] >= 0) {
      const b = c.buildingById(this.house[i]);
      b?.beds.forEach((bed) => {
        if (bed.owner === i) bed.owner = -1;
      });
    }
    this.alive[i] = 0;
    this.paths[i] = null;
    this.aliveCount--;
    this.events.onDeath?.(i, cause);
  }
}

/** One of 8 directions (0 = east, clockwise on screen) from a movement vector. */
export function dirOf(dx: number, dy: number): number {
  return ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
}
