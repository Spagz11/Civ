import type { Building, Colony } from './colony';
import { ARMOURS, Item, WEAPONS } from './items';
import type { Population } from './population';

/**
 * The army. Full-time soldiers belong to a barracks: they drill at the training grounds and walk
 * the streets as guards, and they turn out against any enemy that comes near. The reserve are
 * ordinary workers who are taken off work a few days at a time to train, then go back to their
 * jobs; when the army is mobilised they take up arms with the soldiers. Everyone in the army
 * carries the best weapon and armour in the stores, which they pick up at the training grounds.
 */

/** How strong each people is in a fight. */
export const STRENGTH: Record<string, number> = { human: 1, elf: 0.95, dwarf: 1.2, orc: 1.4, goblin: 0.75, ratkin: 0.85, felari: 1.05 };

/** How hard each weapon hits, with bare hands or a club as 1. */
export const WEAPON_POWER: Partial<Record<Item, number>> = {
  [Item.WoodSword]: 1.4,
  [Item.Spear]: 1.6,
  [Item.Bow]: 1.7,
  [Item.IronSword]: 2.4,
};
/** How far each weapon reaches, in tiles (bows shoot). */
export const WEAPON_REACH: Partial<Record<Item, number>> = { [Item.Spear]: 1.5, [Item.Bow]: 5 };
/** How much of each blow armour turns aside. */
export const ARMOUR_GUARD: Partial<Record<Item, number>> = { [Item.LeatherArmor]: 0.3, [Item.IronArmor]: 0.55 };

/** Soldiers each barracks weapon rack has room for. */
export const SOLDIERS_PER_RACK = 3;
/** People each training dummy can drill at once. */
export const TRAINEES_PER_DUMMY = 2;
/** Days a reservist spends at the training grounds each time. */
export const STINT_DAYS = 3;
/** Training gained from one bout at a dummy (a bout is DRILL_SECONDS). */
export const DRILL_GAIN = 0.035;
export const DRILL_SECONDS = 30;
/** Training slips a little each day without practice. */
const DRILL_FADE = 0.01;

export const MIL_NONE = 0;
export const MIL_SOLDIER = 1;
export const MIL_RESERVE = 2;

export class Military {
  /** Full-time soldiers wanted, across all barracks. */
  soldiersWanted = 0;
  /** Reservists wanted. */
  reserveWanted = 0;
  /** The reserve is called up to fight. */
  mobilised = false;

  constructor(
    private readonly colony: Colony,
    private readonly pop: Population,
  ) {}

  barracks(): Building[] {
    return this.colony.buildings.filter((b) => b.kind === 'barracks' && b.shop);
  }
  grounds(): Building[] {
    return this.colony.buildings.filter((b) => b.kind === 'training' && b.shop);
  }

  /** Soldiers the barracks have room for. */
  barracksRoom(): number {
    return this.barracks().reduce((n, b) => n + Math.max(1, b.shop!.stations.length) * SOLDIERS_PER_RACK, 0);
  }
  /** People the training grounds can drill at once. */
  groundsRoom(): number {
    return this.grounds().reduce((n, b) => n + Math.max(1, b.shop!.stations.length) * TRAINEES_PER_DUMMY, 0);
  }

  soldiers(): number[] {
    const out: number[] = [];
    for (const b of this.barracks()) for (const w of b.shop!.workers) if (this.pop.alive[w]) out.push(w);
    return out;
  }
  reservists(): number[] {
    const p = this.pop;
    const out: number[] = [];
    for (let i = 0; i < p.count; i++) if (p.alive[i] && p.mil[i] === MIL_RESERVE) out.push(i);
    return out;
  }
  /** Reservists at the training grounds now. */
  training(): number[] {
    const out: number[] = [];
    for (const b of this.grounds()) for (const w of b.shop!.workers) if (this.pop.alive[w]) out.push(w);
    return out;
  }

