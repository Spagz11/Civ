import { Rng } from '../core/rng';
import { RACE_IDS } from '../render/peopleArt';
import type { TileMap } from '../world/mapgen';
import type { Animals } from './animals';
import { AnimalState, SPECIES } from './animals';
import type { Colony } from './colony';
import { ITEM_NAMES, ITEM_VALUE, Item } from './items';
import type { PathFinder } from './pathfinding';
import { Activity, type Population, dirOf } from './population';
import { DAY_SECONDS, Season } from './time';
import { STRENGTH } from './military';

export enum FoeKind {
  Wolf = 0,
  Bear = 1,
  Bandit = 2,
}

interface FoeSpec {
  name: string;
  plural: string;
  hp: number;
  speed: number;
  damage: number;
  cooldown: number;
  reach: number;
  /** Meat left when one is killed. */
  meat: number;
}

export const FOES: FoeSpec[] = [
  { name: 'wolf', plural: 'wolves', hp: 1, speed: 2.1, damage: 0.13, cooldown: 1.1, reach: 0.85, meat: 4 },
  { name: 'bear', plural: 'bears', hp: 3.4, speed: 1.55, damage: 0.3, cooldown: 1.7, reach: 1.05, meat: 18 },
  { name: 'bandit', plural: 'bandits', hp: 1.25, speed: 1.5, damage: 0.15, cooldown: 1.25, reach: 0.9, meat: 0 },
];

/** How hard each race hits in a fight (1 is normal). */
const FIGHTER_SPEED = 1.65;
const FIGHTER_DAMAGE = 0.27;
const FIGHTER_COOLDOWN = 1.15;
const FIGHTER_REACH = 0.9;
/** People closer than this to an enemy run home to hide (unless called to arms). */
const DANGER_RANGE = 24;

export enum FoeMode {
  /** Bandits waiting at the edge for their demand to be answered. */
  Gather = 0,
  Hunt = 1,
  Steal = 2,
  Leave = 3,
}

export interface Mover {
  path: Int32Array | null;
  pos: number;
  /** Seconds until a new path may be asked for. */
  repath: number;
  goal: number;
}

export interface Foe {
  id: number;
  kind: FoeKind;
  band: Band;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  mode: FoeMode;
  /** Target: a person, an animal or a stockpile tile. */
  tType: 'none' | 'person' | 'animal' | 'tile';
  target: number;
  retarget: number;
  cooldown: number;
  dir: number;
  anim: number;
  moving: boolean;
  /** Seconds left feeding on a kill (beasts). */
  feeding: number;
  look: number;
  race: number;
  loot: Item;
  lootAmt: number;
  mover: Mover;
  /** Flash red for a moment after a hit. */
  hurt: number;
  /** Seconds spent with nothing to go for. */
  bored: number;
}

export interface Band {
  id: number;
  kind: FoeKind;
  members: Foe[];
  started: number;
  /** Where they came from and go back to. */
  edge: number;
  /** Seconds the band stays before giving up and leaving (or, gathering, before attacking). */
  timer: number;
  demand: number;
  answered: boolean;
  kills: number;
  slain: number;
  stolen: number;
  stolenValue: number;
  over: boolean;
}

export interface HostileEvents {
  onNews?: (text: string, bad: boolean, x?: number, y?: number) => void;
  /** Bandits ask for coin: the game shows a card with Pay and Fight. */
  onDemand?: (band: Band) => void;
}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];

/**
 * Everything that comes to hurt the settlement: wolf packs (most often in winter), lone
 * bears, and, if raids are on, bandits who demand coin and come to steal if refused. Beasts
 * go after penned animals and people caught outdoors; people fight back, and while enemies
 * are near, the rest hide at home. Called to arms, every able adult goes out to fight.
 */
export class Hostiles {
  readonly foes: Foe[] = [];
  readonly bands: Band[] = [];
  /** Raids can be switched off at the start. */
  raids = true;
  private nextId = 1;
  private lastDay = -1;
  private nextBeast = 8;
  private nextRaid = 0;
  private readonly rng: Rng;
  private readonly fighters = new Map<number, Mover>();
  private readonly fightCd = new Map<number, number>();
  private alarmTimer = 0;
  private pathBudget = 0;
  /** The settled area, refreshed now and then, to tell when enemies are close. */
  private area = { x0: 0, y0: 0, x1: 0, y1: 0 };

