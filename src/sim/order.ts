import { Rng } from '../core/rng';
import { RACE_IDS } from '../render/peopleArt';
import type { TileMap } from '../world/mapgen';
import { RACES, type RaceId } from '../world/races';
import { type Building, type Colony, roomQuality } from './colony';
import { FOODS, ITEM_NAMES, ITEM_VALUE, Item } from './items';
import { personName } from './names';
import { lockReason } from './unlocks';
import { ADULT_AGE, Activity, Goal, type Population } from './population';
import { DAY_SECONDS } from './time';

/** Where someone stands with the law. Stored per person in Population.crime. */
export enum CrimeState {
  None = 0,
  /** Committed a crime and not yet caught. */
  Wanted = 1,
  /** Caught: being taken to a jail cell or the stocks. */
  Arrested = 2,
  Jailed = 3,
  /** In the stocks: a short public punishment. */
  Stocks = 4,
  Rioting = 5,
  /** Fed up: walking out of the settlement for good. */
  Leaving = 6,
}

/** What happens to criminals once guards catch them. */
export enum Punish {
  Jail = 0,
  Stocks = 1,
  Exile = 2,
  Hang = 3,
}
export const PUNISH_INFO: Array<{ name: string; text: string }> = [
  { name: 'Jail', text: 'Three days in a cell. Needs a jail with room; otherwise the stocks.' },
  { name: 'Stocks', text: 'Half a day in the stocks, jeered at. Hurts a little; deters a little.' },
  { name: 'Exile', text: 'Driven out for good. Deters well, but you lose a worker.' },
  { name: 'Hang', text: 'Hanged in public. Deters best; their kin and the softhearted grieve.' },
];

/** What each people loves, hates and how they take to drink and crime. */
interface Temper {
  /** Favorite foods: having them in store cheers them. */
  foods: Item[];
  /** How much a cup of ale lifts them (dwarves sulk without it). */
  ale: number;
  likes: RaceId[];
  dislikes: RaceId[];
  /** How readily they turn to crime when unhappy. */
  crime: number;
  /** How much a fine home means to them. */
  comfort: number;
}
export const TEMPER: Record<RaceId, Temper> = {
  human: { foods: [Item.Meat, Item.Vegetables], ale: 1, likes: ['dwarf'], dislikes: ['ratkin'], crime: 1, comfort: 1 },
  elf: { foods: [Item.Fruit, Item.Berries], ale: 0.5, likes: ['felari'], dislikes: ['orc', 'goblin', 'dwarf'], crime: 0.6, comfort: 1.25 },
  dwarf: { foods: [Item.Meat], ale: 1.7, likes: ['human'], dislikes: ['elf', 'goblin'], crime: 0.7, comfort: 1 },
  orc: { foods: [Item.Meat], ale: 1.2, likes: ['goblin'], dislikes: ['elf', 'dwarf'], crime: 1.3, comfort: 0.6 },
  goblin: { foods: [Item.Eggs, Item.Berries], ale: 1, likes: ['orc', 'ratkin'], dislikes: ['dwarf', 'elf'], crime: 1.6, comfort: 0.5 },
  ratkin: { foods: [Item.Grain, Item.Vegetables], ale: 0.8, likes: ['goblin'], dislikes: ['felari'], crime: 1.4, comfort: 0.6 },
  felari: { foods: [Item.Fish, Item.Milk], ale: 0.6, likes: ['elf', 'human'], dislikes: ['ratkin', 'orc'], crime: 0.9, comfort: 1.5 },
};

const JAIL_SECONDS = 3 * DAY_SECONDS;
const STOCKS_SECONDS = 0.3 * DAY_SECONDS;
const SMASH_SECONDS = 4;
const MOOD_EVERY = 2;
/** Mood moves most of the way to where it is headed in about a quarter of a day. */
const MOOD_RATE = 1 / (0.25 * DAY_SECONDS);
const RIOT_SECONDS = 0.5 * DAY_SECONDS;
/** One guard per this many adults keeps the peace fully. */
const PEOPLE_PER_GUARD = 20;

export interface OrderEvents {
  onNews?: (text: string, bad: boolean, x?: number, y?: number) => void;
}

interface Loot {
  item: Item;
  amount: number;
  coin: number;
  what: string;
}

export interface OrderStats {
  crimes: number;
  caught: number;
  jailed: number;
  stocks: number;
  exiled: number;
  hanged: number;
  left: number;
  riots: number;
  smashed: number;
}

/**
 * Happiness and the law. Every person has a mood made of many small things (food, a bed in a
 * house, ale, warmth, health, who their neighbours are, how safe and how harsh the town is).
 * Happy people work harder and draw newcomers; miserable ones steal, brawl, riot or leave.
 * Guards from a watch house catch criminals, who are jailed, put in the stocks, exiled or hanged.
 */
/** How much each people cares about being clean. */
const BATH_CARE: Record<RaceId, number> = { human: 1, elf: 1.4, dwarf: 0.9, orc: 0.6, goblin: 0.35, ratkin: 0.5, felari: 1.3 };

/** Services a town is expected to have once it reaches a size: Songs of Syx-style growing needs. */
export const SERVICES: Array<{ kind: string; name: string; at: number }> = [
  { kind: 'grave', name: 'graveyard', at: 20 },
  { kind: 'eatery', name: 'eatery', at: 30 },
  { kind: 'tavern', name: 'tavern', at: 40 },
  { kind: 'market', name: 'market', at: 50 },
  { kind: 'hospital', name: 'hospital', at: 60 },
  { kind: 'bath', name: 'bathhouse', at: 80 },
  { kind: 'decor', name: 'statue or fountain', at: 100 },
];

