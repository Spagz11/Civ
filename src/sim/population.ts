import { Rng, hash2 } from '../core/rng';
import { RACE_IDS } from '../render/peopleArt';
import type { TileMap } from '../world/mapgen';
import { PathFinder, buildCostGrid } from './pathfinding';
import { DAY_SECONDS, SUNRISE, SUNSET } from './time';

/** What a person is doing right now. */
export enum Activity {
  Idle = 0,
  WaitingForPath = 1,
  Walking = 2,
  Eating = 3,
  Sleeping = 4,
  Resting = 5,
}

/** Why a person is walking somewhere. */
export enum Goal {
  None = 0,
  Wander = 1,
  Food = 2,
  Bed = 3,
}

export const ACTIVITY_TEXT: Record<number, string> = {
  [Activity.Idle]: 'Thinking',
  [Activity.WaitingForPath]: 'Thinking',
  [Activity.Walking]: 'Walking',
  [Activity.Eating]: 'Eating',
  [Activity.Sleeping]: 'Sleeping',
  [Activity.Resting]: 'Resting',
};
const GOAL_TEXT: Record<number, string> = {
  [Goal.Wander]: 'Exploring nearby',
  [Goal.Food]: 'Going to eat',
  [Goal.Bed]: 'Going to bed',
};

// Needs, per game second. One meal a day; about 9 hours of sleep restores a day's energy.
const HUNGER_RATE = 0.62 / DAY_SECONDS;
const EAT_AT = 0.55;
const MEAL = 0.62;
const EAT_TIME = 25;
const STARVE_RATE = 1 / (3 * DAY_SECONDS); // health lost per second at full hunger
const ENERGY_DRAIN = 1 / (0.62 * DAY_SECONDS);
const ENERGY_GAIN = 1 / (0.34 * DAY_SECONDS);
const WALK_SPEED = 1.5; // tiles per game second on open ground

export interface PopulationEvents {
  onDeath?: (id: number, cause: string) => void;
}