  constructor(
    private readonly map: TileMap,
    private readonly colony: Colony,
    private readonly pop: Population,
    private readonly animals: Animals,
    private readonly finder: PathFinder,
    private readonly events: HostileEvents = {},
  ) {
    this.rng = new Rng(map.seed ^ 0x40571e);
    this.nextRaid = 22 + this.rng.int(0, 8);
    pop.findFoe = (i) => this.nearestFoe(i, pop.drafted ? 90 : 18);
    pop.dangerNear = (i) => this.nearestFoe(i, DANGER_RANGE) >= 0;
  }

  byId(id: number): Foe | undefined {
    for (const f of this.foes) if (f.id === id) return f;
    return undefined;
  }

  /** Bands still about. */
  get active(): boolean {
    return this.bands.length > 0;
  }

  // ---------- arrivals ----------

  /** Daily: maybe a wolf pack, a bear or a bandit raid. */
  newDay(day: number): void {
    if (day === this.lastDay) return;
    const first = this.lastDay < 0;
    this.lastDay = day;
    if (first) return;
    const t = this.colony.threat;
    const season = this.colony.season;
    const beasts = this.bands.some((b) => b.kind !== FoeKind.Bandit);
    if (day >= this.nextBeast && !beasts && this.pop.aliveCount > 0) {
      const wolfChance = (season === Season.Winter ? 0.16 : season === Season.Autumn ? 0.07 : 0.04) * t;
      const bearChance = season === Season.Winter ? 0 : 0.03 * t;
      if (this.rng.chance(wolfChance)) {
        const n = Math.min(9, Math.round((3 + this.rng.int(0, 3) + this.pop.aliveCount / 50) * (0.7 + 0.3 * t)));
        if (this.spawnBand(FoeKind.Wolf, n)) this.nextBeast = day + 4;
      } else if (this.rng.chance(bearChance)) {
        if (this.spawnBand(FoeKind.Bear, 1)) this.nextBeast = day + 4;
      }
    }
    if (this.raids && day >= this.nextRaid && this.pop.aliveCount >= 12 && !this.bands.some((b) => b.kind === FoeKind.Bandit)) {
      const n = Math.max(3, Math.min(24, Math.round((3 + this.pop.aliveCount / 14) * t)));
      if (this.spawnBand(FoeKind.Bandit, n)) this.nextRaid = day + Math.round((14 + this.rng.int(0, 10)) / Math.max(0.6, t));
      else this.nextRaid = day + 2;
    }
  }

