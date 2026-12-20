import { Rng, hash2 } from '../core/rng';
import { RACE_IDS } from '../render/peopleArt';
import type { TileMap } from '../world/mapgen';
import { TRAITS } from '../world/races';
import type { Colony } from './colony';
import { Activity, type Population } from './population';
import { DAY_SECONDS } from './time';

/** How easily each race catches a sickness, and how hard it hits them (1 is normal). */
const CATCH: Record<(typeof RACE_IDS)[number], number> = { human: 1, elf: 1.1, dwarf: 0.8, orc: 0.75, goblin: 0.85, ratkin: 0.25, felari: 1 };
const HARM: Record<(typeof RACE_IDS)[number], number> = { human: 1, elf: 0.9, dwarf: 0.85, orc: 0.8, goblin: 1.1, ratkin: 0.5, felari: 1 };

const NAMES = ['grey cough', 'sweating sickness', 'bloody flux', 'marsh fever', 'red pox', 'shaking ague'];
/** Days a sickness lasts in one person. */
const COURSE_DAYS = 4;
/** Health lost per day of illness, before bed rest and other factors. */
const HARM_PER_DAY = 0.36;
const CHECK_EVERY = 2; // game seconds between spread checks
const CELL = 4; // tiles per bucket of the spread grid
const IMMUNE_DAYS = 40;

export interface DiseaseEvents {
  onNews?: (text: string, bad: boolean, x?: number, y?: number) => void;
}

/**
 * Sickness. Outbreaks come more often to crowded, hungry, cold settlements. The sick pass it
 * to whoever stands close or shares their house; they take to their beds, where it does
 * less harm, and get over it in a few days unless it kills them. Ratkin hardly catch it.
 */
export class Disease {
  /** The sickness going around now, or '' if none. */
  name = '';
  virulence = 1;
  cases = 0;
  deaths = 0;
  sickNow = 0;
  private lastDay = -1;
  private timer = 0;
  private readonly rng: Rng;
  private readonly head: Int32Array;
  private readonly next: Int32Array;
  private readonly gw: number;
  private readonly gh: number;

  constructor(
    map: TileMap,
    private readonly pop: Population,
    private readonly colony: Colony,
    private readonly events: DiseaseEvents = {},
  ) {
    this.rng = new Rng(map.seed ^ 0xd15ea5e);
    this.gw = Math.ceil(map.width / CELL);
    this.gh = Math.ceil(map.height / CELL);
    this.head = new Int32Array(this.gw * this.gh);
    this.next = new Int32Array(pop.capacity);
  }

  get active(): boolean {
    return this.name !== '';
  }