/**
 * Everyone in the settlement, stored as parallel typed arrays so thousands of people
 * stay fast. Nobody is controlled directly: each person looks after their own needs
 * (eat, sleep) and otherwise explores near home. Jobs arrive in milestone 3.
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
  readonly age: Float32Array; // years
  readonly female: Uint8Array;
  readonly seed: Uint32Array;
  readonly alive: Uint8Array;
  readonly homeX: Float32Array;
  readonly homeY: Float32Array;
  readonly bedX: Float32Array;
  readonly bedY: Float32Array;
  readonly roam: Float32Array; // how far from home they wander
  readonly timer: Float32Array;
  readonly laneX: Float32Array; // personal offset so crowds don't walk single file
  readonly laneY: Float32Array;
  private readonly paths: (Int32Array | null)[];
  private readonly pathPos: Int32Array;
  private readonly pathTarget: Int32Array;
  private readonly pathQueue: number[] = [];
  readonly finder: PathFinder;
  private readonly rng: Rng;
  aliveCount = 0;
  foodTile = 0; // where the food store is
  /** Food in storage; shared with the settlement's stocks. */
  food = { amount: 0 };

  constructor(
    private readonly map: TileMap,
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
    this.paths = new Array(capacity).fill(null);
    this.pathPos = new Int32Array(capacity);
    this.pathTarget = new Int32Array(capacity);
    this.finder = new PathFinder(map.width, map.height, buildCostGrid(map));
    this.rng = new Rng(map.seed ^ 0x5eed);
  }

  /** Adds a person standing at a tile position. Returns their id, or -1 when full. */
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
    this.anim[id] = r.next();
    this.activity[id] = Activity.Idle;
    this.goal[id] = Goal.None;
    this.hunger[id] = r.range(0.1, 0.45);
    this.energy[id] = r.range(0.7, 1);
    this.health[id] = 1;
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
    this.paths[id] = null;
    this.aliveCount++;
    return id;
  }

  raceId(id: number): (typeof RACE_IDS)[number] {
    return RACE_IDS[this.race[id]];
  }

  describe(id: number): string {
    const a = this.activity[id];
    if (a === Activity.Walking) return GOAL_TEXT[this.goal[id]] ?? 'Walking';
    return ACTIVITY_TEXT[a] ?? '';
  }

  /** Finds the living person nearest a tile position, within a radius. */
  pick(x: number, y: number, radius = 0.7): number {
    let best = -1;
    let bestD = radius * radius;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const dx = this.x[i] - x;
      const dy = this.y[i] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /**
   * Advances everyone by dt game seconds. timeOfDay is 0..1.
   * Path searches are rationed per call so a crowd never stalls a frame.
   */
  update(dt: number, timeOfDay: number, pathBudgetMs = 3): void {
    const night = timeOfDay < SUNRISE + 0.01 || timeOfDay > SUNSET + 0.03;
    const W = this.map.width;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const act = this.activity[i];
      // Needs.
      this.hunger[i] = Math.min(1, this.hunger[i] + HUNGER_RATE * dt);
      if (act === Activity.Sleeping) this.energy[i] = Math.min(1, this.energy[i] + ENERGY_GAIN * dt);
      else this.energy[i] = Math.max(0, this.energy[i] - ENERGY_DRAIN * dt);
      if (this.hunger[i] >= 1) {
        this.health[i] -= STARVE_RATE * dt;
        if (this.health[i] <= 0) {
          this.kill(i, 'starved');
          continue;
        }
      } else if (this.health[i] < 1) {
        this.health[i] = Math.min(1, this.health[i] + STARVE_RATE * 0.5 * dt);
      }

      switch (act) {
        case Activity.Idle:
        case Activity.Resting: {
          this.timer[i] -= dt;
          if (this.timer[i] > 0 && !(night && this.goal[i] !== Goal.Bed) && this.hunger[i] < 0.8) break;
          this.decide(i, night);
          break;
        }
        case Activity.WaitingForPath:
          break; // handled by the path queue below
        case Activity.Walking:
          this.walk(i, dt, W);
          break;
        case Activity.Eating: {
          this.timer[i] -= dt;
          if (this.timer[i] <= 0) {
            if (this.food.amount >= 1) {
              this.food.amount -= 1;
              this.hunger[i] = Math.max(0, this.hunger[i] - MEAL);
            }
            this.rest(i, this.rng.range(2, 8));
          }
          break;
        }
        case Activity.Sleeping: {
          // Wake in the morning once rested.
          if (!night && this.energy[i] > 0.75) this.rest(i, this.rng.range(1, 10));
          else if (this.hunger[i] > 0.9 && this.food.amount >= 1) this.rest(i, 0);
          break;
        }
      }
      // Walk animation advances with distance; standing still resets to the stand frame.
      if (this.activity[i] !== Activity.Walking) this.anim[i] = 0;
    }
    this.runPathQueue(pathBudgetMs);
  }

  private decide(i: number, night: boolean): void {
    const W = this.map.width;
    const tile = Math.floor(this.y[i]) * W + Math.floor(this.x[i]);
    // 1. Eat if hungry and there is food.
    if (this.hunger[i] >= EAT_AT && this.food.amount >= 1) {
      // No food store yet (stress test): eat where they stand.
      if (this.foodTile < 0 || this.near(i, this.foodTile, 1.6)) {
        this.activity[i] = Activity.Eating;
        this.timer[i] = EAT_TIME * this.rng.range(0.8, 1.2);
        if (this.foodTile >= 0) this.faceToward(i, (this.foodTile % W) + 0.5, Math.floor(this.foodTile / W) + 0.5);
        return;
      }
      this.request(i, this.nearbyOpen(this.foodTile, i), Goal.Food);
      return;
    }
    // 2. Sleep at night, or when exhausted.
    if (night || this.energy[i] < 0.12) {
      const bed = Math.floor(this.bedY[i]) * W + Math.floor(this.bedX[i]);
      if (this.near(i, bed, 0.8)) {
        this.activity[i] = Activity.Sleeping;
        this.goal[i] = Goal.None;
        this.x[i] = this.bedX[i];
        this.y[i] = this.bedY[i];
        return;
      }
      this.request(i, bed, Goal.Bed);
      return;
    }
    // 3. Otherwise explore somewhere near home.
    for (let t = 0; t < 8; t++) {
      const a = this.rng.range(0, Math.PI * 2);
      const d = this.rng.range(2, this.roam[i]);
      const tx = Math.floor(this.homeX[i] + Math.cos(a) * d);
      const ty = Math.floor(this.homeY[i] + Math.sin(a) * d);
      if (tx < 0 || ty < 0 || tx >= W || ty >= this.map.height) continue;
      const target = ty * W + tx;
      if (target === tile || !this.finder.walkable(target)) continue;
      this.request(i, target, Goal.Wander);
      return;
    }
    this.rest(i, this.rng.range(2, 6));
  }

  private request(i: number, target: number, goal: Goal): void {
    this.goal[i] = goal;
    this.pathTarget[i] = target;
    this.activity[i] = Activity.WaitingForPath;
    this.pathQueue.push(i);
  }

  private runPathQueue(budgetMs: number): void {
    if (!this.pathQueue.length) return;
    const start = performance.now();
    const W = this.map.width;
    let k = 0;
    while (k < this.pathQueue.length) {
      const i = this.pathQueue[k++];
      if (!this.alive[i] || this.activity[i] !== Activity.WaitingForPath) continue;
      const from = Math.floor(this.y[i]) * W + Math.floor(this.x[i]);
      const path = this.finder.find(from, this.pathTarget[i], this.goal[i] === Goal.Wander ? 2500 : 12000);
      if (path && path.length) {
        this.paths[i] = path;
        this.pathPos[i] = 0;
        this.activity[i] = Activity.Walking;
      } else if (path && this.goal[i] !== Goal.Wander) {
        this.arrive(i);
      } else {
        this.rest(i, this.rng.range(1, 4));
      }
      if (performance.now() - start > budgetMs) break;
    }
    this.pathQueue.splice(0, k);
  }

  private walk(i: number, dt: number, W: number): void {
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
      const here = Math.floor(this.y[i]) * W + Math.floor(this.x[i]);
      const speed = WALK_SPEED / Math.max(1, this.finder.cost[here] || 1);
      const step = speed * remaining;
      if (dist > 0.001) {
        this.dir[i] = dirOf(dx, dy);
      }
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
    if (goal === Goal.Food || goal === Goal.Bed) {
      // Decide again right away: they will start eating or sleeping.
      this.activity[i] = Activity.Idle;
      this.timer[i] = 0;
      if (goal === Goal.Bed) this.goal[i] = Goal.Bed;
      return;
    }
    this.rest(i, this.rng.range(3, 20));
  }

  private rest(i: number, seconds: number): void {
    this.activity[i] = Activity.Resting;
    this.goal[i] = Goal.None;
    this.timer[i] = seconds;
  }

  private near(i: number, tile: number, r: number): boolean {
    const W = this.map.width;
    const dx = (tile % W) + 0.5 - this.x[i];
    const dy = Math.floor(tile / W) + 0.5 - this.y[i];
    return dx * dx + dy * dy <= r * r;
  }

  /** An open tile right next to a target, spread out per person so a crowd forms a ring. */
  private nearbyOpen(tile: number, i: number): number {
    const W = this.map.width;
    const cx = tile % W;
    const cy = Math.floor(tile / W);
    for (let t = 0; t < 12; t++) {
      const a = hash2(i, t, 7) * Math.PI * 2;
      const r = 1 + (t > 6 ? 1 : 0);
      const nx = Math.round(cx + Math.cos(a) * r);
      const ny = Math.round(cy + Math.sin(a) * r);
      const n = ny * W + nx;
      if (nx >= 0 && ny >= 0 && nx < W && ny < this.map.height && this.finder.walkable(n)) return n;
    }
    return tile;
  }

  private faceToward(i: number, x: number, y: number): void {
    this.dir[i] = dirOf(x - this.x[i], y - this.y[i]);
  }

  private kill(i: number, cause: string): void {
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