export class Order {
  punishment = Punish.Jail;
  /** How well the law holds, 0 to 1. */
  law = 0.4;
  /** Average mood of everyone. */
  average = 0.55;
  readonly stats: OrderStats = { crimes: 0, caught: 0, jailed: 0, stocks: 0, exiled: 0, hanged: 0, left: 0, riots: 0, smashed: 0 };
  /** A riot under way: game seconds left, and goods smashed so far. */
  riot: { left: number; smashed: number; size: number } | null = null;
  festivalDays = 0;
  festivalCooldown = 0;
  private riotCooldown = 3;
  private recentDeaths = 0;
  private deterrence = 0;
  private unpunished = 0;
  private hangGloom = 0;
  private readonly shame = new Float32Array(RACE_IDS.length);
  private readonly loot = new Map<number, Loot>();
  private readonly wantedDays = new Map<number, number>();
  private lastDay = -1;
  private moodTimer = 0;
  private readonly rng: Rng;
  // Shared parts of everyone's mood, worked out once per pass.
  private variety = 0;
  private readonly favorite = new Array<Item | null>(RACE_IDS.length).fill(null);
  private readonly friction = new Float32Array(RACE_IDS.length);
  private readonly kinShare = new Float32Array(RACE_IDS.length);
  private adults = 0;
  private jailNote = -1;
  /** How pleasant the street is around each home, by building id. */
  private readonly beauty = new Map<number, number>();
  /** Services the town has outgrown its lack of. */
  private missing: string[] = [];

  constructor(
    private readonly map: TileMap,
    private readonly colony: Colony,
    private readonly pop: Population,
    readonly founder: number,
    private readonly events: OrderEvents = {},
  ) {
    this.rng = new Rng(map.seed ^ 0x1a3);
    pop.orderHook = {
      decide: (i) => this.decide(i),
      arrive: (i) => this.arrive(i),
      work: (i, b) => this.guardWork(i, b),
    };
    pop.describeOrder = (i) => this.describe(i);
  }

  // ---------- mood ----------