  /** Daily: immunity wears off, and a new sickness may break out. */
  newDay(day: number): void {
    if (day === this.lastDay) return;
    const first = this.lastDay < 0;
    this.lastDay = day;
    const p = this.pop;
    for (let i = 0; i < p.count; i++) if (p.alive[i] && p.immune[i] > 0) p.immune[i] = Math.max(0, p.immune[i] - 1);
    if (first || this.active || day < 12 || p.aliveCount < 12) return;
    // Crowding (people without a bed of their own), hunger and cold make it likelier.
    let homeless = 0;
    let hungry = 0;
    let filthy = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      if (p.house[i] < 0) homeless++;
      if (p.hunger[i] >= 0.95) hungry++;
      if (p.hygiene[i] < 0.2) filthy++;
    }
    const n = p.aliveCount;
    const risk = 1 + (homeless / n) * 1.5 + (hungry / n) * 3 + (filthy / n) * 2 + (this.colony.cold ? 0.6 : 0) + Math.min(1, n / 300);
    if (!this.rng.chance(0.012 * risk * this.colony.threat)) return;
    this.outbreak();
  }

  /** Starts a sickness in one person. */
  outbreak(): number {
    const p = this.pop;
    const ids: number[] = [];
    for (let i = 0; i < p.count; i++) if (p.alive[i] && !p.sick[i] && p.immune[i] <= 0) ids.push(i);
    if (!ids.length) return -1;
    const first = this.rng.pick(ids);
    this.name = this.rng.pick(NAMES);
    this.virulence = this.rng.range(0.75, 1.2) * (0.85 + 0.15 * this.colony.threat);
    this.cases = 0;
    this.deaths = 0;
    this.infect(first);
    this.events.onNews?.(`Sickness! The ${this.name} has broken out. The sick will take to their beds; keep food stocked and houses warm.`, true, p.x[first], p.y[first]);
    return first;
  }

  private infect(i: number): void {
    this.pop.sick[i] = 0.001;
    this.cases++;
  }

  /** Call every simulation step. */
  update(dt: number): void {
    if (!this.active) return;
    const p = this.pop;
    const day = dt / DAY_SECONDS;
    let sick = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || !p.sick[i]) continue;
      sick++;
      const race = RACE_IDS[p.race[i]];
      // A physician's care in the hospital: the illness runs its course sooner and does less harm.
      const ward = p.wardAt[i] >= 0 && p.activity[i] === Activity.Sleeping;
      p.sick[i] += (day / COURSE_DAYS) * (ward ? 1.4 : 1);
      if (p.sick[i] >= 1) {
        p.sick[i] = 0;
        p.immune[i] = IMMUNE_DAYS;
        continue;
      }
      // Bed rest helps; hunger, cold, old age and youth make it worse.
      // Some people are frailer than others.
      let k = HARM_PER_DAY * this.virulence * HARM[race] * (0.7 + 0.8 * hash2(p.seed[i], 7, 31));
      if (ward) k *= 0.25;
      else if (p.activity[i] === Activity.Sleeping) k *= p.house[i] >= 0 ? 0.4 : 0.6;
      if (p.hunger[i] >= 1) k *= 1.6;
      if (p.warmth[i] < 0.3) k *= 1.25;
      if (p.isChild(i)) k *= 1.2;
      if (p.age[i] > TRAITS[race].lifespan * 0.8) k *= 1.5;
      // The worst comes in the middle of the illness.
      const s = p.sick[i];
      k *= s < 0.2 ? 0.5 : s > 0.75 ? 0.4 : 1.3;
      p.health[i] -= k * day * (1 - p.colony.research.bonus('medicine'));
      if (p.health[i] <= 0) {
        this.deaths++;
        p.kill(i, `died of the ${this.name}`);
      }
    }
    this.sickNow = sick;
    if (!sick) {
      this.events.onNews?.(`The ${this.name} has passed. ${this.cases} fell sick${this.deaths ? `, and ${this.deaths} died` : ', and all lived'}.`, this.deaths > 0);
      this.name = '';
      return;
    }
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = CHECK_EVERY;
    this.spread();
  }

  /** The sick pass it on to those close by. */
  private spread(): void {
    const p = this.pop;
    const { head, next, gw, gh } = this;
    head.fill(-1);
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      const c = Math.min(gh - 1, Math.floor(p.y[i] / CELL)) * gw + Math.min(gw - 1, Math.floor(p.x[i] / CELL));
      next[i] = head[c];
      head[c] = i;
    }
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || !p.sick[i] || p.sick[i] >= 1) continue;
      // Most catching at the height of the illness.
      const strength = 0.0016 * this.virulence * (p.sick[i] < 0.15 ? 0.5 : 1);
      const cx = Math.floor(p.x[i] / CELL);
      const cy = Math.floor(p.y[i] / CELL);
      for (let gy = Math.max(0, cy - 1); gy <= Math.min(gh - 1, cy + 1); gy++) {
        for (let gx = Math.max(0, cx - 1); gx <= Math.min(gw - 1, cx + 1); gx++) {
          for (let j = head[gy * gw + gx]; j >= 0; j = next[j]) {
            if (j === i || p.sick[j] || p.immune[j] > 0) continue;
            const d2 = (p.x[j] - p.x[i]) ** 2 + (p.y[j] - p.y[i]) ** 2;
            const housemates = p.house[i] >= 0 && p.house[i] === p.house[j] && d2 < 36;
            if (d2 > 2.25 && !housemates) continue;
            const chance = strength * CATCH[RACE_IDS[p.race[j]]] * (housemates ? 2 : 1);
            if (this.rng.chance(chance)) this.infect(j);
          }
        }
      }
    }
  }
}
