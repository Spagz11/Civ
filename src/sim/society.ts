import { Rng } from '../core/rng';
import { RACE_IDS } from '../render/peopleArt';
import type { TileMap } from '../world/mapgen';
import { RACES, TRAITS } from '../world/races';
import { ADULT_AGE, type Population } from './population';

export interface SocietyEvents {
  onBirth?: (mother: number, child: number) => void;
  onImmigrants?: (ids: number[], text: string) => void;
}

/** Running totals for the People panel. */
export interface SocietyStats {
  births: number;
  immigrants: number;
  deathsOld: number;
}

/**
 * The settlement's people as a whole: once a day, babies are born to families with room
 * and food to spare, the old pass away, and newcomers arrive from the road when there are
 * free beds and full stores. The founding race comes most often; the others drift in.
 */
export class Society {
  /** Players can close the settlement to newcomers. */
  immigration = true;
  /** How the town's mood looks from the road (0 to 1): a miserable town draws nobody. */
  appeal: () => number = () => 0.55;
  readonly stats: SocietyStats = { births: 0, immigrants: 0, deathsOld: 0 };
  private lastDay = -1;
  private readonly rng: Rng;
  /** Days until the next group may come. */
  private cooldown = 2;

  constructor(
    private readonly map: TileMap,
    private readonly pop: Population,
    private readonly foodTotal: () => number,
    readonly founder: number,
    private readonly events: SocietyEvents = {},
  ) {
    this.rng = new Rng(map.seed ^ 0x50c1e7);
  }

  /** Call every frame; does its work once per game day. */
  newDay(day: number): void {
    if (day === this.lastDay) return;
    const first = this.lastDay < 0;
    this.lastDay = day;
    if (first) return;
    this.oldAge();
    this.births();
    this.immigrants();
  }

  /** Days of food in store for everyone. */
  foodDays(): number {
    return this.foodTotal() / Math.max(1, this.pop.aliveCount);
  }

  private oldAge(): void {
    const p = this.pop;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      const life = TRAITS[RACE_IDS[p.race[i]]].lifespan;
      const over = p.age[i] - life * 0.85;
      if (over <= 0) continue;
      if (this.rng.chance(Math.min(0.5, (over / (life * 0.3)) * 0.08))) {
        p.kill(i, 'died of old age');
        this.stats.deathsOld++;
      }
    }
  }

  private births(): void {
    const p = this.pop;
    let beds = p.freeBeds();
    if (beds <= 0 || this.foodDays() < 3) return;
    // Who could father a child, by race.
    const men = new Array(RACE_IDS.length).fill(0);
    for (let i = 0; i < p.count; i++) if (p.alive[i] && !p.female[i] && p.age[i] >= ADULT_AGE) men[p.race[i]]++;
    const mothers: number[] = [];
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || !p.female[i] || p.house[i] < 0 || !men[p.race[i]]) continue;
      const life = TRAITS[RACE_IDS[p.race[i]]].lifespan;
      if (p.age[i] < ADULT_AGE + 2 || p.age[i] > Math.min(48, life * 0.6) * (life > 100 ? 2.5 : 1)) continue;
      if (p.hunger[i] > 0.8 || p.health[i] < 0.6) continue;
      mothers.push(i);
    }
    for (const m of mothers) {
      if (beds <= 0) break;
      const fert = TRAITS[RACE_IDS[p.race[m]]].fertility;
      if (!this.rng.chance(0.035 * fert)) continue;
      const id = p.spawn(p.race[m], p.x[m] + this.rng.range(-0.3, 0.3), p.y[m] + this.rng.range(-0.3, 0.3), { age: 0, roam: 6, bedX: p.bedX[m], bedY: p.bedY[m] });
      if (id < 0) return;
      p.homeX[id] = p.homeX[m];
      p.homeY[id] = p.homeY[m];
      p.hunger[id] = 0.1;
      beds--;
      this.stats.births++;
      this.events.onBirth?.(m, id);
    }
    p.assignBeds();
  }

  private immigrants(): void {
    const p = this.pop;
    if (--this.cooldown > 0 || !this.immigration) return;
    const beds = p.freeBeds();
    const appeal = this.appeal();
    if (beds < 2 || this.foodDays() < 4 || appeal < 0.35) return;
    // Bigger, richer, happier settlements draw bigger groups.
    const size = Math.min(beds, Math.max(1, Math.round(this.rng.int(2, 5 + Math.floor(Math.min(12, p.aliveCount / 25))) * (0.45 + appeal))));
    const { width: W, height: H, landing } = this.map;
    let sx = -1;
    let sy = -1;
    for (let t = 0; t < 40 && sx < 0; t++) {
      const a = this.rng.range(0, Math.PI * 2);
      const d = this.rng.range(28, 40);
      const x = Math.round(landing.x + Math.cos(a) * d);
      const y = Math.round(landing.y + Math.sin(a) * d);
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
      if (!p.finder.walkable(y * W + x)) continue;
      sx = x;
      sy = y;
    }
    if (sx < 0) return;
    const ids: number[] = [];
    const counts = new Map<number, number>();
    for (let k = 0; k < size; k++) {
      // Half the newcomers share the founders' race; the rest come from any people.
      const race = this.rng.chance(0.5) ? this.founder : this.rng.int(0, RACE_IDS.length);
      const id = p.spawn(race, sx + 0.5 + this.rng.range(-1, 1), sy + 0.5 + this.rng.range(-1, 1), { roam: 10, age: this.rng.range(ADULT_AGE + 1, Math.min(40, TRAITS[RACE_IDS[race]].lifespan * 0.6)) });
      if (id < 0) break;
      p.homeX[id] = landing.x + 0.5;
      p.homeY[id] = landing.y + 0.5;
      p.bedX[id] = landing.x + 0.5 + this.rng.range(-3, 3);
      p.bedY[id] = landing.y + 0.5 + this.rng.range(-2, 2);
      ids.push(id);
      counts.set(race, (counts.get(race) ?? 0) + 1);
    }
    if (!ids.length) return;
    p.assignBeds();
    this.stats.immigrants += ids.length;
    this.cooldown = this.rng.int(3, 7);
    const list = [...counts].map(([r, n]) => `${n} ${n > 1 ? RACES[RACE_IDS[r]].plural.toLowerCase() : RACES[RACE_IDS[r]].name.toLowerCase()}`).join(', ');
    this.events.onImmigrants?.(ids, `Newcomers have arrived: ${list}.`);
  }
}