  private refreshShared(): void {
    const p = this.pop;
    const c = this.colony;
    const n = Math.max(1, p.aliveCount);
    let kinds = 0;
    for (const f of FOODS) if (c.totals[f] >= Math.max(2, n / 20)) kinds++;
    this.variety = kinds;
    const counts = new Array(RACE_IDS.length).fill(0);
    let adults = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      counts[p.race[i]]++;
      if (p.age[i] >= ADULT_AGE) adults++;
    }
    this.adults = adults;
    this.beauty.clear();
    for (const b of c.buildings) if (b.kind === 'house') this.beauty.set(b.id, c.beautyAt(b.x + b.w / 2, b.y + b.h / 2));
    this.missing = this.services().filter((s) => s.due && !s.have).map((s) => s.name);
    RACE_IDS.forEach((r, k) => {
      const t = TEMPER[r];
      this.favorite[k] = t.foods.find((f) => c.totals[f] >= Math.max(1, n / 30)) ?? null;
      const others = Math.max(1, n - counts[k]);
      let bad = 0;
      let good = 0;
      for (const d of t.dislikes) bad += counts[RACE_IDS.indexOf(d)];
      for (const l of t.likes) good += counts[RACE_IDS.indexOf(l)];
      // Neighbours matter as a share of everyone not of your own people, damped while they are few.
      const weight = Math.min(1, (n - counts[k]) / Math.max(4, n * 0.3));
      this.friction[k] = weight * (-0.22 * (bad / others) + 0.1 * (good / others));
      this.kinShare[k] = counts[k] / n;
    });
  }

  /** Each service a town expects, whether it is built, and whether the town is big enough to want it. */
  services(): Array<{ name: string; at: number; have: boolean; due: boolean }> {
    const c = this.colony;
    const n = this.pop.aliveCount;
    return SERVICES.map((s) => ({
      name: s.name,
      at: s.at,
      have: c.buildings.some((b) => (s.kind === 'decor' ? b.kind === 'statue' || b.kind === 'fountain' : b.kind === s.kind)),
      due: n >= s.at,
    }));
  }

  /**
   * Everything that makes one person happy or not. Adds [reason, effect] pairs to out when given;
   * returns the mood they are heading toward.
   */
  factors(i: number, out: Array<[string, number]> | null = null): number {
    const p = this.pop;
    const c = this.colony;
    const r = p.race[i];
    const rid = RACE_IDS[r];
    const t = TEMPER[rid];
    let sum = 0.53;
    const add = (why: string, v: number): void => {
      if (Math.abs(v) < 0.005) return;
      sum += v;
      out?.push([why, v]);
    };
    // As in any growing town, people expect more of a city than of a hamlet.
    const n = p.aliveCount;
    if (n > 12) add(`Expects more of a town of ${n}`, -Math.min(0.16, 0.035 * Math.log2(n / 12)));
    for (const m of this.missing) add(`No ${m} in a town this size`, -0.025);
    const hunger = p.hunger[i];
    if (hunger >= 1) add('Starving', -0.3);
    else if (hunger > 0.8) add('Hungry', -0.15);
    else if (hunger < 0.55) add('Well fed', 0.06);
    add(`Food: ${this.variety} kind${this.variety === 1 ? '' : 's'} in store`, Math.max(-0.08, Math.min(0.09, (this.variety - 2) * 0.03)));
    const fav = this.favorite[r];
    if (fav !== null) add(`Has ${ITEM_NAMES[fav].toLowerCase()} to eat`, 0.05);
    if (p.crime[i] === CrimeState.Jailed) add('Locked in a cell', -0.25);
    else if (p.house[i] >= 0) {
      // A home's quality: its space, furnishing and hearth. Felari and elves care most.
      const q = roomQuality(c.buildingById(p.house[i]));
      add(q < 0.3 ? 'Lives in a bare, cramped house' : q < 0.5 ? 'Sleeps in a house' : q < 0.7 ? 'Lives in a comfortable house' : 'Lives in a fine house', (0.02 + 0.14 * q) * t.comfort * (1 + c.research.bonus('homes')));
    }
    else add('Sleeps rough on a bedroll', -0.08);
    if (p.house[i] >= 0 && p.crime[i] !== CrimeState.Jailed) {
      // The street outside: flower beds, statues and fountains. Elves love them; orcs and goblins hardly look.
      const bt = this.beauty.get(p.house[i]) ?? 0;
      const eye = rid === 'elf' ? 1.5 : rid === 'felari' ? 1.2 : rid === 'orc' || rid === 'goblin' ? 0.5 : 1;
      if (bt >= 0.5) add(bt < 2 ? 'Flowers on the street' : bt < 5 ? 'A handsome street' : 'A beautiful street', Math.min(0.08, 0.018 * bt) * eye);
      else if (n >= 40) add('A drab street', -Math.min(0.05, 0.02 + (n - 40) / 4000) * eye);
    }
    if (p.house[i] >= 0 && p.crime[i] !== CrimeState.Jailed) {
      const bt = p.bedTier[i];
      if (bt === 0) add('Sleeps on the floor', -0.04);
      else if (bt === 2) add('Sleeps in a soft wool bed', 0.05);
    }
    if (p.thirst[i] >= 1) add('Parched', -0.25);
    else if (p.thirst[i] > 0.8) add('Thirsty', -0.1);
    else if (p.wellWater[i]) add('Clean water from a well', 0.03);
    // Washing: elves and felari care most for a hot bath, and felari hate cold water; goblins hardly mind dirt.
    const fussy = BATH_CARE[rid];
    const clean = p.hygiene[i];
    if (clean < 0.15) add('Filthy', -0.12 * fussy);
    else if (clean < 0.35) add('Unwashed', -0.05 * fussy);
    const wk = p.washKind[i];
    if (wk === 3) add('Hot baths at the bathhouse', 0.06 * fussy);
    else if (wk === 4) add('Cold baths: no firewood at the bathhouse', 0.015);
    else if (wk === 1) add(c.cold ? 'Washes in icy water' : 'Washes in the river', (c.cold ? -0.07 : -0.03) * (rid === 'felari' ? 2 : 1));
    if (p.warmth[i] < 0.5) add('Cold', -0.12);
    if (c.cold && c.clothed) add('Warm clothes', 0.04);
    if (p.sick[i] > 0) add('Sick', -0.1);
    else if (p.health[i] < 0.5) add('Hurt', -0.08);
    // The market: a stall meal and something bought now and then. Ale bought there counts as ale.
    const shopped = c.today - p.shopDay[i] <= 1.5;
    const boughtAle = shopped && p.shopItem[i] === Item.Ale;
    if (p.marketMeal[i]) add('Ate at a market stall', 0.03);
    // Eateries and a varied diet.
    if (c.today - p.hotMealDay[i] <= 1.2) add('Hot meals at the eatery', 0.05);
    const diet = p.dietVariety(i);
    if (diet.meals >= 3) {
      if (diet.kinds === 1) add('The same food at every meal', -0.04);
      else if (diet.kinds >= 3) add('A varied diet', 0.04);
    }
    const taverned = c.today - p.tavernDay[i] <= 1.2;
    if (taverned) add('An evening at the tavern', 0.02 + 0.04 * t.ale);
    if (shopped) add(boughtAle ? 'Bought ale at the market' : `Bought ${ITEM_NAMES[p.shopItem[i]].toLowerCase()} at the market`, boughtAle ? 0.05 * t.ale : 0.05);
    if (c.merry) add('Ale last night', 0.08 * t.ale);
    else if (t.ale >= 1.5 && p.age[i] >= ADULT_AGE && !boughtAle && !taverned) add('No ale', -0.07);
    add(this.friction[r] < 0 ? 'Disliked peoples nearby' : 'Friendly peoples nearby', this.friction[r]);
    if (this.kinShare[r] < 0.15 && r !== this.founder) add(`Few other ${RACES[rid].plural.toLowerCase()}`, -0.05);
    add(this.law >= 0.4 ? 'Feels safe' : 'Lawlessness', (this.law - 0.4) * 0.22);
    const deaths = Math.min(0.15, (this.recentDeaths / Math.max(1, p.aliveCount)) * 1.5);
    if (deaths > 0.005) add('Mourning the dead', -deaths);
    if (c.bodies.length) add(c.bodies.length === 1 ? 'A body lies unburied' : `${c.bodies.length} bodies lie unburied`, -Math.min(0.14, 0.04 + 0.025 * c.bodies.length));
    if (p.wardAt[i] >= 0) add('Cared for in the hospital', 0.04);
    if (p.alarm) add('Enemies about', -0.08);
    if (this.riot) add('Unrest in the streets', -0.05);
    if (this.hangGloom > 0.005) add('Hangings', -Math.min(0.1, this.hangGloom));
    if (this.shame[r] > 0.005) add(`Their kin punished harshly`, -Math.min(0.15, this.shame[r]));
    if (this.festivalDays > 0) add('Festival', 0.15);
    add('Music and plays', c.research.bonus('mood'));
    return Math.max(0, Math.min(1, sum));
  }

  private updateMoods(seconds: number): void {
    this.refreshShared();
    const p = this.pop;
    const k = Math.min(1, seconds * MOOD_RATE);
    let total = 0;
    let n = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      const target = this.factors(i);
      p.mood[i] += (target - p.mood[i]) * k;
      total += p.mood[i];
      n++;
    }
    this.average = n ? total / n : 0.55;
  }

  /** Average mood per race, with head counts, for the panel. */
  byRace(): Array<{ race: number; count: number; mood: number }> {
    const p = this.pop;
    const sum = new Float64Array(RACE_IDS.length);
    const cnt = new Uint32Array(RACE_IDS.length);
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      sum[p.race[i]] += p.mood[i];
      cnt[p.race[i]]++;
    }
    return RACE_IDS.map((_, r) => ({ race: r, count: cnt[r], mood: cnt[r] ? sum[r] / cnt[r] : 0 })).filter((x) => x.count > 0);
  }

  /** The things weighing on (or cheering) the town, averaged over everyone, strongest first. */
  townFactors(): Array<[string, number]> {
    const p = this.pop;
    const acc = new Map<string, number>();
    let n = 0;
    const out: Array<[string, number]> = [];
    // A sample is plenty in a big town.
    const step = Math.max(1, Math.floor(p.count / 600));
    for (let i = 0; i < p.count; i += step) {
      if (!p.alive[i]) continue;
      n++;
      out.length = 0;
      this.factors(i, out);
      for (const [why, v] of out) {
        // Group the per-race lines under one heading.
        const key = why.startsWith('Has ') ? 'Favorite foods in store' : why.startsWith('Few other') ? 'Few of their own kind' : why;
        acc.set(key, (acc.get(key) ?? 0) + v);
      }
    }
    return [...acc]
      .map(([k, v]) => [k, v / Math.max(1, n)] as [string, number])
      .filter(([, v]) => Math.abs(v) >= 0.005)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  }

  // ---------- the frame ----------

  update(dt: number): void {
    const p = this.pop;
    this.moodTimer -= dt;
    if (this.moodTimer <= 0) {
      this.updateMoods(MOOD_EVERY - this.moodTimer);
      this.moodTimer = MOOD_EVERY;
    }
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.activity[i] !== Activity.Held) continue;
      p.crimeTimer[i] -= dt;
      const st = p.crime[i] as CrimeState;
      if (st === CrimeState.Jailed) {
        this.feedPrisoner(i);
        if (p.crimeTimer[i] <= 0) this.release(i, 'served their time');
      } else if (st === CrimeState.Stocks) {
        if (p.crimeTimer[i] <= 0) this.release(i, null);
      } else if (st === CrimeState.Rioting) {
        p.anim[i] += dt * 3;
        if (p.crimeTimer[i] <= 0) this.smash(i);
      } else p.rest(i, 1);
    }
    if (this.riot) {
      this.riot.left -= dt;
      let left = 0;
      for (let i = 0; i < p.count; i++) if (p.alive[i] && p.crime[i] === CrimeState.Rioting) left++;
      if (!left || this.riot.left <= 0) this.endRiot(left ? 'The rioters have worn themselves out and gone home.' : 'The riot is over: the guards have rounded up the rioters.');
    }
  }

  private feedPrisoner(i: number): void {
    const p = this.pop;
    if (p.hunger[i] < 0.55) return;
    for (const f of FOODS) {
      if (this.colony.totals[f] >= 1 && this.colony.consume(f, 1) >= 1) {
        p.hunger[i] = Math.max(0, p.hunger[i] - 0.62);
        return;
      }
    }
  }

  private release(i: number, why: string | null): void {
    const p = this.pop;
    const cell = this.cellOf(i);
    p.crime[i] = CrimeState.None;
    p.orderTarget[i] = -1;
    p.lowDays[i] = 0;
    if (cell) {
      p.x[i] = cell.standX + 0.5;
      p.y[i] = cell.standY + 0.5;
    }
    p.rest(i, this.rng.range(1, 3));
    if (why) this.wantedDays.delete(i);
  }

  // ---------- each day ----------

  newDay(day: number): void {
    if (day === this.lastDay) return;
    const first = this.lastDay < 0;
    this.lastDay = day;
    if (first) return;
    this.recentDeaths *= 0.5;
    this.deterrence *= 0.75;
    this.unpunished *= 0.8;
    this.hangGloom *= 0.6;
    for (let r = 0; r < this.shame.length; r++) this.shame[r] *= 0.7;
    if (this.festivalDays > 0) this.festivalDays--;
    if (this.festivalCooldown > 0) this.festivalCooldown--;
    if (this.riotCooldown > 0) this.riotCooldown--;
    this.leavers();
    this.crimes();
    this.updateLaw();
    this.checkRiot();
  }

  /** Guards on duty at watch houses. */
  guards(): number {
    let n = 0;
    for (const b of this.colony.buildings) if ((b.kind === 'watch' || b.kind === 'barracks') && b.shop) for (const w of b.shop.workers) if (this.pop.alive[w] && this.pop.crime[w] === CrimeState.None) n++;
    return n;
  }

  wanted(): number {
    let n = 0;
    for (let i = 0; i < this.pop.count; i++) if (this.pop.alive[i] && this.pop.crime[i] === CrimeState.Wanted) n++;
    return n;
  }

  prisoners(): number {
    let n = 0;
    for (let i = 0; i < this.pop.count; i++) if (this.pop.alive[i] && (this.pop.crime[i] === CrimeState.Jailed || (this.pop.crime[i] === CrimeState.Arrested && this.pop.orderTarget[i] >= 0))) n++;
    return n;
  }

  /** How well guards cover the town, 0 to 1. */
  coverage(): number {
    return Math.min(1, (this.guards() * PEOPLE_PER_GUARD) / Math.max(1, this.adults));
  }

  private lawTarget(): number {
    const a = Math.max(1, this.adults);
    return Math.max(0, Math.min(1, 0.3 + this.colony.research.bonus('law') + 0.5 * this.coverage() + Math.min(0.2, this.deterrence * 0.03) - Math.min(0.3, (this.wanted() * 1.5) / a) - Math.min(0.15, (this.unpunished * 0.6) / Math.sqrt(a))));
  }

  private updateLaw(): void {
    this.law += (this.lawTarget() - this.law) * 0.5;
  }

  /** People miserable for days on end pack up and go. */
  private leavers(): void {
    const p = this.pop;
    const going: number[] = [];
    const cap = Math.max(1, Math.floor(p.aliveCount * 0.08));
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.age[i] < ADULT_AGE || p.crime[i] >= CrimeState.Arrested) continue;
      if (p.mood[i] < 0.2) p.lowDays[i] = Math.min(255, p.lowDays[i] + 1);
      else p.lowDays[i] = 0;
      if (p.lowDays[i] >= 3 && going.length < cap && this.rng.chance(0.35)) going.push(i);
    }
    for (const i of going) {
      p.dropTask(i);
      p.dropCarried(i);
      p.crime[i] = CrimeState.Leaving;
      this.leave(i);
    }
    if (going.length) {
      const one = going[0];
      this.events.onNews?.(
        going.length === 1
          ? `${this.nameOf(one)} has had enough of this place and is leaving.`
          : `${going.length} unhappy people have had enough and are leaving the settlement.`,
        true,
        p.x[one],
        p.y[one],
      );
    }
  }

  private crimes(): void {
    const p = this.pop;
    const reports: Array<{ i: number; text: string }> = [];
    // Wanted people who are never caught get away with it.
    for (const [i, d] of this.wantedDays) {
      if (!p.alive[i] || p.crime[i] !== CrimeState.Wanted) {
        this.wantedDays.delete(i);
        continue;
      }
      if (d >= 6) {
        p.crime[i] = CrimeState.None;
        this.wantedDays.delete(i);
        this.loot.delete(i);
        this.unpunished++;
      } else this.wantedDays.set(i, d + 1);
    }
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.age[i] < ADULT_AGE || p.crime[i] !== CrimeState.None || p.mood[i] >= 0.35) continue;
      const t = TEMPER[RACE_IDS[p.race[i]]];
      // Thieves and brawlers keep to the dark: torches nearby cut crime by more than half.
      const lit = this.colony.litAt(p.x[i], p.y[i]) ? 0.4 : 1;
      const chance = Math.min(0.2, (0.35 - p.mood[i]) * 0.55 * t.crime * (1.2 - this.law)) * lit;
      if (!this.rng.chance(chance)) continue;
      const text = this.rng.chance(0.4) ? this.brawl(i) : null;
      const what = text ?? this.theft(i);
      if (!what) continue;
      p.crime[i] = CrimeState.Wanted;
      this.wantedDays.set(i, 0);
      this.stats.crimes++;
      reports.push({ i, text: what });
    }
    if (!reports.length) return;
    const guarded = this.guards() > 0;
    const watchLock = lockReason(this.colony, 'watch');
    const tail = guarded ? '' : watchLock ? ` No guards yet (watch houses: ${watchLock.toLowerCase()}). Torches keep thieves off lit streets.` : ' No guards to catch them: build a watch house.';
    if (reports.length <= 2) for (const r of reports) this.events.onNews?.(r.text + tail, true, p.x[r.i], p.y[r.i]);
    else this.events.onNews?.(`A bad night: ${reports.length} crimes, thefts and brawls.${tail}`, true, p.x[reports[0].i], p.y[reports[0].i]);
  }

  /** A fight with someone of a people they dislike, if one is near. */
  private brawl(i: number): string | null {
    const p = this.pop;
    const t = TEMPER[RACE_IDS[p.race[i]]];
    if (!t.dislikes.length) return null;
    const hate = new Set(t.dislikes.map((d) => RACE_IDS.indexOf(d)));
    let victim = -1;
    for (let k = 0; k < 40 && victim < 0; k++) {
      const j = this.rng.int(0, p.count);
      if (!p.alive[j] || j === i || p.age[j] < ADULT_AGE || p.crime[j] >= CrimeState.Arrested || !hate.has(p.race[j])) continue;
      if ((p.x[j] - p.x[i]) ** 2 + (p.y[j] - p.y[i]) ** 2 < 30 * 30) victim = j;
    }
    if (victim < 0) return null;
    const vName = this.nameOf(victim);
    p.health[victim] -= this.rng.range(0.12, 0.32);
    p.health[i] = Math.max(0.05, p.health[i] - 0.06);
    if (p.health[victim] <= 0) {
      p.kill(victim, `been beaten to death by ${this.nameOf(i)}`);
      return `Murder! ${this.nameOf(i)} killed ${vName} in a brawl.`;
    }
    return `Brawl: ${this.nameOf(i)} beat ${vName} bloody.`;
  }

  /** Steals coin or valuable goods from the stores. */
  private theft(i: number): string | null {
    const c = this.colony;
    if (c.coin >= 25 && this.rng.chance(0.35)) {
      const coin = Math.min(Math.floor(c.coin * 0.15), this.rng.int(6, 24));
      c.coin -= coin;
      this.loot.set(i, { item: Item.None, amount: 0, coin, what: 'theft' });
      return `Theft: ${coin} coin missing from the treasury. ${this.nameOf(i)} is suspected.`;
    }
    // The most valuable thing in store that there is a fair amount of.
    let best: Item = Item.None;
    let bestV = 0;
    for (const it of [Item.Cloth, Item.Ale, Item.Wool, Item.Meat, Item.Fruit, Item.Eggs, Item.Fish, Item.Rations, Item.Stone, Item.Wood]) {
      const have = c.totals[it];
      if (have < 4) continue;
      const v = ITEM_VALUE[it] * Math.min(12, have) * this.rng.range(0.6, 1.4);
      if (v > bestV) {
        bestV = v;
        best = it;
      }
    }
    if (best === Item.None) return null;
    const amount = c.consume(best, Math.min(Math.floor(c.totals[best] * 0.4), this.rng.int(4, 13)));
    if (amount <= 0) return null;
    this.loot.set(i, { item: best, amount, coin: 0, what: 'theft' });
    return `Theft: ${amount} ${ITEM_NAMES[best].toLowerCase()} stolen from the stores. ${this.nameOf(i)} is suspected.`;
  }

  // ---------- riots ----------

  private checkRiot(): void {
    const p = this.pop;
    if (this.riot || this.riotCooldown > 0 || this.adults < 10) return;
    let sum = 0;
    let n = 0;
    let low = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.age[i] < ADULT_AGE || p.crime[i] >= CrimeState.Arrested) continue;
      sum += p.mood[i];
      n++;
      if (p.mood[i] < 0.25) low++;
    }
    if (!n || sum / n >= 0.3 || low / n < 0.3) return;
    this.startRiot();
  }

  /** The angriest take to the streets and smash what is in the stores. */
  startRiot(): void {
    const p = this.pop;
    const angry: number[] = [];
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.age[i] < ADULT_AGE || p.crime[i] > CrimeState.Wanted) continue;
      if (p.mood[i] < 0.28) angry.push(i);
    }
    if (!angry.length) return;
    angry.sort((a, b) => p.mood[a] - p.mood[b]);
    const rioters = angry.slice(0, Math.max(3, Math.ceil(this.adults * 0.4)));
    for (const i of rioters) {
      p.dropTask(i);
      p.dropCarried(i);
      p.crime[i] = CrimeState.Rioting;
      this.wantedDays.delete(i);
      p.rest(i, this.rng.range(0, 2));
    }
    this.riot = { left: RIOT_SECONDS, smashed: 0, size: rioters.length };
    this.stats.riots++;
    const one = rioters[0];
    this.events.onNews?.(`Riot! ${rioters.length} angry townsfolk are smashing the stores. Guards will round them up; a festival would calm them.`, true, p.x[one], p.y[one]);
  }

  private endRiot(text: string): void {
    const p = this.pop;
    const smashed = this.riot?.smashed ?? 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.crime[i] !== CrimeState.Rioting) continue;
      p.crime[i] = CrimeState.None;
      if (p.activity[i] === Activity.Held) p.rest(i, 1);
    }
    this.riot = null;
    this.riotCooldown = 4;
    this.events.onNews?.(`${text}${smashed ? ` They smashed ${smashed} goods.` : ''}`, false);
  }

  private smash(i: number): void {
    const p = this.pop;
    const c = this.colony;
    const t = p.tileOf(i);
    const it = c.itemType[t];
    if (it !== Item.None && c.itemAmt[t] > c.outgoing[t]) {
      const n = c.take(t, Math.min(c.itemAmt[t] - c.outgoing[t], this.rng.int(2, 6)));
      if (this.riot) this.riot.smashed += n;
      this.stats.smashed += n;
    }
    p.rest(i, this.rng.range(0.5, 2));
  }

  /** A festival: coin (and ale, if there is any) for everyone. Lifts spirits for three days. */
  festivalCost(): number {
    return Math.ceil(this.pop.aliveCount * 1.5);
  }

  holdFestival(): string | null {
    if (this.festivalCooldown > 0) return `Too soon for another festival (${this.festivalCooldown} days).`;
    const cost = this.festivalCost();
    if (this.colony.coin < cost) return `A festival costs ${cost} coin.`;
    this.colony.coin -= cost;
    const ale = this.colony.consume(Item.Ale, Math.ceil(this.pop.aliveCount / 4));
    this.festivalDays = 3;
    this.festivalCooldown = 12;
    const p = this.pop;
    for (let i = 0; i < p.count; i++) if (p.alive[i]) p.mood[i] = Math.min(1, p.mood[i] + 0.1 + (ale ? 0.04 : 0));
    if (this.riot) this.endRiot('The festival has calmed the rioters.');
    return null;
  }

  // ---------- guards and punishment ----------

  /** A free guard: chase the nearest criminal or rioter, else walk a patrol. */
  private guardWork(i: number, b: Building): boolean {
    const p = this.pop;
    if (p.crime[i] !== CrimeState.None) return false;
    const target = this.pickQuarry(i);
    if (target >= 0) {
      p.orderTarget[i] = target;
      p.request(i, this.standNear(p.tileOf(target)), Goal.Order);
      return true;
    }
    // Patrol the streets near the watch house and the stores.
    const W = this.map.width;
    const from = this.rng.chance(0.5) || !this.colony.stockpiles.length ? { x: b.door.x, y: b.door.y } : (() => {
      const s = this.colony.stockpiles[this.rng.int(0, this.colony.stockpiles.length)];
      return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
    })();
    for (let k = 0; k < 8; k++) {
      const x = Math.floor(from.x + this.rng.range(-10, 10));
      const y = Math.floor(from.y + this.rng.range(-10, 10));
      if (x < 0 || y < 0 || x >= W || y >= this.map.height) continue;
      const t = y * W + x;
      if (!p.finder.walkable(t)) continue;
      p.orderTarget[i] = -2;
      p.request(i, t, Goal.Order);
      return true;
    }
    return false;
  }

  /** The nearest criminal or rioter no other guard is after. */
  private pickQuarry(i: number): number {
    const p = this.pop;
    const taken = new Set<number>();
    for (const b of this.colony.buildings) {
      if ((b.kind !== 'watch' && b.kind !== 'barracks') || !b.shop) continue;
      for (const g of b.shop.workers) if (g !== i && p.alive[g] && p.orderTarget[g] >= 0) taken.add(p.orderTarget[g]);
    }
    let best = -1;
    let bestD = 90 * 90;
    for (let j = 0; j < p.count; j++) {
      if (!p.alive[j] || (p.crime[j] !== CrimeState.Wanted && p.crime[j] !== CrimeState.Rioting) || taken.has(j)) continue;
      const d = (p.x[j] - p.x[i]) ** 2 + (p.y[j] - p.y[i]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    return best;
  }

  private standNear(t: number): number {
    if (this.pop.finder.walkable(t)) return t;
    const W = this.map.width;
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const n = t + dy * W + dx;
      if (n >= 0 && n < W * this.map.height && this.pop.finder.walkable(n)) return n;
    }
    return t;
  }

  private isGuard(i: number): boolean {
    const b = this.pop.job[i] >= 0 ? this.colony.buildingById(this.pop.job[i]) : undefined;
    return b?.kind === 'watch' || b?.kind === 'barracks';
  }

  /** Takes charge of people the law has business with. */
  private decide(i: number): boolean {
    const p = this.pop;
    switch (p.crime[i] as CrimeState) {
      case CrimeState.Arrested:
        this.toPunishment(i);
        return true;
      case CrimeState.Stocks:
        this.walkTo(i, this.stocksSpot());
        return true;
      case CrimeState.Jailed:
        // Out of the cell somehow (a reload of state): back in.
        this.toPunishment(i);
        return true;
      case CrimeState.Rioting:
        this.riotStep(i);
        return true;
      case CrimeState.Leaving:
        this.leave(i);
        return true;
      default:
        return false;
    }
  }

  private walkTo(i: number, t: number): void {
    this.pop.request(i, t, Goal.Order);
  }

  private riotStep(i: number): void {
    const p = this.pop;
    // Head for goods to smash.
    const t = this.colony.findItem(p.x[i], p.y[i], () => true, true);
    if (t >= 0) {
      p.orderTarget[i] = t;
      this.walkTo(i, t);
      return;
    }
    p.rest(i, this.rng.range(2, 5));
  }

  private leave(i: number): void {
    const L = this.map.landing;
    this.walkTo(i, L.y * this.map.width + L.x);
  }

  private arrive(i: number): void {
    const p = this.pop;
    const st = p.crime[i] as CrimeState;
    if (st === CrimeState.None && this.isGuard(i)) {
      const q = p.orderTarget[i];
      p.orderTarget[i] = -1;
      if (q >= 0 && p.alive[q] && (p.crime[q] === CrimeState.Wanted || p.crime[q] === CrimeState.Rioting)) {
        const d2 = (p.x[q] - p.x[i]) ** 2 + (p.y[q] - p.y[i]) ** 2;
        if (d2 <= 2.2 * 2.2) {
          this.arrest(q, i);
          p.rest(i, 2);
          return;
        }
        // They moved on: follow.
        p.orderTarget[i] = q;
        p.request(i, this.standNear(p.tileOf(q)), Goal.Order);
        return;
      }
      p.rest(i, this.rng.range(2, 6));
      return;
    }
    if (st === CrimeState.Arrested) {
      const cell = this.cellOf(i);
      if (!cell) {
        p.crime[i] = CrimeState.Stocks;
        this.walkTo(i, this.stocksSpot());
        return;
      }
      p.crime[i] = CrimeState.Jailed;
      p.activity[i] = Activity.Held;
      p.goal[i] = Goal.None;
      p.x[i] = cell.x + 0.5;
      p.y[i] = cell.y + 0.5;
      p.dir[i] = [2, 4, 6, 0][cell.facing];
      p.crimeTimer[i] = JAIL_SECONDS;
      return;
    }
    if (st === CrimeState.Stocks) {
      p.activity[i] = Activity.Held;
      p.goal[i] = Goal.None;
      p.crimeTimer[i] = STOCKS_SECONDS;
      p.health[i] = Math.max(0.1, p.health[i] - 0.1);
      p.dir[i] = 2;
      return;
    }
    if (st === CrimeState.Rioting) {
      p.activity[i] = Activity.Held;
      p.goal[i] = Goal.None;
      p.crimeTimer[i] = SMASH_SECONDS * this.rng.range(0.7, 1.3);
      return;
    }
    if (st === CrimeState.Leaving) {
      const L = this.map.landing;
      if ((p.x[i] - L.x - 0.5) ** 2 + (p.y[i] - L.y - 0.5) ** 2 < 4) {
        this.stats.left++;
        p.kill(i, 'packed up and left the settlement', true);
      } else this.leave(i);
      return;
    }
    p.rest(i, 1);
  }

  /** Where the stocks stand: outside the watch house, or by the camp. */
  private stocksSpot(): number {
    const W = this.map.width;
    const watch = this.colony.buildings.find((b) => b.kind === 'watch');
    if (watch) {
      const d = watch.door;
      const out = watch.rot === 0 ? [0, 1] : watch.rot === 1 ? [-1, 0] : watch.rot === 2 ? [0, -1] : [1, 0];
      return this.standNear((d.y + out[1] * 2) * W + d.x + out[0] * 2);
    }
    const L = this.map.landing;
    return this.standNear((L.y + 2) * W + L.x + 2);
  }

  /** The cell a prisoner has been given, if any. */
  private cellOf(i: number): { x: number; y: number; standX: number; standY: number; facing: number } | null {
    const key = this.pop.orderTarget[i];
    if (key < 0) return null;
    const b = this.colony.buildingById(Math.floor(key / 64));
    const st = b?.kind === 'jail' ? b.shop?.stations[key % 64] : undefined;
    return st ?? null;
  }

  /** A free jail cell's key (building id * 64 + cell), or -1. */
  private freeCell(): number {
    const p = this.pop;
    const used = new Set<number>();
    for (let i = 0; i < p.count; i++) if (p.alive[i] && (p.crime[i] === CrimeState.Arrested || p.crime[i] === CrimeState.Jailed) && p.orderTarget[i] >= 0) used.add(p.orderTarget[i]);
    for (const b of this.colony.buildings) {
      if (b.kind !== 'jail' || !b.shop) continue;
      for (let k = 0; k < b.shop.stations.length; k++) if (!used.has(b.id * 64 + k)) return b.id * 64 + k;
    }
    return -1;
  }

  /** Jail cells in all, and how many are taken. */
  cells(): { total: number; used: number } {
    let total = 0;
    for (const b of this.colony.buildings) if (b.kind === 'jail' && b.shop) total += b.shop.stations.length;
    return { total, used: this.prisoners() };
  }

  private toPunishment(i: number): void {
    const p = this.pop;
    const c = this.cellOf(i);
    if (!c) {
      p.crime[i] = CrimeState.Stocks;
      this.walkTo(i, this.stocksSpot());
      return;
    }
    p.crime[i] = CrimeState.Arrested;
    this.walkTo(i, c.standY * this.map.width + c.standX);
  }

  /** A guard has caught someone: hand back what they stole and punish them. */
  arrest(q: number, guard: number): void {
    const p = this.pop;
    const c = this.colony;
    const rioter = p.crime[q] === CrimeState.Rioting;
    p.dropTask(q);
    p.dropCarried(q);
    this.wantedDays.delete(q);
    const loot = this.loot.get(q);
    this.loot.delete(q);
    let back = '';
    if (loot) {
      if (loot.coin) {
        c.coin += loot.coin;
        back = ` ${loot.coin} coin recovered.`;
      } else if (loot.amount) {
        c.drop(p.tileOf(q), loot.item, loot.amount);
        back = ` ${loot.amount} ${ITEM_NAMES[loot.item].toLowerCase()} recovered.`;
      }
    }
    this.stats.caught++;
    const name = this.nameOf(q);
    const race = p.race[q];
    const deed = rioter ? 'rioting' : 'their crime';
    let how = this.punishment;
    if (how === Punish.Jail && this.freeCell() < 0) {
      how = Punish.Stocks;
      if (this.lastDay !== this.jailNote) {
        this.jailNote = this.lastDay;
        this.events.onNews?.(c.buildings.some((b) => b.kind === 'jail') ? 'The jail is full: criminals go to the stocks instead.' : `No jail: criminals go to the stocks instead.${lockReason(c, 'jail') ? '' : ' Build a jail (Build ▸ Jail).'}`, false);
      }
    }
    let text: string;
    switch (how) {
      case Punish.Jail: {
        p.orderTarget[q] = this.freeCell();
        p.crime[q] = CrimeState.Arrested;
        this.stats.jailed++;
        this.deterrence += 1;
        text = `${name} was caught and taken to jail for ${deed}.${back}`;
        this.toPunishment(q);
        break;
      }
      case Punish.Stocks:
        p.orderTarget[q] = -1;
        p.crime[q] = CrimeState.Stocks;
        this.stats.stocks++;
        this.deterrence += 0.7;
        this.shame[race] += 0.02;
        text = `${name} was caught and put in the stocks for ${deed}.${back}`;
        this.walkTo(q, this.stocksSpot());
        break;
      case Punish.Exile:
        this.stats.exiled++;
        this.deterrence += 2;
        this.shame[race] += 0.05;
        text = `${name} was caught and driven out of the settlement for ${deed}.${back}`;
        p.kill(q, 'been exiled', true);
        break;
      default:
        this.stats.hanged++;
        this.deterrence += 4;
        this.shame[race] += 0.12;
        this.hangGloom += 0.04;
        text = `${name} was caught and hanged for ${deed}.${back}`;
        p.kill(q, `been hanged for ${deed}`, true);
        break;
    }
    // Rioters are many: tell of them in the riot's own news.
    if (!rioter) this.events.onNews?.(text, false, p.x[guard], p.y[guard]);
  }

  /** Called when anyone dies or leaves, for mourning. */
  noteDeath(left: boolean): void {
    if (!left) this.recentDeaths++;
  }

  // ---------- describing ----------

  nameOf(i: number): string {
    const rid = this.pop.raceId(i);
    return `${personName(rid, this.pop.seed[i])} the ${RACES[rid].name.toLowerCase()}`;
  }

  /** What the law has to do with someone right now, for their card's "Doing" line. */
  describe(i: number): string | null {
    const p = this.pop;
    switch (p.crime[i] as CrimeState) {
      case CrimeState.Arrested:
        return 'Being taken to jail';
      case CrimeState.Jailed:
        return `In jail, ${Math.max(1, Math.ceil(p.crimeTimer[i] / DAY_SECONDS))} day${p.crimeTimer[i] > DAY_SECONDS ? 's' : ''} left`;
      case CrimeState.Stocks:
        return p.activity[i] === Activity.Held ? 'In the stocks' : 'Being put in the stocks';
      case CrimeState.Rioting:
        return p.activity[i] === Activity.Held ? 'Smashing the stores' : 'Rioting';
      case CrimeState.Leaving:
        return 'Leaving the settlement for good';
      default:
        break;
    }
    if (p.goal[i] === Goal.Order && (p.activity[i] === Activity.Walking || p.activity[i] === Activity.WaitingForPath) && this.isGuard(i)) {
      const q = p.orderTarget[i];
      return q >= 0 && p.alive[q] ? `Chasing ${personName(p.raceId(q), p.seed[q])}` : 'On patrol';
    }
    if ((p.activity[i] === Activity.Resting || p.activity[i] === Activity.Idle) && p.goal[i] === Goal.None && this.isGuard(i)) return 'Standing watch';
    return null;
  }

  /** A word for a mood. */
  static moodWord(m: number): string {
    return m < 0.2 ? 'Miserable' : m < 0.35 ? 'Unhappy' : m < 0.5 ? 'Discontent' : m < 0.65 ? 'Content' : m < 0.8 ? 'Happy' : 'Delighted';
  }

  static moodColor(m: number): string {
    return m < 0.2 ? '#c8553d' : m < 0.35 ? '#d9792e' : m < 0.5 ? '#d9c441' : m < 0.65 ? '#a8c060' : '#7fbf4a';
  }

  /** Legal trouble for a person's card, or null. */
  status(i: number): string | null {
    const p = this.pop;
    if (p.crime[i] === CrimeState.Wanted) {
      const l = this.loot.get(i);
      return l ? `Wanted for theft${l.coin ? ` (${l.coin} coin)` : l.amount ? ` (${l.amount} ${ITEM_NAMES[l.item].toLowerCase()})` : ''}` : 'Wanted for assault';
    }
    if (p.crime[i] === CrimeState.Rioting) return 'Rioting';
    return null;
  }
}