  /** Brings a band in at a map edge they can walk from. Returns it, or null if no way in. */
  spawnBand(kind: FoeKind, count: number): Band | null {
    const W = this.map.width;
    const goal = this.landingTile();
    let edge = -1;
    let angle = 0;
    for (let k = 0; k < 10 && edge < 0; k++) {
      angle = this.rng.range(0, Math.PI * 2);
      const e = this.edgeTile(angle);
      if (e < 0) continue;
      const p = this.finder.find(e, goal, 150000);
      if (p) edge = e;
    }
    if (edge < 0) return null;
    const band: Band = {
      id: this.nextId++,
      kind,
      members: [],
      started: count,
      edge,
      timer: kind === FoeKind.Bandit ? 75 : DAY_SECONDS * 1.2,
      demand: 0,
      answered: kind !== FoeKind.Bandit,
      kills: 0,
      slain: 0,
      stolen: 0,
      stolenValue: 0,
      over: false,
    };
    const ex = (edge % W) + 0.5;
    const ey = Math.floor(edge / W) + 0.5;
    const raceChoices = [RACE_IDS.indexOf('human'), RACE_IDS.indexOf('orc'), RACE_IDS.indexOf('goblin'), RACE_IDS.indexOf('human'), RACE_IDS.indexOf('ratkin')];
    for (let k = 0; k < count; k++) {
      const spec = FOES[kind];
      const f: Foe = {
        id: this.nextId++ % 30000,
        kind,
        band,
        x: ex,
        y: ey,
        hp: spec.hp * (kind === FoeKind.Bandit ? this.rng.range(0.9, 1.15) : this.rng.range(0.85, 1.1)),
        maxHp: 0,
        mode: kind === FoeKind.Bandit ? FoeMode.Gather : FoeMode.Hunt,
        tType: 'none',
        target: -1,
        retarget: this.rng.range(0, 1),
        cooldown: 0,
        dir: 0,
        anim: 0,
        moving: false,
        feeding: 0,
        look: this.rng.int(0, 4),
        race: this.rng.pick(raceChoices),
        loot: Item.None,
        lootAmt: 0,
        mover: { path: null, pos: 0, repath: 0, goal: -1 },
        hurt: 0,
        bored: 0,
      };
      f.maxHp = f.hp;
      // Spread out a little around the edge tile, on open ground.
      for (let t = 0; t < 6; t++) {
        const x = ex + this.rng.range(-1.4, 1.4);
        const y = ey + this.rng.range(-1.4, 1.4);
        if (x < 0.5 || y < 0.5 || x > W - 0.5 || y > this.map.height - 0.5) continue;
        if (!this.finder.walkable(Math.floor(y) * W + Math.floor(x))) continue;
        f.x = x;
        f.y = y;
        break;
      }
      band.members.push(f);
      this.foes.push(f);
    }
    this.bands.push(band);
    const where = COMPASS[(((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8)];
    if (kind === FoeKind.Wolf) this.events.onNews?.(`Wolves! A pack of ${count} is coming from the ${where}. They will go for the animals and anyone caught outside.`, true, ex, ey);
    else if (kind === FoeKind.Bear) this.events.onNews?.(`A bear is coming from the ${where}! Keep clear, or call your people to arms.`, true, ex, ey);
    else {
      band.demand = Math.round((30 + this.pop.aliveCount * 2.5 + this.colony.coin * 0.25) / 5) * 5;
      this.events.onNews?.(`Bandits! A band of ${count} has gathered to the ${where}.`, true, ex, ey);
      this.events.onDemand?.(band);
    }
    return band;
  }

  /** Pay the bandits off: they take the coin and go. Returns false if the treasury is short. */
  pay(band: Band): boolean {
    if (band.answered || this.colony.coin < band.demand) return false;
    this.colony.coin -= band.demand;
    band.answered = true;
    for (const f of band.members) this.leave(f);
    this.events.onNews?.(`The bandits took ${band.demand} coin and left.`, false);
    return true;
  }

  /** Refuse: they come at once. */
  refuse(band: Band): void {
    if (band.answered) return;
    band.answered = true;
    band.timer = DAY_SECONDS;
    for (const f of band.members) if (f.mode === FoeMode.Gather) f.mode = FoeMode.Steal;
    this.events.onNews?.('The bandits are coming! Call your people to arms, or they will rob the stores.', true);
  }

  // ---------- each step ----------

  update(dt: number): void {
    this.pathBudget = 6;
    this.alarmTimer -= dt;
    if (this.alarmTimer <= 0) {
      this.alarmTimer = 1;
      this.refreshAlarm();
    }
    for (const b of this.bands) {
      b.timer -= dt;
      if (b.timer > 0) continue;
      if (!b.answered) this.refuse(b);
      else for (const f of b.members) if (f.mode !== FoeMode.Leave) this.leave(f);
    }
    for (const f of this.foes) this.updateFoe(f, dt);
    this.updateFighters(dt);
    // Bands that have left or died out.
    for (let k = this.bands.length - 1; k >= 0; k--) {
      const b = this.bands[k];
      if (b.members.length) continue;
      this.bands.splice(k, 1);
      this.endBand(b);
    }
  }

  private refreshAlarm(): void {
    const c = this.colony;
    const L = this.map.landing;
    let x0 = L.x - 8;
    let y0 = L.y - 8;
    let x1 = L.x + 8;
    let y1 = L.y + 8;
    for (const r of [...c.buildings, ...c.zones, ...c.stockpiles]) {
      x0 = Math.min(x0, r.x);
      y0 = Math.min(y0, r.y);
      x1 = Math.max(x1, r.x + r.w);
      y1 = Math.max(y1, r.y + r.h);
    }
    const m = 10;
    this.area = { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
    let near = false;
    for (const f of this.foes) {
      if (f.mode === FoeMode.Gather || (f.mode === FoeMode.Leave && !f.lootAmt)) continue;
      if (f.x >= this.area.x0 && f.x <= this.area.x1 && f.y >= this.area.y0 && f.y <= this.area.y1) near = true;
    }
    const was = this.pop.alarm;
    this.pop.alarm = near;
    if (near) this.rouse();
    if (was && !near) {
      // All clear: fighters go back to work.
      for (let i = 0; i < this.pop.count; i++) if (this.pop.alive[i] && this.pop.activity[i] === Activity.Fighting && this.nearestFoe(i, 25) < 0) this.pop.stopFight(i);
    }
  }

  /**
   * Once a second while enemies are near: those called to arms go after the nearest; anyone
   * else caught outdoors close to one runs home.
   */
  rouse(): void {
    const p = this.pop;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.activity[i] === Activity.Fighting) continue;
      if (p.isDrafted(i) && p.canFight(i)) {
        if (p.activity[i] === Activity.Eating || (p.activity[i] === Activity.Bathing && p.washSite[i] >= 0)) continue;
        const foe = this.nearestFoe(i, 90);
        if (foe >= 0) p.startFight(i, foe);
        continue;
      }
      if (p.activity[i] === Activity.Sleeping || p.indoors(i)) continue;
      if (this.nearestFoe(i, 12) >= 0) p.flee(i);
    }
  }

  private updateFoe(f: Foe, dt: number): void {
    const spec = FOES[f.kind];
    f.cooldown = Math.max(0, f.cooldown - dt);
    f.hurt = Math.max(0, f.hurt - dt);
    f.moving = false;
    if (f.hp <= 0) return;
    if (f.mode === FoeMode.Gather) {
      f.anim = 0;
      return;
    }
    if (f.mode === FoeMode.Leave) {
      const W = this.map.width;
      const ex = (f.band.edge % W) + 0.5;
      const ey = Math.floor(f.band.edge / W) + 0.5;
      if (Math.hypot(ex - f.x, ey - f.y) < 1.5) {
        this.remove(f);
        return;
      }
      this.move(f, f.mover, f.band.edge, spec.speed * 0.9, dt);
      return;
    }
    // Wounded beasts run; a band that has lost half its number breaks.
    if (f.kind !== FoeKind.Bandit && f.hp < f.maxHp * (f.kind === FoeKind.Bear ? 0.25 : 0.2)) {
      this.leave(f);
      return;
    }
    if (f.feeding > 0) {
      f.feeding -= dt;
      f.anim += dt;
      return;
    }
    f.retarget -= dt;
    if (f.retarget <= 0 || !this.targetValid(f)) {
      f.retarget = 1 + this.rng.range(0, 0.5);
      this.chooseTarget(f);
    }
    if (f.tType === 'none') {
      // Nothing to go for: head into the settlement, and give up once there with nothing to take.
      const home = this.landingTile();
      const W = this.map.width;
      const near = Math.hypot((home % W) + 0.5 - f.x, Math.floor(home / W) + 0.5 - f.y) < 14;
      if (near || f.mode === FoeMode.Steal) f.bored += dt;
      if (f.bored > 50) {
        this.leave(f);
        return;
      }
      this.move(f, f.mover, home, spec.speed * 0.7, dt);
      return;
    }
    f.bored = 0;
    const W = this.map.width;
    let tx: number;
    let ty: number;
    if (f.tType === 'person') {
      tx = this.pop.x[f.target];
      ty = this.pop.y[f.target];
    } else if (f.tType === 'animal') {
      tx = this.animals.x[f.target];
      ty = this.animals.y[f.target];
    } else {
      tx = (f.target % W) + 0.5;
      ty = Math.floor(f.target / W) + 0.5;
    }
    const d = Math.hypot(tx - f.x, ty - f.y);
    const reach = f.tType === 'tile' ? 1.3 : spec.reach;
    if (d > reach) {
      this.move(f, f.mover, Math.floor(ty) * W + Math.floor(tx), spec.speed, dt, tx, ty);
      return;
    }
    f.dir = dirOf(tx - f.x, ty - f.y);
    if (f.cooldown > 0) return;
    f.cooldown = spec.cooldown * this.rng.range(0.85, 1.15);
    f.anim += 1;
    if (f.tType === 'tile') this.steal(f);
    else if (f.tType === 'animal') this.biteAnimal(f);
    else this.hitPerson(f, f.target, spec.damage * this.rng.range(0.8, 1.2));
  }

  private targetValid(f: Foe): boolean {
    const p = this.pop;
    if (f.tType === 'person') return p.alive[f.target] === 1 && !p.indoors(f.target);
    if (f.tType === 'animal') return this.animals.alive[f.target] === 1;
    if (f.tType === 'tile') return this.colony.itemAmt[f.target] > this.colony.outgoing[f.target] && this.colony.stockpileAt[f.target] >= 0;
    return false;
  }

  /** Beasts go for animals and people outdoors; bandits go for stores, and for anyone who fights them. */
  private chooseTarget(f: Foe): void {
    const p = this.pop;
    const a = this.animals;
    let best = -1;
    let bestType: Foe['tType'] = 'none';
    let bestScore = Infinity;
    const range = f.kind === FoeKind.Bandit ? 6 : 38;
    const r2 = range * range;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      const d2 = (p.x[i] - f.x) ** 2 + (p.y[i] - f.y) ** 2;
      if (d2 > r2) continue;
      if (p.indoors(i)) continue;
      // Bandits only fight those who fight them or get in their way.
      if (f.kind === FoeKind.Bandit && p.activity[i] !== Activity.Fighting && d2 > 4) continue;
      // Those already fighting this foe come first.
      let score = d2 * (p.isChild(i) ? 0.6 : 1);
      if (p.fightTarget[i] === f.id) score *= 0.3;
      if (p.activity[i] === Activity.Sleeping) score *= 0.8;
      if (score < bestScore) {
        bestScore = score;
        best = i;
        bestType = 'person';
      }
    }
    if (f.kind !== FoeKind.Bandit) {
      for (let i = 0; i < a.count; i++) {
        if (!a.alive[i]) continue;
        const d2 = (a.x[i] - f.x) ** 2 + (a.y[i] - f.y) ** 2;
        const wild = a.state[i] === AnimalState.Wild;
        // They come for the settlement's herds; wild game only if it crosses their path.
        if (d2 > (wild ? 9 : r2)) continue;
        // Easy meat in a pen draws them more than a person does.
        const score = d2 * (wild ? 1 : 0.45);
        if (score < bestScore) {
          bestScore = score;
          best = i;
          bestType = 'animal';
        }
      }
    }
    if (f.kind === FoeKind.Bandit && best < 0 && f.mode === FoeMode.Steal) {
      const t = this.richestTile(f);
      if (t >= 0) {
        best = t;
        bestType = 'tile';
      }
    }
    if (best !== f.target || bestType !== f.tType) f.mover.repath = 0;
    f.target = best;
    f.tType = bestType;
  }