  /** Every couple of seconds: share soldiers out to the barracks, keep the reserve its size, rotate training. */
  update(today: number): void {
    const p = this.pop;
    // Soldiers: fill the barracks in turn.
    let left = Math.min(this.soldiersWanted, this.barracksRoom());
    for (const b of this.barracks()) {
      const cap = Math.max(1, b.shop!.stations.length) * SOLDIERS_PER_RACK;
      b.shop!.wanted = Math.min(cap, left);
      left -= b.shop!.wanted;
    }
    for (let i = 0; i < p.count; i++) if (p.mil[i] === MIL_SOLDIER) p.mil[i] = MIL_NONE;
    for (const w of this.soldiers()) p.mil[w] = MIL_SOLDIER;
    // The reserve: keep the best trained, add grown, healthy people who aren't soldiers.
    const reserve = this.reservists();
    if (reserve.length > this.reserveWanted) {
      reserve.sort((a, b) => p.drill[a] - p.drill[b]);
      for (const i of reserve.slice(0, reserve.length - this.reserveWanted)) this.release(i);
    } else if (reserve.length < this.reserveWanted) {
      let need = this.reserveWanted - reserve.length;
      for (let i = 0; i < p.count && need > 0; i++) {
        if (!p.alive[i] || p.mil[i] !== MIL_NONE || p.isChild(i) || p.crime[i] !== 0) continue;
        p.mil[i] = MIL_RESERVE;
        need--;
      }
    }
    // Training: stints end, and the least trained go in while there is room.
    for (const b of this.grounds()) {
      for (const w of [...b.shop!.workers]) {
        if (!p.alive[w] || p.mil[w] !== MIL_RESERVE || today >= p.trainUntil[w] || (p.drill[w] >= 1 && today >= p.trainUntil[w] - STINT_DAYS + 1)) this.endStint(w, b);
      }
    }
    if (this.mobilised) return;
    let room = this.groundsRoom() - this.training().length;
    if (room <= 0) return;
    const waiting = this.reservists()
      .filter((i) => p.trainUntil[i] <= today && p.drill[i] < 0.95 && !p.isChild(i))
      .sort((a, b) => p.drill[a] - p.drill[b]);
    for (const i of waiting) {
      if (room <= 0) break;
      const g = this.grounds().find((b) => b.shop!.workers.length < Math.max(1, b.shop!.stations.length) * TRAINEES_PER_DUMMY);
      if (!g) break;
      p.dropTask(i);
      p.job[i] = g.id;
      g.shop!.workers.push(i);
      g.shop!.wanted = g.shop!.workers.length;
      p.trainUntil[i] = today + STINT_DAYS;
      room--;
    }
  }

  /** A reservist goes back to the work pool after training. */
  private endStint(i: number, g: Building): void {
    const k = g.shop!.workers.indexOf(i);
    if (k >= 0) g.shop!.workers.splice(k, 1);
    g.shop!.wanted = g.shop!.workers.length;
    if (this.pop.job[i] === g.id) this.pop.job[i] = -1;
  }

  /** Someone leaves the reserve. */
  private release(i: number): void {
    this.pop.mil[i] = MIL_NONE;
    for (const g of this.grounds()) if (g.shop!.workers.includes(i)) this.endStint(i, g);
  }

  /** Once a day: training fades a little without practice. */
  daily(): void {
    const p = this.pop;
    for (let i = 0; i < p.count; i++) if (p.alive[i] && p.drill[i] > 0) p.drill[i] = Math.max(0, p.drill[i] - DRILL_FADE);
  }

  /** At the training grounds: swap for a better weapon or armour from the stores, if there is one. */
  equip(i: number): void {
    const c = this.colony;
    const p = this.pop;
    const at = p.tileOf(i);
    const best = (list: readonly Item[], value: (it: Item) => number, have: Item): Item => {
      let pick = have;
      for (const it of list) if (c.totals[it] >= 1 && value(it) > value(pick)) pick = it;
      return pick;
    };
    const w = best(WEAPONS, (it) => WEAPON_POWER[it] ?? 1, p.weapon[i] as Item);
    if (w !== p.weapon[i] && c.consume(w, 1) >= 1) {
      if (p.weapon[i]) c.drop(at, p.weapon[i], 1);
      p.weapon[i] = w;
    }
    const a = best(ARMOURS, (it) => ARMOUR_GUARD[it] ?? 0, p.armour[i] as Item);
    if (a !== p.armour[i] && c.consume(a, 1) >= 1) {
      if (p.armour[i]) c.drop(at, p.armour[i], 1);
      p.armour[i] = a;
    }
  }

  /** How hard someone hits, from their weapon, training and research. */
  attack(i: number): number {
    const p = this.pop;
    return (WEAPON_POWER[p.weapon[i] as Item] ?? 1) * (1 + 0.6 * p.drill[i]) * this.colony.research.skill('combat');
  }
  /** What part of a blow gets through their armour (and skill at dodging). */
  defence(i: number): number {
    const p = this.pop;
    return (1 - (ARMOUR_GUARD[p.armour[i] as Item] ?? 0)) * (1 - 0.25 * p.drill[i]);
  }
  reach(i: number): number {
    return WEAPON_REACH[this.pop.weapon[i] as Item] ?? 0;
  }

  /** Average training of the army, 0 to 1. */
  readiness(): number {
    const all = [...this.soldiers(), ...this.reservists()];
    if (!all.length) return 0;
    return all.reduce((s, i) => s + this.pop.drill[i], 0) / all.length;
  }

  /** How the army is armed: counts of each weapon and armour carried. */
  kit(): Map<Item, number> {
    const m = new Map<Item, number>();
    for (const i of [...this.soldiers(), ...this.reservists()]) {
      const w = this.pop.weapon[i] as Item;
      const a = this.pop.armour[i] as Item;
      m.set(w, (m.get(w) ?? 0) + 1);
      if (a) m.set(a, (m.get(a) ?? 0) + 1);
    }
    return m;
  }
}
