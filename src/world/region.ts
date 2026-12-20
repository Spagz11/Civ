import { Rng } from '../core/rng';
import { ARMOURS, ITEM_COUNT, ITEM_VALUE, Item, TRADE_GOODS, WEAPONS } from '../sim/items';
import { type Continent, Land, landName } from './continent';
import type { RaceId } from './races';

export { Land, landName };

/**
 * The settlement's place in the world: the continent around it and the towns it trades
 * with, the nearest of the peoples' towns. Each town has its own needs, so the same good
 * fetches different prices in different places, and every town's caravans walk in from
 * its side of the map, taking as many days as the road is long.
 */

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
  dwarf: [Item.Stone, Item.Ale, Item.Ore, Item.Iron, Item.Bricks],
  orc: [Item.Meat, Item.Wood, Item.Wool, Item.Hide, Item.Leather],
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

export class Region {
  readonly W: number;
  readonly H: number;
  readonly seed: number;
  readonly height: Float32Array;
  readonly land: Uint8Array;
  readonly river: Uint8Array;
  readonly home: { x: number; y: number };
  readonly towns: Town[] = [];
  private readonly rng: Rng;

  constructor(
    readonly continent: Continent,
    home: { x: number; y: number },
    readonly founder: RaceId,
    /** How many of the nearest towns trade with the settlement. */
    partners = 12,
  ) {
    this.W = continent.W;
    this.H = continent.H;
    this.seed = continent.seed;
    this.height = continent.height;
    this.land = continent.land;
    this.river = continent.river;
    this.home = { x: home.x, y: home.y };
    this.rng = new Rng(continent.seed ^ 0x7e61 ^ (home.x * 977 + home.y * 31));
    // The nearest towns, and always the nearest of the founder's own kin.
    const byDist = [...continent.seats].sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y));
    const chosen = byDist.slice(0, partners);
    const kin = byDist.find((s) => s.race === founder);
    if (kin && !chosen.includes(kin)) chosen[chosen.length - 1] = kin;
    for (const seat of chosen) {
      const race = seat.race;
      const dist = Math.hypot(seat.x - home.x, seat.y - home.y);
      const base = new Float32Array(ITEM_COUNT).fill(1);
      for (const it of TRADE_GOODS) base[it] = 0.85 + this.rng.next() * 0.3;
      for (const it of MAKES[race]) base[it] *= 0.62;
      for (const it of WANTS[race]) base[it] *= 1.55;
      // Distant towns pay more for what they lack: the road is long.
      for (const it of TRADE_GOODS) base[it] *= 1 + dist / 330;
      const town: Town = {
        id: this.towns.length,
        name: seat.name,
        race,
        size: seat.size,
        x: seat.x,
        y: seat.y,
        days: Math.max(1, Math.round(dist / 12)),
        relation: firstRelation(race, founder) - Math.max(0, dist - 40) / 4,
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
    }
  }

  private coinTarget(t: Town): number {
    return 160 * t.size + 60;
  }

  private stockTarget(t: Town, it: Item): number {
    if (t.makes.includes(it)) return 50 * t.size;
    if (t.wants.includes(it)) return 2;
    // Arms are scarce: few towns part with them.
    if (WEAPONS.includes(it) || ARMOURS.includes(it)) return 1.5 * t.size;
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