  /** The stockpile tile with the most valuable goods, nearer ones first. */
  private richestTile(f: Foe): number {
    const c = this.colony;
    const W = this.map.width;
    let best = -1;
    let bestScore = -Infinity;
    for (const s of c.stockpiles) {
      for (let y = s.y; y < s.y + s.h; y++) {
        for (let x = s.x; x < s.x + s.w; x++) {
          const i = y * W + x;
          const n = c.itemAmt[i] - c.outgoing[i];
          if (n <= 0) continue;
          const score = Math.min(15, n) * ITEM_VALUE[c.itemType[i]] - Math.hypot(x - f.x, y - f.y) * 0.4;
          if (score > bestScore) {
            bestScore = score;
            best = i;
          }
        }
      }
    }
    return best;
  }

  private steal(f: Foe): void {
    const c = this.colony;
    const t = f.target;
    const it = c.itemType[t] as Item;
    const n = c.take(t, Math.min(15, c.itemAmt[t] - c.outgoing[t]));
    if (n <= 0) return;
    f.loot = it;
    f.lootAmt = n;
    f.band.stolen += n;
    f.band.stolenValue += n * ITEM_VALUE[it];
    this.leave(f);
  }

  private biteAnimal(f: Foe): void {
    const a = this.animals;
    const id = f.target;
    if (!this.rng.chance(f.kind === FoeKind.Bear ? 0.9 : 0.5)) return;
    const penned = a.state[id] === AnimalState.Penned;
    const name = SPECIES[a.species[id]].name.toLowerCase();
    a.kill(id);
    f.tType = 'none';
    // A wild kill is a snack on the way; the settlement's herds are what they came for.
    if (!penned) {
      f.feeding = this.rng.range(6, 12);
      return;
    }
    f.band.kills++;
    f.feeding = this.rng.range(18, 35);
    if (penned) this.events.onNews?.(`${f.kind === FoeKind.Bear ? 'The bear' : 'Wolves'} killed a ${name} in the pen!`, true, f.x, f.y);
    // Fed beasts go home.
    if (f.band.kills >= Math.max(2, Math.ceil(f.band.started * 0.75))) for (const m of f.band.members) if (m.mode !== FoeMode.Leave) m.feeding = Math.max(m.feeding, 6);
    if (f.band.kills >= Math.max(2, Math.ceil(f.band.started * 0.75))) f.band.timer = Math.min(f.band.timer, 40);
  }

  /** A foe strikes a person. They fight back if they can (and grown folk nearby come to help); if not, they run. */
  private hitPerson(f: Foe, i: number, damage: number): void {
    const p = this.pop;
    p.health[i] -= damage * (p.military?.defence(i) ?? 1);
    if (p.activity[i] === Activity.Sleeping) p.activity[i] = Activity.Resting;
    if (p.health[i] <= 0) {
      f.band.kills++;
      p.kill(i, f.kind === FoeKind.Bandit ? 'been killed by bandits' : `been killed by ${f.kind === FoeKind.Bear ? 'a bear' : 'wolves'}`);
      f.tType = 'none';
      if (f.kind !== FoeKind.Bandit) f.feeding = this.rng.range(20, 40);
      return;
    }
    if (p.canFight(i)) {
      if (p.activity[i] !== Activity.Fighting) p.startFight(i, f.id);
      this.callHelp(f, 9, 4);
    } else p.flee(i);
  }

  /** Grown people near a fight join in. */
  private callHelp(f: Foe, radius: number, max: number): void {
    const p = this.pop;
    let n = 0;
    for (let j = 0; j < p.count && n < max; j++) {
      if (!p.canFight(j) || p.activity[j] === Activity.Fighting || p.activity[j] === Activity.Sleeping) continue;
      if ((p.x[j] - f.x) ** 2 + (p.y[j] - f.y) ** 2 > radius * radius) continue;
      p.startFight(j, f.id);
      n++;
    }
  }

  private leave(f: Foe): void {
    f.mode = FoeMode.Leave;
    f.tType = 'none';
    f.feeding = 0;
    f.mover.repath = 0;
    f.mover.goal = -1;
  }

  private remove(f: Foe): void {
    const k = this.foes.indexOf(f);
    if (k >= 0) this.foes.splice(k, 1);
    const m = f.band.members.indexOf(f);
    if (m >= 0) f.band.members.splice(m, 1);
  }

  /** A foe falls: beasts leave meat, bandits drop what they stole and a few coins. */
  private slay(f: Foe): void {
    const W = this.map.width;
    const t = Math.floor(f.y) * W + Math.floor(f.x);
    if (f.lootAmt) this.colony.drop(t, f.loot, f.lootAmt);
    const meat = FOES[f.kind].meat;
    if (meat) {
      this.colony.drop(t, Item.Meat, meat);
      this.colony.drop(t, Item.Hide, Math.max(1, Math.round(meat / 5)));
    }
    if (f.kind === FoeKind.Bandit) this.colony.coin += 4 + this.rng.int(0, 8);
    f.hp = 0;
    f.band.slain++;
    this.remove(f);
    const b = f.band;
    // Half the band down: the rest break and run.
    if (b.kind !== FoeKind.Bear && b.slain * 2 >= b.started) for (const m of b.members) if (m.mode !== FoeMode.Leave) this.leave(m);
  }

  private endBand(b: Band): void {
    if (b.over) return;
    b.over = true;
    const spec = FOES[b.kind];
    if (b.kind === FoeKind.Bandit) {
      if (!b.slain && !b.stolen) return; // paid off: already announced
      const lost = b.stolen ? ` They got away with ${b.stolen} goods.` : ' They got away with nothing.';
      this.events.onNews?.(b.slain ? `The raid is over: ${b.slain} bandit${b.slain > 1 ? 's' : ''} slain.${lost}` : `The bandits are gone.${lost}`, b.stolen > 0);
    } else if (b.slain) this.events.onNews?.(b.kind === FoeKind.Bear ? 'The bear is dead! There is meat for the taking.' : `The wolves are driven off: ${b.slain} slain, their meat left for the taking.`, false);
    else this.events.onNews?.(`The ${b.kind === FoeKind.Bear ? 'bear has' : `${spec.plural} have`} gone back to the wilds.`, false);
  }

  // ---------- people fighting ----------

  /** The nearest foe worth fighting within a range, or -1. */
  nearestFoe(i: number, range: number): number {
    const p = this.pop;
    let best = -1;
    let bestD = range * range;
    for (const f of this.foes) {
      if (f.hp <= 0 || f.mode === FoeMode.Gather) continue;
      if (f.mode === FoeMode.Leave && !f.lootAmt) continue;
      const d = (f.x - p.x[i]) ** 2 + (f.y - p.y[i]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = f.id;
      }
    }
    return best;
  }

  private updateFighters(dt: number): void {
    const p = this.pop;
    const W = this.map.width;
    for (const [i] of this.fighters) if (!p.alive[i] || p.activity[i] !== Activity.Fighting) this.fighters.delete(i);
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i] || p.activity[i] !== Activity.Fighting) continue;
      let f = this.byId(p.fightTarget[i]);
      if (!f || f.hp <= 0 || (f.mode === FoeMode.Leave && !f.lootAmt) || !p.canFight(i)) {
        const next = p.canFight(i) ? this.nearestFoe(i, p.isDrafted(i) ? 90 : 14) : -1;
        if (next < 0) {
          p.stopFight(i);
          continue;
        }
        p.fightTarget[i] = next;
        f = this.byId(next)!;
      }
      let m = this.fighters.get(i);
      if (!m) {
        m = { path: null, pos: 0, repath: 0, goal: -1 };
        this.fighters.set(i, m);
      }
      const d = Math.hypot(f.x - p.x[i], f.y - p.y[i]);
      // Not called to arms: don't chase far from home.
      if (!p.isDrafted(i) && d > 22) {
        p.stopFight(i);
        continue;
      }
      const cd = Math.max(0, (this.fightCd.get(i) ?? 0) - dt);
      this.fightCd.set(i, cd);
      if (d > Math.max(FIGHTER_REACH, p.military?.reach(i) ?? 0)) {
        const body = { x: p.x[i], y: p.y[i], dir: p.dir[i], anim: p.anim[i], moving: false };
        this.move(body, m, Math.floor(f.y) * W + Math.floor(f.x), FIGHTER_SPEED, dt, f.x, f.y);
        p.x[i] = body.x;
        p.y[i] = body.y;
        p.dir[i] = body.dir;
        p.anim[i] = body.anim;
        continue;
      }
      p.dir[i] = dirOf(f.x - p.x[i], f.y - p.y[i]);
      p.anim[i] += dt * 2;
      if (cd > 0) continue;
      this.fightCd.set(i, FIGHTER_COOLDOWN * this.rng.range(0.85, 1.15));
      const dmg = FIGHTER_DAMAGE * STRENGTH[RACE_IDS[p.race[i]]] * (p.military?.attack(i) ?? 1) * this.rng.range(0.75, 1.25) * (p.sick[i] > 0 ? 0.6 : 1);
      f.hp -= dmg;
      f.hurt = 0.25;
      // The foe turns on whoever hits it.
      if (f.tType !== 'person' || !p.alive[f.target]) {
        f.tType = 'person';
        f.target = i;
        f.retarget = 2;
      }
      if (f.hp <= 0) this.slay(f);
    }
  }

  // ---------- moving ----------

  /**
   * Walks toward a goal tile: straight at it when close with nothing in the way, else
   * along a path asked for now and then (a few paths per step at most).
   */
  private move(o: { x: number; y: number; dir: number; anim: number; moving: boolean }, m: Mover, goal: number, speed: number, dt: number, gx?: number, gy?: number): void {
    const W = this.map.width;
    const tx = gx ?? (goal % W) + 0.5;
    const ty = gy ?? Math.floor(goal / W) + 0.5;
    const here = Math.floor(o.y) * W + Math.floor(o.x);
    const slow = speed / Math.max(1, this.finder.cost[here] || 1);
    m.repath -= dt;
    const dist = Math.hypot(tx - o.x, ty - o.y);
    if (dist < 3 && this.clearLine(o.x, o.y, tx, ty)) {
      this.stepToward(o, tx, ty, slow * dt);
      return;
    }
    if ((!m.path || m.pos >= m.path.length || (m.goal !== goal && m.repath <= 0)) && m.repath <= 0 && this.pathBudget > 0) {
      this.pathBudget--;
      m.repath = 2 + this.rng.range(0, 1);
      m.goal = goal;
      const target = this.finder.walkable(goal) ? goal : this.openNear(goal);
      m.path = target >= 0 ? this.finder.find(here, target, 40000) : null;
      m.pos = 0;
    }
    if (!m.path || m.pos >= m.path.length) {
      // No path (yet): edge straight at it if the way is open.
      const nx = o.x + ((tx - o.x) / Math.max(0.001, dist)) * 0.6;
      const ny = o.y + ((ty - o.y) / Math.max(0.001, dist)) * 0.6;
      if (this.finder.walkable(Math.floor(ny) * W + Math.floor(nx))) this.stepToward(o, tx, ty, slow * dt);
      return;
    }
    let left = slow * dt;
    while (left > 0 && m.pos < m.path.length) {
      const n = m.path[m.pos];
      const nx = (n % W) + 0.5;
      const ny = Math.floor(n / W) + 0.5;
      const d = Math.hypot(nx - o.x, ny - o.y);
      if (d <= left) {
        o.x = nx;
        o.y = ny;
        left -= d;
        o.anim += d;
        m.pos++;
      } else {
        this.stepToward(o, nx, ny, left);
        left = 0;
      }
    }
  }

  private stepToward(o: { x: number; y: number; dir: number; anim: number; moving: boolean }, tx: number, ty: number, step: number): void {
    const dx = tx - o.x;
    const dy = ty - o.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.001) return;
    const k = Math.min(1, step / d);
    o.x += dx * k;
    o.y += dy * k;
    o.dir = dirOf(dx, dy);
    o.anim += d * k;
    o.moving = true;
  }

  private clearLine(x0: number, y0: number, x1: number, y1: number): boolean {
    const W = this.map.width;
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.ceil(d / 0.4);
    for (let k = 1; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n;
      const y = y0 + ((y1 - y0) * k) / n;
      if (!this.finder.walkable(Math.floor(y) * W + Math.floor(x))) return false;
    }
    return true;
  }

  private openNear(t: number): number {
    const W = this.map.width;
    const x = t % W;
    const y = Math.floor(t / W);
    for (let r = 1; r <= 2; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= this.map.height) continue;
          if (this.finder.walkable(ny * W + nx)) return ny * W + nx;
        }
      }
    }
    return -1;
  }

  private landingTile(): number {
    const L = this.map.landing;
    const t = L.y * this.map.width + L.x;
    return this.finder.walkable(t) ? t : this.openNear(t);
  }

  private edgeTile(angle: number): number {
    const { width: W, height: H, landing } = this.map;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let t = 0;
    while (true) {
      const x = landing.x + dx * t;
      const y = landing.y + dy * t;
      if (x < 1 || y < 1 || x > W - 2 || y > H - 2) break;
      t += 1;
    }
    for (; t > 30; t -= 1) {
      const x = Math.floor(landing.x + dx * t);
      const y = Math.floor(landing.y + dy * t);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (this.finder.walkable(i)) return i;
    }
    return -1;
  }

  /** For cards: what a foe is doing. */
  describe(f: Foe): string {
    if (f.mode === FoeMode.Gather) return 'Waiting for an answer';
    if (f.mode === FoeMode.Leave) return f.lootAmt ? `Running off with ${f.lootAmt} ${ITEM_NAMES[f.loot].toLowerCase()}` : 'Leaving';
    if (f.feeding > 0) return 'Feeding';
    if (f.tType === 'tile') return 'Going for the stores';
    if (f.tType === 'animal') return 'Hunting animals';
    if (f.tType === 'person') return 'Attacking';
    return 'Prowling';
  }
}
