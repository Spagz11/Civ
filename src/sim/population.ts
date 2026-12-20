import { STUDY_POINTS, STUDY_SECONDS } from './research';
import { Rng, hash2 } from '../core/rng';
import { RACE_IDS } from '../render/peopleArt';
import type { TileMap } from '../world/mapgen';
import { type Skill, TRAITS, skillOf } from '../world/races';
import { AnimalState, type Animals, SPECIES } from './animals';
import { BATH_FUEL, BATH_FUEL_CAP, BATH_RECIPE, CELLAR_CAP, COOK_IN, HOSPITAL_RECIPE, COOK_OUT, EATERY_RECIPE, KITCHEN_CAP, MEALS_PER_TABLE, TAVERN_RECIPE, isHallKind, type Building, type Colony, CRAFTS, MARKET_RECIPE, roomQuality, CRAFT_JOBS, CROPS, RECIPES, SHOP_INPUT_CAP, type Site, TROUGH_CAP, type Zone, ZONE_INFO, isStudyKind, isWaterKind, isDecorKind, DECOR } from './colony';
import { CARRY, CART, DECAY, FEEDS, FOODS, ITEM_NAMES, Item, isFood } from './items';
import { DRILL_GAIN, DRILL_SECONDS, type Military, STRENGTH } from './military';
import { PathFinder, buildCostGrid, tileCost } from './pathfinding';
import { DAY_SECONDS, SUNRISE, SUNSET, Season } from './time';
import { Ground } from '../world/terrain';
import { personName } from './names';

/** What a person is doing right now. */
export enum Activity {
  Idle = 0,
  WaitingForPath = 1,
  Walking = 2,
  Eating = 3,
  Sleeping = 4,
  Resting = 5,
  Working = 6,
  /** Fighting off wolves, bears or bandits; the hostiles system moves them. */
  Fighting = 7,
  /** Held by the law and order system: in a jail cell, in the stocks, being arrested, smashing goods. */
  Held = 8,
  /** Drinking at a well or the water's edge. */
  Drinking = 9,
  /** In a tub at the bathhouse, or washing at a well or the water's edge. */
  Bathing = 10,
  /** Buying something at a market stall. */
  Shopping = 11,
  /** Over a mug of ale at the tavern. */
  Socializing = 12,
}

/** Why a person is walking somewhere. */
export enum Goal {
  None = 0,
  Wander = 1,
  Food = 2,
  Bed = 3,
  Work = 4,
  /** Walking for law and order: a guard on patrol or a chase, a prisoner to a cell, a rioter, someone leaving. */
  Order = 5,
  /** Going to a well or the water's edge for a drink. */
  Drink = 6,
  /** Going to the bathhouse, a well or the water to wash. */
  Wash = 7,
  /** Going to a market stall to eat or buy something. */
  Shop = 8,
  /** Going to a seat at an eatery or a tavern. */
  Dine = 9,
  /** Going to a sickbed in the hospital. */
  Ward = 10,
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
  Farm = 8, // till, sow, weed, harvest or clear a farm tile
  HerdCollect = 9, // collect milk, eggs or wool at a pen's trough
  HerdFetch = 10, // pick up feed from storage
  HerdFeed = 11, // fill the trough
  HerdCatch = 12, // walk up to a wild animal and rope it
  HerdLead = 13, // lead it home to the pen
  HerdSlaughter = 14, // slaughter a surplus animal for meat
  CraftFetch = 15, // pick up raw materials for a workshop
  CraftStock = 16, // put them by the benches
  CraftWork = 17, // brew, weave: turn materials into goods
  CraftCollect = 18, // carry finished goods to storage
  Trade = 19, // mind the trading post's counter
  Pave = 20, // lay a road tile
  HerdCut = 21, // scythe wild grass near the pen for the trough
  Restock = 22, // a hauler moves perishables from an open yard onto a warehouse's shelves
  FetchBody = 23, // walk to one of the unburied dead
  Bury = 24, // carry them to a graveyard plot and bury them
}

/** People grow up at this age (years). */
export const ADULT_AGE = 16;
/** Years of age gained per game day, so a childhood lasts 40 days. */
export const AGE_PER_DAY = 0.4;
const APPETITE = RACE_IDS.map((r) => TRAITS[r].appetite);
const ZONE_SKILL: Record<string, Skill> = { farm: 'farming', logging: 'logging', gathering: 'gathering', quarry: 'mining', fishing: 'fishing', clear: 'building' };

const TASK_TEXT: Record<number, string> = {
  [Task.Harvest]: 'Harvesting',
  [Task.Store]: 'Hauling to storage',
  [Task.Clear]: 'Clearing a building site',
  [Task.Fetch]: 'Fetching materials',
  [Task.Deliver]: 'Delivering materials',
  [Task.Build]: 'Building',
  [Task.Pave]: 'Laying a road',
  [Task.HerdCut]: 'Cutting grass for the trough',
  [Task.Restock]: 'Moving goods into the warehouse',
  [Task.FetchBody]: 'Going to fetch the dead',
  [Task.Bury]: 'Burying the dead',
  [Task.Pickup]: 'Picking up goods',
  [Task.Farm]: 'Farming',
  [Task.HerdCollect]: 'Collecting',
  [Task.HerdFetch]: 'Fetching feed',
  [Task.HerdFeed]: 'Filling the trough',
  [Task.HerdCatch]: 'Catching',
  [Task.HerdLead]: 'Leading home',
  [Task.HerdSlaughter]: 'Slaughtering',
  [Task.CraftFetch]: 'Fetching materials',
  [Task.CraftStock]: 'Stocking the benches',
  [Task.CraftWork]: 'Working',
  [Task.CraftCollect]: 'Carrying goods to storage',
  [Task.Trade]: 'Minding the trading post',
};
const FARM_TEXT: Record<string, string> = { clear: 'Clearing a field', till: 'Tilling the soil', plant: 'Sowing', tend: 'Weeding', harvest: 'Harvesting', cull: 'Pulling blighted' };

// Needs, per game second. One meal a day; about 9 hours of sleep restores a day's energy.
const HUNGER_RATE = 0.62 / DAY_SECONDS;
const EAT_AT = 0.55;
const MEAL = 0.62;
const EAT_TIME = 25;
const STARVE_RATE = 1 / (3 * DAY_SECONDS);
/** Thirst: two drinks a day, more in summer heat. */
const THIRST_RATE = 1.1 / DAY_SECONDS;
const DRINK_AT = 0.5;
const DRINK_TIME = 8;
const PARCH_RATE = 1 / (2 * DAY_SECONDS);
/** Getting dirty: a wash every day or two, sooner for those in the fields, the forges and the quarries. */
const GRIME_RATE = 0.4 / DAY_SECONDS;
const WASH_AT = 0.45;
const BATH_TIME = 30;
const WASH_TIME = 12;
/** How clean each way of washing leaves you: the river, the well, a bath. */
const WASHED = [0, 0.85, 0.75, 1, 1];
/** Seconds spent haggling at a stall. */
const SHOP_TIME = 9;
/** Market stalls a hungry person will walk to rather than eat from the stores. */
const MARKET_MEAL_RANGE = 45;
const ENERGY_DRAIN = 1 / (0.62 * DAY_SECONDS);
const ENERGY_GAIN = 1 / (0.34 * DAY_SECONDS);
/** How fast sleep restores, by bed: the floor, straw, wool. */
const BED_REST = [0.85, 1, 1.15];
const WALK_SPEED = 1.5; // tiles per game second on open ground
const BUILD_STINT = 10; // seconds of construction per visit
const CARRY_SLOWDOWN = 0.85;
const WARM_GAIN = 1 / (0.3 * DAY_SECONDS);
const COLD_LOSS = 1 / (0.9 * DAY_SECONDS);
const FREEZE_RATE = 1 / (3 * DAY_SECONDS);

/** What the law and order system needs from people: it steers guards, criminals, rioters and leavers. */
export interface OrderHook {
  /** Called first when someone decides what to do; true if it took charge of them. */
  decide(i: number): boolean;
  /** Someone walking with Goal.Order arrived. */
  arrive(i: number): void;
  /** A guard at the watch house is free to work; true if it gave them something to do. */
  work(i: number, b: Building): boolean;
}

export interface PopulationEvents {
  /** Someone died, or (left) left the settlement for good. */
  onDeath?: (id: number, cause: string, left: boolean) => void;
  /** A tile's feature was removed (tree felled): the map must be redrawn there. */
  onLandChanged?: (tile: number) => void;
  onBuilt?: (site: Site) => void;
  onUpgraded?: (site: Site) => void;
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
  /** 0 slaked to 1 parched. */
  readonly thirst: Float32Array;
  /** 1 if their last drink was clean well water. */
  readonly wellWater: Uint8Array;
  /** 1 clean to 0 filthy. */
  readonly hygiene: Float32Array;
  /** How they last washed: 0 not yet, 1 the river or lake, 2 a well, 3 a hot bath, 4 a cold bath. */
  readonly washKind: Uint8Array;
  /** The bathhouse they are going to or bathing in, or -1 for a well or the water's edge. */
  readonly washSite: Int32Array;
  /** The day they last bought something at the market (not food), what it was, and whether their last meal was from a stall. */
  readonly shopDay: Float32Array;
  readonly shopItem: Uint8Array;
  readonly marketMeal: Uint8Array;
  /** The market and stall they are walking to. */
  readonly shopAt: Int32Array;
  /** The hospital they are going to or lying in, or -1. */
  readonly wardAt: Int32Array;
  /** The body (Body id) they are carrying to the graveyard, or 0. */
  readonly bodyHeld: Int32Array;
  /** The eatery or tavern they are going to or sitting in, or -1. */
  readonly hallAt: Int32Array;
  /** The day they last had a hot meal at an eatery, and an evening at the tavern. */
  readonly hotMealDay: Float32Array;
  readonly tavernDay: Float32Array;
  /** Their last four meals, by item (0 for none yet), and where the next one goes. */
  readonly diet: Uint8Array;
  readonly dietPos: Uint8Array;
  readonly shopStall: Int16Array;
  /** Queue workshops: the craft (index into CRAFTS) a worker is making, or -1. */
  readonly craftJob: Int16Array;
  /** What each person sleeps on: 0 a bedroll or the floor, 1 straw, 2 wool. Refreshed every few seconds. */
  readonly bedTier: Uint8Array;
  /** 0 civilian, 1 full-time soldier, 2 reservist. */
  readonly mil: Uint8Array;
  /** Military training, 0 to 1. */
  readonly drill: Float32Array;
  /** The weapon and armour they carry (items), or 0. */
  readonly weapon: Uint8Array;
  readonly armour: Uint8Array;
  /** Reservists: the day their training stint ends. */
  readonly trainUntil: Float32Array;
  /** At a training dummy right now (for drawing their weapon). */
  readonly drilling: Uint8Array;
  /** The army, set by the game. */
  military: Military | null = null;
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
  readonly taskAnimal: Int32Array; // the animal a herder is after
  readonly tries: Uint8Array;
  /** Illness: 0 well, else how far along it is (0 to 1, then they recover). */
  readonly sick: Float32Array;
  /** Days left of immunity after getting over an illness. */
  readonly immune: Float32Array;
  /** Happiness, 0 miserable to 1 delighted. */
  readonly mood: Float32Array;
  /** Law: 0 law-abiding, else a CrimeState from the order system. */
  readonly crime: Uint8Array;
  /** Order system timer: seconds left in a cell, in the stocks, smashing. */
  readonly crimeTimer: Float32Array;
  /** Days in a row this person has been miserable. */
  readonly lowDays: Uint8Array;
  /** A guard's quarry, or the jail cell (building id * 16 + cell) a prisoner is bound for. */
  readonly orderTarget: Int32Array;
  /** Set by the order system. */
  orderHook: OrderHook | null = null;
  /** The hostile a fighter is after, or -1. */
  readonly fightTarget: Int16Array;
  /** Call to arms: every able adult fights while enemies are near. */
  drafted = false;
  /** Enemies are about: children, the sick and (unless drafted) everyone else shelter at home. */
  alarm = false;
  /** Set by the hostiles system: the nearest enemy for a fighter to go after, or -1. */
  findFoe: ((i: number) => number) | null = null;
  /** Set by the hostiles system: is an enemy close enough to this person to hide from? */
  dangerNear: ((i: number) => boolean) | null = null;
  private readonly paths: (Int32Array | null)[];
  private readonly pathPos: Int32Array;
  private readonly pathTarget: Int32Array;
  private readonly pathQueue: number[] = [];
  readonly finder: PathFinder;
  private readonly rng: Rng;
  aliveCount = 0;
  /** When true (stress test), people eat without needing stored food. */
  freeFood = false;
  /** The settlement's animals, for herders. */
  animals: Animals | null = null;
  private readonly free: number[] = [];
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
    this.thirst = f32();
    this.wellWater = new Uint8Array(capacity);
    this.hygiene = f32();
    this.washKind = new Uint8Array(capacity);
    this.washSite = new Int32Array(capacity).fill(-1);
    this.shopDay = new Float32Array(capacity).fill(-9);
    this.shopItem = new Uint8Array(capacity);
    this.marketMeal = new Uint8Array(capacity);
    this.shopAt = new Int32Array(capacity).fill(-1);
    this.hallAt = new Int32Array(capacity).fill(-1);
    this.wardAt = new Int32Array(capacity).fill(-1);
    this.bodyHeld = new Int32Array(capacity);
    this.hotMealDay = new Float32Array(capacity).fill(-9);
    this.tavernDay = new Float32Array(capacity).fill(-9);
    this.diet = new Uint8Array(capacity * 4);
    this.dietPos = new Uint8Array(capacity);
    this.shopStall = new Int16Array(capacity).fill(-1);
    this.craftJob = new Int16Array(capacity).fill(-1);
    this.bedTier = new Uint8Array(capacity);
    this.mil = new Uint8Array(capacity);
    this.drill = new Float32Array(capacity);
    this.weapon = new Uint8Array(capacity);
    this.armour = new Uint8Array(capacity);
    this.trainUntil = new Float32Array(capacity);
    this.drilling = new Uint8Array(capacity);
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
    this.taskAnimal = new Int32Array(capacity).fill(-1);
    this.tries = new Uint8Array(capacity);
    this.sick = new Float32Array(capacity);
    this.immune = new Float32Array(capacity);
    this.fightTarget = new Int16Array(capacity).fill(-1);
    this.mood = new Float32Array(capacity);
    this.crime = new Uint8Array(capacity);
    this.crimeTimer = new Float32Array(capacity);
    this.lowDays = new Uint8Array(capacity);
    this.orderTarget = new Int32Array(capacity).fill(-1);
    this.paths = new Array(capacity).fill(null);
    this.pathPos = new Int32Array(capacity);
    this.pathTarget = new Int32Array(capacity);
    this.finder = new PathFinder(map.width, map.height, buildCostGrid(map));
    this.rng = new Rng(map.seed ^ 0x5eed);
  }

  spawn(race: number, x: number, y: number, opts: { bedX?: number; bedY?: number; roam?: number; age?: number } = {}): number {
    const id = this.count < this.capacity ? this.count++ : (this.free.pop() ?? -1);
    if (id < 0) return -1;
    this.house[id] = -1;
    this.bedFacing[id] = 255;
    this.job[id] = -1;
    this.task[id] = Task.None;
    this.taskTile[id] = -1;
    this.taskSite[id] = -1;
    this.taskAnimal[id] = -1;
    this.carryAmt[id] = 0;
    this.carryItem[id] = Item.None;
    this.reserved[id] = 0;
    this.goal[id] = Goal.None;
    this.sick[id] = 0;
    this.immune[id] = 0;
    this.fightTarget[id] = -1;
    this.mood[id] = 0.55;
    this.crime[id] = 0;
    this.crimeTimer[id] = 0;
    this.lowDays[id] = 0;
    this.orderTarget[id] = -1;
    const r = this.rng;
    this.x[id] = x;
    this.y[id] = y;
    this.race[id] = race;
    this.seed[id] = r.int(1, 2 ** 31);
    this.look[id] = Math.floor(hash2(this.seed[id], 1, 99) * 4);
    this.dir[id] = r.int(0, 8);
    this.activity[id] = Activity.Idle;
    this.hunger[id] = r.range(0.1, 0.45);
    this.thirst[id] = r.range(0.05, 0.4);
    this.wellWater[id] = 0;
    this.hygiene[id] = r.range(0.6, 1);
    this.washKind[id] = 0;
    this.washSite[id] = -1;
    this.shopDay[id] = -9;
    this.shopItem[id] = 0;
    this.marketMeal[id] = 0;
    this.shopAt[id] = -1;
    this.shopStall[id] = -1;
    this.hallAt[id] = -1;
    this.wardAt[id] = -1;
    this.bodyHeld[id] = 0;
    this.hotMealDay[id] = -9;
    this.tavernDay[id] = -9;
    this.diet.fill(0, id * 4, id * 4 + 4);
    this.dietPos[id] = 0;
    this.craftJob[id] = -1;
    this.mil[id] = 0;
    this.drill[id] = 0;
    this.weapon[id] = 0;
    this.armour[id] = 0;
    this.trainUntil[id] = 0;
    this.energy[id] = r.range(0.7, 1);
    this.health[id] = 1;
    this.warmth[id] = 1;
    this.age[id] = opts.age ?? r.range(18, Math.min(42, TRAITS[RACE_IDS[race]].lifespan * 0.6));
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
    if (a === Activity.Fighting) return 'Fighting';
    const law = this.describeOrder?.(id);
    if (law) return law;
    if (this.bedridden(id)) return a === Activity.Sleeping ? 'Sick in bed' : 'Sick, going to bed';
    if (a === Activity.Sleeping) return 'Sleeping';
    if (this.alarm && this.goal[id] === Goal.Bed && this.mustShelter(id)) return 'Running for shelter';
    if (a === Activity.Eating) return this.taskTile[id] === -3 ? 'Eating a hot meal' : 'Eating';
    if (a === Activity.Socializing) return 'Drinking at the tavern';
    if (a === Activity.Sleeping && this.wardAt[id] >= 0) return this.sick[id] > 0 ? 'Sick in the hospital' : 'Healing in the hospital';
    if (this.goal[id] === Goal.Ward) return 'Going to the hospital';
    if (this.task[id] === Task.FetchBody || this.task[id] === Task.Bury) {
      const body = this.colony.bodies.find((q) => q.carrier === id);
      if (body) return this.task[id] === Task.Bury ? `Burying ${body.name}` : `Fetching the body of ${body.name}`;
    }
    const g = this.goal[id];
    if (g === Goal.Dine) return this.colony.buildingById(this.hallAt[id])?.kind === 'tavern' ? 'Going to the tavern' : 'Going to the eatery';
    if (g === Goal.Food) return 'Going to eat';
    if (g === Goal.Drink) return this.wellWater[id] ? 'Going to the well' : 'Going for a drink';
    if (a === Activity.Drinking) return 'Drinking';
    if (g === Goal.Shop) return 'Going to the market';
    if (a === Activity.Shopping) {
      const b = this.colony.buildingById(this.shopAt[id]);
      const st = b?.stalls[this.shopStall[id]];
      return st?.item ? `Buying ${ITEM_NAMES[st.item].toLowerCase()}` : 'At the market';
    }
    if (g === Goal.Wash) return this.washSite[id] >= 0 ? 'Going to the bathhouse' : this.wellWater[id] ? 'Going to wash at the well' : 'Going to wash in the river';
    if (a === Activity.Bathing) return this.washSite[id] >= 0 ? 'Bathing' : this.wellWater[id] ? 'Washing at the well' : 'Washing in the cold water';
    if (g === Goal.Bed) return 'Going to bed';
    if (this.task[id] !== Task.None) {
      const z = this.job[id] >= 0 ? this.colony.zoneById(this.job[id]) : undefined;
      if (this.task[id] === Task.Harvest && z) return ZONE_INFO[z.kind].verb;
      if (this.task[id] === Task.Farm) {
        const t = this.taskTile[id] >= 0 ? this.colony.farmTask(this.taskTile[id]) : null;
        if (!t) return 'Farming';
        const crop = t.kind === 'harvest' ? CROPS[this.colony.cropType[this.taskTile[id]]] : t.kind === 'plant' ? CROPS[this.colony.zoneCropAt(this.taskTile[id])] : null;
        return FARM_TEXT[t.kind] + (crop ? ` ${crop.name.toLowerCase()}` : '');
      }
      if (this.task[id] === Task.CraftWork) {
        const b = this.colony.buildingById(this.taskSite[id]);
        if (b?.shop && b.shop.recipe >= 0) return RECIPES[b.shop.recipe].verb;
        if (b?.shop && b.shop.recipe === -2 && this.craftJob[id] >= 0) return CRAFTS[this.craftJob[id]].verb;
        if (b && isStudyKind(b.kind)) return b.kind === 'lab' ? 'Experimenting' : 'Studying';
        if (b?.kind === 'training') return this.weapon[id] === Item.Bow ? 'Shooting at the butts' : 'Drilling';
        if (b?.kind === 'bath') return 'Stoking the boiler';
        if (b?.kind === 'eatery') return 'Cooking';
        if (b?.kind === 'hospital') return 'Tending the sick';
        if (b?.kind === 'tavern') return 'Serving ale';
        if (b?.kind === 'market') {
          const k = this.colony.stallOf(b, id);
          const st = k >= 0 ? b.stalls[k] : null;
          return st ? (st.mode === 0 ? `Selling ${ITEM_NAMES[st.item].toLowerCase()}` : `Buying ${ITEM_NAMES[st.item].toLowerCase()} from caravans`) : 'Minding a stall';
        }
      }
      if (this.task[id] >= Task.HerdCollect && this.task[id] <= Task.HerdSlaughter) {
        const b = this.colony.buildingById(this.taskSite[id]);
        const sp = b?.pen ? SPECIES[b.pen.species] : null;
        const a = this.taskAnimal[id];
        const one = this.animals && a >= 0 ? SPECIES[this.animals.species[a]].name.toLowerCase() : (sp?.name.toLowerCase() ?? 'animal');
        switch (this.task[id]) {
          case Task.HerdCollect:
            return `Collecting ${sp ? ITEM_NAMES[sp.product].toLowerCase() : 'produce'}`;
          case Task.HerdCatch:
            return `Catching a wild ${one}`;
          case Task.HerdLead:
            return `Leading a ${one} to the pen`;
          case Task.HerdSlaughter:
            return `Slaughtering a ${one}`;
          case Task.HerdFeed:
            return `Feeding the ${sp ? sp.plural.toLowerCase() : 'animals'}`;
        }
      }
      if (this.task[id] === Task.CraftFetch && this.colony.buildingById(this.taskSite[id])?.kind === 'bath') return 'Fetching firewood';
      if ((this.task[id] === Task.CraftFetch || this.task[id] === Task.CraftStock) && isHallKind(this.colony.buildingById(this.taskSite[id])?.kind ?? '')) return `Fetching ${ITEM_NAMES[this.carryItem[id]].toLowerCase()} for the ${this.colony.buildingById(this.taskSite[id])!.kind === 'eatery' ? 'kitchen' : 'bar'}`;
      if ((this.task[id] === Task.CraftFetch || this.task[id] === Task.CraftStock) && this.colony.buildingById(this.taskSite[id])?.kind === 'market') return 'Stocking the stall';
      const carry = this.carryAmt[id] ? ` (${this.carryAmt[id]} ${ITEM_NAMES[this.carryItem[id]].toLowerCase()})` : '';
      return TASK_TEXT[this.task[id]] + carry;
    }
    if (g === Goal.Wander) return 'Wandering';
    return a === Activity.Resting ? 'Idle' : 'Thinking';
  }

  /** Set by the order system: what a prisoner, rioter or guard is doing, or null. */
  describeOrder: ((id: number) => string | null) | null = null;

  jobName(id: number): string {
    const j = this.baseJob(id);
    return this.mil[id] === 2 && j !== 'Reservist (training)' && j !== 'Child' ? `${j} · reservist` : j;
  }

  private baseJob(id: number): string {
    if (this.isChild(id)) return 'Child';
    const z = this.job[id] >= 0 ? this.colony.zoneById(this.job[id]) : undefined;
    if (z) return ZONE_INFO[z.kind].name;
    const b = this.job[id] >= 0 ? this.colony.buildingById(this.job[id]) : undefined;
    if (b?.pen) return `Herder (${SPECIES[b.pen.species].plural.toLowerCase()})`;
    if (b?.kind === 'watch') return 'Guard';
    if (b?.kind === 'barracks') return 'Soldier';
    if (b?.kind === 'training') return 'Reservist (training)';
    if (b?.kind === 'library') return 'Scholar';
    if (b?.kind === 'lab') return 'Natural philosopher';
    if (b?.kind === 'bath') return 'Bath attendant';
    if (b?.kind === 'market') return 'Stallholder';
    if (b?.kind === 'eatery') return 'Cook';
    if (b?.kind === 'hospital') return 'Physician';
    if (b?.kind === 'tavern') return 'Tavern keeper';
    if (b?.haul) return 'Hauler';
    if (b?.shop) return b.shop.recipe >= 0 ? RECIPES[b.shop.recipe].job : (CRAFT_JOBS[b.kind] ?? 'Trader');
    return 'Laborer';
  }

  isChild(id: number): boolean {
    return this.age[id] < ADULT_AGE;
  }

  /** Too ill to work: they stay in bed until the worst has passed. */
  bedridden(id: number): boolean {
    return this.sick[id] > 0.08 && this.sick[id] < 0.9;
  }

  /** Can fight: a grown, healthy person. */
  canFight(id: number): boolean {
    return this.alive[id] === 1 && this.crime[id] < 2 && !this.isChild(id) && !this.bedridden(id) && this.health[id] > 0.3;
  }

  /** Called to fight: everyone at a call to arms, soldiers always, the reserve when mobilised. */
  isDrafted(id: number): boolean {
    return this.drafted || this.mil[id] === 1 || (this.mil[id] === 2 && !!this.military?.mobilised);
  }

  /** Should hide indoors while enemies are near. */
  mustShelter(id: number): boolean {
    return !this.canFight(id) || !this.isDrafted(id);
  }

  /** Drops whatever they were doing and goes after an enemy. */
  startFight(i: number, foe: number): void {
    if (this.activity[i] === Activity.Held || this.crime[i] >= 2) return;
    if (this.activity[i] !== Activity.Fighting) {
      const t = this.taskTile[i];
      if (t >= 0 && this.colony.claimedBy[t] === i) this.colony.claimedBy[t] = -1;
      this.releaseReservation(i);
      this.releaseAnimal(i);
      this.task[i] = Task.None;
      this.taskTile[i] = -1;
      this.paths[i] = null;
    }
    this.activity[i] = Activity.Fighting;
    this.goal[i] = Goal.None;
    this.fightTarget[i] = foe;
  }

  stopFight(i: number): void {
    this.fightTarget[i] = -1;
    if (this.activity[i] === Activity.Fighting) this.rest(i, this.rng.range(0.5, 2));
  }

  /** Runs home to hide (or to bed): used when enemies come close. */
  flee(i: number): void {
    if (this.activity[i] === Activity.Held || this.crime[i] >= 2) return;
    if (this.activity[i] === Activity.Fighting) this.fightTarget[i] = -1;
    if (this.goal[i] === Goal.Bed && (this.activity[i] === Activity.Walking || this.activity[i] === Activity.WaitingForPath)) return;
    const t = this.taskTile[i];
    if (t >= 0 && this.colony.claimedBy[t] === i) this.colony.claimedBy[t] = -1;
    this.releaseReservation(i);
    this.releaseAnimal(i);
    this.task[i] = Task.None;
    this.paths[i] = null;
    this.request(i, Math.floor(this.bedY[i]) * this.map.width + Math.floor(this.bedX[i]), Goal.Bed);
  }

  /** Is this person inside a house (safe from wild beasts and raiders)? */
  indoors(i: number): boolean {
    const b = this.colony.buildingAt[this.tileOf(i)];
    if (b < 0) return false;
    const k = this.colony.buildingById(b)?.kind;
    return k !== undefined && k !== 'pen';
  }

  /** How fast this person does a kind of work. */
  skill(id: number, s: Skill): number {
    // Happy people work harder: 80% when miserable, 110% when delighted.
    return skillOf(RACE_IDS[this.race[id]], s) * (0.8 + 0.3 * this.mood[id]) * (this.sick[id] > 0 ? 0.6 : 1) * this.colony.research.skill(s);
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

  /** The time of day at the last update, 0 to 1. */
  private tod = 0.5;

  update(dt: number, timeOfDay: number, pathBudgetMs = 3): void {
    this.tod = timeOfDay;
    const night = timeOfDay < SUNRISE + 0.01 || timeOfDay > SUNSET + 0.03;
    const c = this.colony;
    const heated = new Set<number>();
    if (c.cold) for (const b of c.buildings) if (b.heated) heated.add(b.id);
    const heat = c.season === Season.Summer ? 1.25 : c.season === Season.Winter ? 0.8 : 1;
    const chill = COLD_LOSS * (0.4 + this.map.biome.winter) * (c.clothed ? 0.55 : 1);
    this.assignTimer -= dt;
    if (this.assignTimer <= 0) {
      this.assignTimer = 2;
      this.military?.update(c.today);
      this.assignJobs();
      this.countBathers();
      this.countDiners();
      this.bedTier.fill(0);
      for (const b of c.buildings) for (const bed of b.beds) if (bed.owner >= 0 && this.house[bed.owner] === b.id) this.bedTier[bed.owner] = bed.tier;
      c.planRefits();
    }
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const act = this.activity[i];
      const child = this.age[i] < ADULT_AGE;
      this.age[i] += (AGE_PER_DAY * dt) / DAY_SECONDS;
      this.hunger[i] = Math.min(1, this.hunger[i] + HUNGER_RATE * dt * APPETITE[this.race[i]] * (child ? 0.6 : 1) * (1 - this.colony.research.bonus('food')));
      this.thirst[i] = Math.min(1, this.thirst[i] + THIRST_RATE * dt * heat * (act === Activity.Sleeping ? 0.4 : 1) * (child ? 0.7 : 1));
      if (this.thirst[i] >= 1) {
        this.health[i] -= PARCH_RATE * dt;
        if (this.health[i] <= 0) {
          this.kill(i, 'died of thirst');
          continue;
        }
      }
      // Dirty work and hot days make for grime; sleep hardly does.
      const grimy = act === Activity.Working && this.dirtyWork(i) ? 2 : act === Activity.Sleeping ? 0.3 : 1;
      this.hygiene[i] = Math.max(0, this.hygiene[i] - GRIME_RATE * dt * grimy * (0.85 + heat * 0.15) * (child ? 1.2 : 1));
      // A good bed rests you faster than straw, and straw faster than the floor.
      if (act === Activity.Sleeping) this.energy[i] = Math.min(1, this.energy[i] + ENERGY_GAIN * dt * BED_REST[this.house[i] >= 0 ? this.bedTier[i] : 0]);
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
      } else if (this.health[i] < 1 && this.warmth[i] > 0 && !this.sick[i]) {
        this.health[i] = Math.min(1, this.health[i] + STARVE_RATE * 0.5 * dt * (this.wardAt[i] >= 0 && act === Activity.Sleeping ? 5 : 1));
      }

      switch (act) {
        case Activity.Idle:
        case Activity.Resting:
          this.timer[i] -= dt;
          if (this.timer[i] > 0 && !(night && this.goal[i] !== Goal.Bed) && this.hunger[i] < 0.8 && this.thirst[i] < 0.8) break;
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
        case Activity.Shopping:
          this.timer[i] -= dt;
          if (this.timer[i] <= 0) this.finishShopping(i);
          break;
        case Activity.Bathing:
          this.timer[i] -= dt;
          if (this.timer[i] <= 0) this.finishWash(i);
          break;
        case Activity.Socializing:
          this.timer[i] -= dt;
          if (this.timer[i] <= 0) this.finishTavern(i);
          break;
        case Activity.Drinking:
          this.timer[i] -= dt;
          if (this.timer[i] <= 0) {
            this.thirst[i] = Math.max(0, this.thirst[i] - 0.85);
            this.rest(i, this.rng.range(1, 3));
          }
          break;
        case Activity.Working:
          this.timer[i] -= dt;
          this.anim[i] += dt * 2;
          if (this.timer[i] <= 0) this.finishWork(i);
          break;
        case Activity.Fighting:
          break;
        case Activity.Held:
          // The order system moves and times them; a prisoner sleeps in the cell.
          this.energy[i] = Math.min(1, this.energy[i] + ENERGY_GAIN * dt * 2);
          break;
        case Activity.Sleeping:
          if (this.wardAt[i] >= 0) {
            // In a hospital bed until well, or until hunger gets them up.
            if ((!this.bedridden(i) && this.health[i] >= 0.85) || (this.hunger[i] > 0.9 && this.hasFood())) this.leaveWard(i, true);
            break;
          }
          if (!night && this.energy[i] > 0.75 && !this.bedridden(i) && !(this.alarm && this.mustShelter(i) && (this.dangerNear?.(i) ?? true))) this.rest(i, this.rng.range(1, 6));
          else if (this.hunger[i] > 0.9 && this.hasFood()) this.rest(i, 0);
          break;
      }
      if (this.activity[i] !== Activity.Walking && this.activity[i] !== Activity.Working && this.activity[i] !== Activity.Fighting && this.activity[i] !== Activity.Held) this.anim[i] = 0;
    }
    this.runPathQueue(pathBudgetMs);
  }

  // ---------- jobs ----------

  /** Fills and trims each zone's and pen's workforce to what the player asked for. */
  assignJobs(): void {
    const c = this.colony;
    const places: Array<{ id: number; wanted: number; workers: number[]; cx: number; cy: number }> = [];
    for (const z of c.zones) places.push({ id: z.id, wanted: z.wanted, workers: z.workers, cx: z.x + z.w / 2, cy: z.y + z.h / 2 });
    const ids = new Set<number>();
    for (const b of c.buildings) {
      const crew = b.pen ?? b.shop ?? b.haul;
      // The training grounds are filled by the army, not from the labor pool.
      if (crew && b.kind === 'training') ids.add(b.id);
      else if (crew) places.push({ id: b.id, wanted: crew.wanted, workers: crew.workers, cx: b.x + b.w / 2, cy: b.y + b.h / 2 });
    }
    for (const q of places) ids.add(q.id);
    // People whose workplace was removed go back to the labor pool; children don't work.
    for (let i = 0; i < this.count; i++) if (this.alive[i] && this.job[i] >= 0 && (!ids.has(this.job[i]) || this.isChild(i))) this.job[i] = -1;
    for (const z of places) {
      const kept = z.workers.filter((p) => this.alive[p] && this.job[p] === z.id);
      z.workers.length = 0;
      z.workers.push(...kept);
      while (z.workers.length > z.wanted) this.job[z.workers.pop()!] = -1;
      while (z.workers.length < z.wanted) {
        let best = -1;
        let bestD = Infinity;
        for (let i = 0; i < this.count; i++) {
          if (!this.alive[i] || this.job[i] >= 0 || this.isChild(i)) continue;
          const d = (this.x[i] - z.cx) ** 2 + (this.y[i] - z.cy) ** 2;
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
    this.assignBeds();
  }

  /** Gives free beds to people sleeping rough: adults first, then children, nearest first. */
  assignBeds(): void {
    const c = this.colony;
    let homeless = 0;
    for (let i = 0; i < this.count; i++) if (this.alive[i] && this.house[i] < 0) homeless++;
    if (!homeless) return;
    for (const b of c.buildings) {
      if (b.kind !== 'house') continue;
      for (const bed of b.beds) {
        if (bed.owner >= 0 && this.alive[bed.owner] && this.house[bed.owner] === b.id) continue;
        bed.owner = -1;
        let best = -1;
        let bestD = Infinity;
        for (let i = 0; i < this.count; i++) {
          if (!this.alive[i] || this.house[i] >= 0) continue;
          const d = (this.x[i] - bed.x) ** 2 + (this.y[i] - bed.y) ** 2 + (this.isChild(i) ? 1e6 : 0);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        if (best < 0) return;
        bed.owner = best;
        this.house[best] = b.id;
        this.bedX[best] = bed.x;
        this.bedY[best] = bed.y;
        this.homeX[best] = bed.x;
        this.homeY[best] = bed.y;
        this.bedFacing[best] = bed.facing;
        if (--homeless <= 0) return;
      }
    }
  }

  /** Beds nobody sleeps in. */
  freeBeds(): number {
    let n = 0;
    for (const b of this.colony.buildings) for (const bed of b.beds) if (bed.owner < 0 || !this.alive[bed.owner] || this.house[bed.owner] !== b.id) n++;
    return n;
  }

  laborers(): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.alive[i] && this.job[i] < 0 && !this.isChild(i)) n++;
    return n;
  }

  // ---------- deciding what to do next ----------

  private decide(i: number, night: boolean): void {
    const W = this.map.width;
    // 0. Criminals, prisoners, rioters, guards on a chase and people leaving answer to the law first.
    if (this.orderHook?.decide(i)) return;
    // 1. Eat: at a market food stall if one is open near by, else from the stores.
    if (this.hunger[i] >= EAT_AT && !this.freeFood && this.planDine(i, 'eatery')) return;
    if (this.hunger[i] >= EAT_AT && !this.freeFood && this.planShopping(i, true)) return;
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
    // 1b. Drink, at the nearest well or the water's edge.
    if (this.thirst[i] >= DRINK_AT && !this.alarm) {
      const w = this.colony.findWater(this.x[i], this.y[i]);
      if (w) {
        this.taskTile[i] = w.tile;
        this.wellWater[i] = w.well ? 1 : 0;
        this.task[i] = Task.None;
        this.request(i, this.approach(w.tile), Goal.Drink);
        return;
      }
    }
    // 1c. Wash: at the bathhouse if there is one with a free tub, else at a well or the water's edge.
    if (this.hygiene[i] < WASH_AT && !this.alarm && !night && this.planWash(i)) return;
    // 1d. Now and then, in free time, a trip to the market to buy something.
    if (!night && !this.alarm && this.colony.today - this.shopDay[i] >= 1 && this.rng.chance(0.05) && !this.isChild(i) && this.planShopping(i, false)) return;
    // 1e. In the evening, after work, a mug of ale at the tavern.
    const evening = this.tod > SUNSET - 0.16 && this.tod < SUNSET + 0.03;
    if (evening && !this.alarm && this.colony.today - this.tavernDay[i] >= 0.7 && !this.isChild(i) && this.rng.chance(0.25) && this.planDine(i, 'tavern')) return;
    // 2. Fight, if called to arms; hide, if not.
    if (this.alarm && (!this.mustShelter(i) || (this.dangerNear?.(i) ?? true))) {
      if (!this.mustShelter(i) && this.findFoe) {
        const foe = this.findFoe(i);
        if (foe >= 0) {
          this.startFight(i, foe);
          return;
        }
      } else if (this.mustShelter(i)) {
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
    }
    // 3. Sleep (or lie sick in bed): in the hospital if the sick or badly hurt can get a bed there.
    if ((this.bedridden(i) || (this.health[i] < 0.5 && !this.alarm)) && this.planWard(i)) return;
    if (night || this.energy[i] < 0.12 || this.bedridden(i)) {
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
    // 3. Work: finish carrying first, then the job, then labor. Children play instead.
    if (this.carryAmt[i] > 0 && this.continueCarry(i)) return;
    if (!this.isChild(i)) {
      if (this.job[i] >= 0) {
        const z = this.colony.zoneById(this.job[i]);
        if (z && this.planHarvest(i, z)) return;
        const b = z ? undefined : this.colony.buildingById(this.job[i]);
        if (b?.pen && this.planHerd(i, b)) return;
        if (b?.kind === 'watch') {
          if (this.orderHook?.work(i, b)) return;
        } else if (b?.kind === 'barracks') {
          // Soldiers drill until trained (and now and then after), else walk the streets as guards.
          if (this.planDrill(i, this.drill[i] < 1 ? 1 : 0.25)) return;
          if (this.orderHook?.work(i, b)) return;
        } else if (b?.kind === 'training') {
          if (this.planDrill(i, 1, b)) return;
        } else if (b?.shop && this.planShop(i, b)) return;
        else if (b?.haul && this.planHaul(i, b)) return;
      }
      if (this.planLabor(i)) return;
    }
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
    // The dead first, if there is a graveyard to bury them in.
    if (c.bodies.length) {
      let body: (typeof c.bodies)[number] | null = null;
      let bestD = Infinity;
      for (const q of c.bodies) {
        if (q.carrier >= 0) continue;
        const d = (q.x - this.x[i]) ** 2 + (q.y - this.y[i]) ** 2;
        if (d < bestD) {
          bestD = d;
          body = q;
        }
      }
      const plot = body ? c.freePlot(body.x, body.y) : null;
      if (body && plot) {
        body.carrier = i;
        body.grave = plot.b.id;
        body.plot = plot.k;
        this.bodyHeld[i] = 0;
        this.task[i] = Task.FetchBody;
        this.taskSite[i] = plot.b.id;
        this.taskTile[i] = -1;
        this.request(i, this.approach(Math.floor(body.y) * this.map.width + Math.floor(body.x)), Goal.Work);
        return true;
      }
    }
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
    // Lay planned roads.
    if (c.roadTodo.size) {
      const t = c.findPave(this.x[i], this.y[i]);
      if (t >= 0) {
        c.claimedBy[t] = i;
        this.taskTile[i] = t;
        this.task[i] = Task.Pave;
        this.request(i, this.approach(t), Goal.Work);
        return true;
      }
    }
    // Haul goods lying around into storage.
    return this.planHaulLoose(i, CARRY);
  }

  /** Picks up goods lying loose to carry them to storage. */
  private planHaulLoose(i: number, carry: number): boolean {
    const c = this.colony;
    if (c.loose.size && c.stockpiles.length) {
      const src = c.findItem(this.x[i], this.y[i], (t) => t !== Item.None, false);
      if (src >= 0 && c.findStorage(this.x[i], this.y[i], c.itemType[src]) >= 0) {
        const n = Math.min(carry, c.itemAmt[src] - c.outgoing[src]);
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

  /**
   * Haulers, with a handcart: first goods lying loose anywhere, then perishables from the open
   * stockyards onto their warehouse's shelves, where they keep longer.
   */
  private planHaul(i: number, b: Building): boolean {
    const c = this.colony;
    this.taskSite[i] = b.id;
    if (this.planHaulLoose(i, CART)) return true;
    const src = c.findYardPerishable(b, this.x[i], this.y[i]);
    if (src < 0) return false;
    const n = Math.min(CART, c.itemAmt[src] - c.outgoing[src]);
    if (n <= 0) return false;
    c.reservePickup(src, n);
    this.reserved[i] = n;
    this.taskTile[i] = src;
    this.taskSite[i] = b.id;
    this.task[i] = Task.Restock;
    this.request(i, src, Goal.Work);
    return true;
  }

  // ---------- herding ----------

  /** Is another herder of this pen already doing this? */
  private penBusy(b: Building, task: Task, except: number): number {
    let n = 0;
    for (const w of (b.pen ?? b.shop)?.workers ?? []) if (w !== except && this.alive[w] && this.task[w] === task && this.taskSite[w] === b.id) n++;
    return n;
  }

  private planHerd(i: number, b: Building): boolean {
    const a = this.animals;
    if (!a) return false;
    const c = this.colony;
    const pen = b.pen!;
    const spec = SPECIES[pen.species];
    const W = this.map.width;
    const trough = this.approach(pen.trough.y * W + pen.trough.x);
    const count = a.penCount(b);
    this.taskSite[i] = b.id;
    this.tries[i] = 0;
    // 1. Collect milk, eggs or wool.
    if (spec.product !== Item.None && pen.products >= 3 && !this.penBusy(b, Task.HerdCollect, i)) {
      this.task[i] = Task.HerdCollect;
      this.request(i, trough, Goal.Work);
      return true;
    }
    // 2. Keep two days of feed in the trough.
    const daily = Math.max(0.5, count.need - count.graze);
    if (count.total > 0 && pen.feed < Math.min(TROUGH_CAP - 4, daily * 2.5) && !this.penBusy(b, Task.HerdFetch, i) && !this.penBusy(b, Task.HerdFeed, i)) {
      // Grain and vegetables are people's food too: leave them three days' worth.
      const spare = c.foodTotal() - this.aliveCount * 3;
      // Fodder first; outside winter, cut grass before taking people's food.
      const grassy = c.season !== Season.Winter && this.grassNear(b) >= 0;
      for (const it of FEEDS) {
        if (it !== Item.Fodder && (spare <= 0 || grassy)) continue;
        const src = c.findItem(this.x[i], this.y[i], (t) => t === it, true);
        const from = src >= 0 ? src : c.findItem(this.x[i], this.y[i], (t) => t === it, false);
        if (from < 0) continue;
        let n = Math.min(CARRY * 2, Math.ceil(TROUGH_CAP - pen.feed), c.itemAmt[from] - c.outgoing[from]);
        if (it !== Item.Fodder) n = Math.min(n, Math.floor(spare));
        if (n <= 0) continue;
        c.reservePickup(from, n);
        this.reserved[i] = n;
        this.taskTile[i] = from;
        this.carryItem[i] = it;
        this.task[i] = Task.HerdFetch;
        this.request(i, from, Goal.Work);
        return true;
      }
    }
    // 2b. Nothing in store to feed them: cut wild grass for the trough, outside winter.
    if (count.total > 0 && pen.feed < Math.min(TROUGH_CAP - 4, daily * 2.5) && c.season !== Season.Winter && !this.penBusy(b, Task.HerdCut, i) && !this.penBusy(b, Task.HerdFeed, i)) {
      const t = this.grassNear(b);
      if (t >= 0) {
        c.claimedBy[t] = i;
        this.taskTile[i] = t;
        this.task[i] = Task.HerdCut;
        this.request(i, t, Goal.Work);
        return true;
      }
    }
    // 3. Bring in wild animals until there are enough to breed and keep.
    const want = Math.min(Math.max(2, pen.keep), count.capacity);
    const catching = this.penBusy(b, Task.HerdCatch, i) + this.penBusy(b, Task.HerdLead, i);
    if (count.total + catching < want) {
      const id = a.nearestWild(pen.species, this.x[i], this.y[i], a.penWants(b));
      if (id >= 0 && (a.x[id] - this.x[i]) ** 2 + (a.y[id] - this.y[i]) ** 2 < 160 ** 2) {
        a.claimed[id] = i;
        this.taskAnimal[i] = id;
        this.task[i] = Task.HerdCatch;
        this.request(i, this.approach(Math.floor(a.y[id]) * W + Math.floor(a.x[id])), Goal.Work);
        return true;
      }
    }
    // 4. Slaughter the surplus, always keeping a breeding pair.
    if (!this.penBusy(b, Task.HerdSlaughter, i)) {
      const id = a.pickSlaughter(b);
      if (id >= 0) {
        a.claimed[id] = i;
        this.taskAnimal[i] = id;
        this.task[i] = Task.HerdSlaughter;
        this.request(i, this.approach(Math.floor(a.y[id]) * W + Math.floor(a.x[id])), Goal.Work);
        return true;
      }
    }
    this.task[i] = Task.None;
    this.taskSite[i] = -1;
    return false;
  }

  // ---------- workshops and the trading post ----------

  /** Where this worker stands: their own bench, shared out by place in the crew. */
  private shopStand(i: number, b: Building): number {
    const shop = b.shop!;
    if (!shop.stations.length) return this.approach(b.door.y * this.map.width + b.door.x);
    const k = Math.max(0, shop.workers.indexOf(i));
    const st = shop.stations[k % shop.stations.length];
    return st.standY * this.map.width + st.standX;
  }

  private shopBench(i: number, b: Building): number {
    const shop = b.shop!;
    if (!shop.stations.length) return this.tileOf(i);
    const st = shop.stations[Math.max(0, shop.workers.indexOf(i)) % shop.stations.length];
    return st.y * this.map.width + st.x;
  }

  private planShop(i: number, b: Building): boolean {
    const c = this.colony;
    const shop = b.shop!;
    this.taskSite[i] = b.id;
    if (isStudyKind(b.kind)) {
      this.task[i] = Task.CraftWork;
      this.request(i, this.shopStand(i, b), Goal.Work);
      return true;
    }
    if (shop.recipe === -1) {
      this.task[i] = Task.Trade;
      this.request(i, this.shopStand(i, b), Goal.Work);
      return true;
    }
    if (shop.recipe === -2) return this.planQueue(i, b);
    if (shop.recipe === BATH_RECIPE) return this.planBath(i, b);
    if (shop.recipe === EATERY_RECIPE || shop.recipe === TAVERN_RECIPE) return this.planHall(i, b);
    if (shop.recipe === HOSPITAL_RECIPE) {
      this.task[i] = Task.CraftWork;
      this.request(i, this.hallStand(b), Goal.Work);
      return true;
    }
    if (shop.recipe === MARKET_RECIPE) return this.planStall(i, b);
    const rec = RECIPES[shop.recipe];
    // 1. Carry finished goods to storage when there is a load, or when work has stopped.
    if ((shop.output >= CARRY || (shop.output >= 1 && shop.input < rec.inAmt)) && !this.penBusy(b, Task.CraftCollect, i)) {
      this.task[i] = Task.CraftCollect;
      this.request(i, this.shopStand(i, b), Goal.Work);
      return true;
    }
    // 2. Work while there are materials.
    if (shop.input >= rec.inAmt) {
      this.task[i] = Task.CraftWork;
      this.request(i, this.shopStand(i, b), Goal.Work);
      return true;
    }
    // 3. Fetch materials. Grain is food too: leave people three days' worth.
    if (shop.input < SHOP_INPUT_CAP - rec.inAmt && !this.penBusy(b, Task.CraftFetch, i) && !this.penBusy(b, Task.CraftStock, i)) {
      const spare = isFood(rec.input) ? c.foodTotal() - this.aliveCount * 3 : Infinity;
      const src = c.findItem(this.x[i], this.y[i], (t) => t === rec.input, true);
      const from = src >= 0 ? src : c.findItem(this.x[i], this.y[i], (t) => t === rec.input, false);
      if (from >= 0) {
        const n = Math.min(CARRY * 2, SHOP_INPUT_CAP - shop.input, c.itemAmt[from] - c.outgoing[from], Math.floor(spare));
        if (n >= rec.inAmt) {
          c.reservePickup(from, n);
          this.reserved[i] = n;
          this.taskTile[i] = from;
          this.carryItem[i] = rec.input;
          this.task[i] = Task.CraftFetch;
          this.request(i, from, Goal.Work);
          return true;
        }
      }
    }
    this.task[i] = Task.None;
    this.taskSite[i] = -1;
    return false;
  }

  /** A stallholder: keeps the counter stocked (selling), clears it into storage (buying), and minds the stall. */
  private planStall(i: number, b: Building): boolean {
    const c = this.colony;
    const k = c.stallOf(b, i);
    const st = k >= 0 ? b.stalls[k] : null;
    if (!st || !b.shop) {
      this.taskSite[i] = -1;
      return false;
    }
    this.craftJob[i] = k;
    const stand = c.stallStand(b, k);
    if (st.mode === 0 && st.stock <= st.keep - Math.min(4, st.keep)) {
      // Food on the counter is food out of the stores: leave the town two days' worth.
      const spare = isFood(st.item) ? c.foodTotal() - this.aliveCount * 2 : Infinity;
      const src = c.findItem(this.x[i], this.y[i], (t) => t === st.item, true);
      const from = src >= 0 ? src : c.findItem(this.x[i], this.y[i], (t) => t === st.item, false);
      if (from >= 0) {
        const n = Math.min(CARRY, Math.ceil(st.keep - st.stock), c.itemAmt[from] - c.outgoing[from], Math.floor(spare));
        if (n >= 1) {
          c.reservePickup(from, n);
          this.reserved[i] = n;
          this.taskTile[i] = from;
          this.carryItem[i] = st.item;
          this.task[i] = Task.CraftFetch;
          this.request(i, from, Goal.Work);
          return true;
        }
      }
    }
    if (st.mode === 1 && st.stock >= 1) {
      // Bought from a caravan: into storage it goes.
      this.task[i] = Task.CraftCollect;
      this.request(i, stand, Goal.Work);
      return true;
    }
    this.task[i] = Task.CraftWork;
    this.request(i, stand, Goal.Work);
    return true;
  }

  /** A bath attendant: keeps firewood by the boiler and the water hot. */
  private planBath(i: number, b: Building): boolean {
    const c = this.colony;
    const shop = b.shop!;
    if (shop.input < BATH_FUEL_CAP - 4 && !this.penBusy(b, Task.CraftFetch, i) && !this.penBusy(b, Task.CraftStock, i)) {
      const src = c.findItem(this.x[i], this.y[i], (t) => t === Item.Wood, true);
      const from = src >= 0 ? src : c.findItem(this.x[i], this.y[i], (t) => t === Item.Wood, false);
      if (from >= 0) {
        const n = Math.min(CARRY, Math.ceil(BATH_FUEL_CAP - shop.input), c.itemAmt[from] - c.outgoing[from]);
        if (n >= 1) {
          c.reservePickup(from, n);
          this.reserved[i] = n;
          this.taskTile[i] = from;
          this.carryItem[i] = Item.Wood;
          this.task[i] = Task.CraftFetch;
          this.request(i, from, Goal.Work);
          return true;
        }
      }
    }
    // Stoke the fire and scrub the tubs.
    this.task[i] = Task.CraftWork;
    this.request(i, this.shopStand(i, b), Goal.Work);
    return true;
  }

  /** Where an eatery's cooks or a tavern's keepers stand: at the hearth, out of the diners' way. */
  private hallStand(b: Building): number {
    const W = this.map.width;
    if (b.hearth) {
      // The hearth's facing points into the room; INWARD is indexed by the wall it backs onto.
      const [dx, dy] = [[0, 1], [-1, 0], [0, -1], [1, 0]][(b.hearth.facing + 2) % 4];
      return (b.hearth.y + dy) * W + b.hearth.x + dx;
    }
    return this.approach(b.door.y * W + b.door.x);
  }

  /**
   * A cook keeps the kitchen stocked with a mix of foods (those that spoil first, and whatever it
   * has least of) and cooks them into hot meals. A tavern keeper keeps ale behind the bar.
   */
  private planHall(i: number, b: Building): boolean {
    const c = this.colony;
    const shop = b.shop!;
    const eatery = b.kind === 'eatery';
    const seats = Math.max(1, shop.stations.length);
    const raw = eatery ? FOODS.reduce((a, f) => a + shop.stock[f], 0) : shop.stock[Item.Ale];
    const meals = shop.made.reduce((a, v) => a + v, 0);
    const want = eatery ? raw < KITCHEN_CAP - 4 && meals + raw * (COOK_OUT / COOK_IN) < seats * MEALS_PER_TABLE * 3 : raw < CELLAR_CAP - 4;
    if (want && !this.penBusy(b, Task.CraftFetch, i) && !this.penBusy(b, Task.CraftStock, i)) {
      let pick: Item = Item.None;
      if (eatery) {
        let best = Infinity;
        for (const f of FOODS) {
          if (c.totals[f] < 1) continue;
          const score = shop.stock[f] + shop.made[f] - (DECAY[f] ?? 0) * 40;
          if (score < best) {
            best = score;
            pick = f;
          }
        }
      } else if (c.totals[Item.Ale] >= 1) pick = Item.Ale;
      if (pick !== Item.None) {
        const src = c.findItem(this.x[i], this.y[i], (t) => t === pick, true);
        const from = src >= 0 ? src : c.findItem(this.x[i], this.y[i], (t) => t === pick, false);
        const cap = eatery ? KITCHEN_CAP - raw : CELLAR_CAP - raw;
        const n = from >= 0 ? Math.min(CARRY, Math.ceil(cap), c.itemAmt[from] - c.outgoing[from]) : 0;
        if (n >= 1) {
          c.reservePickup(from, n);
          this.reserved[i] = n;
          this.taskTile[i] = from;
          this.carryItem[i] = pick;
          this.task[i] = Task.CraftFetch;
          this.request(i, from, Goal.Work);
          return true;
        }
      }
    }
    // At the stove, or wiping tables and pouring.
    this.task[i] = Task.CraftWork;
    this.request(i, this.hallStand(b), Goal.Work);
    return true;
  }

  /** Cooks a batch, if the kitchen has the food and the meals are wanted. */
  private cook(b: Building): void {
    const shop = b.shop!;
    if (shop.made.reduce((a, v) => a + v, 0) >= Math.max(1, shop.stations.length) * MEALS_PER_TABLE) return;
    let best: Item = Item.None;
    for (const f of FOODS) if (shop.stock[f] >= 1 && (best === Item.None || shop.stock[f] > shop.stock[best])) best = f;
    if (best === Item.None) return;
    const n = Math.min(COOK_IN, shop.stock[best]);
    shop.stock[best] -= n;
    shop.made[best] += (n * COOK_OUT) / COOK_IN;
  }

  /** Heads for a free seat at the nearest eatery (for a hot meal) or tavern (for an evening's ale). */
  private planDine(i: number, kind: 'eatery' | 'tavern'): boolean {
    const b = this.colony.findHall(kind, this.x[i], this.y[i]);
    if (!b?.shop) return false;
    const shop = b.shop;
    // The seat nobody else is heading for.
    const taken = new Set<number>();
    for (let j = 0; j < this.count; j++) {
      if (j === i || !this.alive[j] || this.hallAt[j] !== b.id) continue;
      taken.add(this.taskTile[j]);
      taken.add(this.tileOf(j));
    }
    const W = this.map.width;
    const st = shop.stations.find((q) => !taken.has(q.standY * W + q.standX)) ?? shop.stations[shop.users % shop.stations.length];
    this.releaseReservation(i);
    shop.users++;
    this.hallAt[i] = b.id;
    this.task[i] = Task.None;
    this.taskTile[i] = st.standY * W + st.standX;
    this.request(i, this.taskTile[i], Goal.Dine);
    return true;
  }

  /** Sits down at the table: a hot meal from the kitchen, or a mug of ale. */
  private arriveDine(i: number): void {
    const b = this.colony.buildingById(this.hallAt[i]);
    const shop = b?.shop;
    const W = this.map.width;
    const st = shop?.stations.find((q) => q.standY * W + q.standX === this.taskTile[i]);
    if (st) this.faceTile(i, st.y * W + st.x);
    if (b?.kind === 'eatery' && shop) {
      // Something they haven't had lately, if the kitchen has it.
      const recent = this.diet.subarray(i * 4, i * 4 + 4);
      let pick = -1;
      for (let it = 1; it < shop.made.length; it++) {
        if (shop.made[it] < 1) continue;
        if (pick < 0 || (recent.includes(pick) && !recent.includes(it)) || (recent.includes(pick) === recent.includes(it) && shop.made[it] > shop.made[pick])) pick = it;
      }
      if (pick > 0) {
        shop.made[pick] -= 1;
        this.shopItem[i] = pick;
        this.activity[i] = Activity.Eating;
        this.taskTile[i] = -3;
        this.timer[i] = EAT_TIME * this.rng.range(0.9, 1.3);
        return;
      }
    } else if (b?.kind === 'tavern' && shop && shop.stock[Item.Ale] >= 1) {
      shop.stock[Item.Ale] -= 1;
      this.activity[i] = Activity.Socializing;
      this.timer[i] = 45 * this.rng.range(0.8, 1.3);
      return;
    }
    // Nothing left to serve.
    this.leaveHall(i);
    this.rest(i, 0.5);
  }

  private leaveHall(i: number): void {
    const shop = this.colony.buildingById(this.hallAt[i])?.shop;
    if (shop) shop.users = Math.max(0, shop.users - 1);
    this.hallAt[i] = -1;
  }

  /** Puts down the body they were going for or carrying, where they stand, for someone else to bury. */
  private releaseBody(i: number): void {
    const body = this.colony.bodies.find((q) => q.carrier === i);
    if (body) {
      if (this.bodyHeld[i] === body.id) {
        body.x = this.x[i];
        body.y = this.y[i];
      }
      body.carrier = -1;
      body.grave = -1;
      body.plot = -1;
    }
    this.bodyHeld[i] = 0;
  }

  /** Heads for a free sickbed at the nearest hospital with a physician. */
  private planWard(i: number): boolean {
    if (this.wardAt[i] >= 0) return false;
    const b = this.colony.findWard(this.x[i], this.y[i]);
    if (!b?.shop) return false;
    const W = this.map.width;
    const taken = new Set<number>();
    for (let j = 0; j < this.count; j++) if (j !== i && this.alive[j] && this.wardAt[j] === b.id) taken.add(this.shopStall[j]);
    const k = b.shop.stations.findIndex((_, n) => !taken.has(n));
    if (k < 0) return false;
    const st = b.shop.stations[k];
    this.releaseReservation(i);
    b.shop.users++;
    this.wardAt[i] = b.id;
    this.shopStall[i] = k;
    this.task[i] = Task.None;
    this.taskTile[i] = st.standY * W + st.standX;
    this.request(i, this.taskTile[i], Goal.Ward);
    return true;
  }

  /** Lies down in the sickbed. */
  private arriveWard(i: number): void {
    const b = this.colony.buildingById(this.wardAt[i]);
    const st = b?.shop?.stations[this.shopStall[i]];
    if (!st) {
      this.leaveWard(i, false);
      this.rest(i, 0.5);
      return;
    }
    const W = this.map.width;
    this.faceTile(i, st.y * W + st.x);
    this.taskTile[i] = this.tileOf(i);
    this.x[i] = st.x + 0.5;
    this.y[i] = st.y + 0.5;
    this.dir[i] = [6, 0, 2, 4][st.facing];
    this.activity[i] = Activity.Sleeping;
    this.goal[i] = Goal.None;
  }

  /** Gets up from the sickbed (stepping back out beside it) and frees it. */
  private leaveWard(i: number, getUp: boolean): void {
    const shop = this.colony.buildingById(this.wardAt[i])?.shop;
    if (shop) shop.users = Math.max(0, shop.users - 1);
    this.wardAt[i] = -1;
    this.shopStall[i] = -1;
    if (getUp) {
      const W = this.map.width;
      const t = this.taskTile[i];
      if (t >= 0) {
        this.x[i] = (t % W) + 0.5;
        this.y[i] = Math.floor(t / W) + 0.5;
      }
      this.taskTile[i] = -1;
      this.rest(i, this.rng.range(1, 3));
    }
  }

  private finishTavern(i: number): void {
    this.tavernDay[i] = this.colony.today;
    this.thirst[i] = Math.max(0, this.thirst[i] - 0.35);
    this.leaveHall(i);
    this.rest(i, this.rng.range(1, 3));
  }

  /** Remembers what they ate, for the variety of their diet. */
  private ateItem(i: number, it: number): void {
    if (!it) return;
    this.diet[i * 4 + this.dietPos[i]] = it;
    this.dietPos[i] = (this.dietPos[i] + 1) % 4;
  }

  /** Kinds of food among their last four meals, and how many meals that is. */
  dietVariety(i: number): { kinds: number; meals: number } {
    const seen = new Set<number>();
    let meals = 0;
    for (let k = 0; k < 4; k++) {
      const it = this.diet[i * 4 + k];
      if (!it) continue;
      meals++;
      seen.add(it);
    }
    return { kinds: seen.size, meals };
  }

  /** Drill at a training dummy, at the given grounds or the nearest with room (soldiers share the dummies). */
  private planDrill(i: number, chance: number, at?: Building): boolean {
    if (chance < 1 && !this.rng.chance(chance)) return false;
    const grounds = at ? [at] : this.colony.buildings.filter((b) => b.kind === 'training' && b.shop?.stations.length);
    let best: Building | undefined;
    let bestD = Infinity;
    for (const g of grounds) {
      const d = (g.x - this.x[i]) ** 2 + (g.y - this.y[i]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    if (!best?.shop?.stations.length) return false;
    const st = best.shop.stations[(i * 7 + Math.floor(this.rng.range(0, 3))) % best.shop.stations.length];
    this.taskSite[i] = best.id;
    this.task[i] = Task.CraftWork;
    this.request(i, st.standY * this.map.width + st.standX, Goal.Work);
    return true;
  }

  /** A queue workshop: carry out what is made, make what is queued, or fetch what it needs. */
  private planQueue(i: number, b: Building): boolean {
    const c = this.colony;
    const shop = b.shop!;
    const madeTotal = shop.made.reduce((a, v) => a + v, 0);
    const ready = (k: number): boolean => Object.entries(CRAFTS[k].inputs).every(([it, n]) => shop.stock[Number(it)] >= (n as number));
    const queued: number[] = [];
    for (let k = 0; k < CRAFTS.length; k++) if (shop.queue[k] > 0 && CRAFTS[k].kind === b.kind && c.craftOpen(k)) queued.push(k);
    const workable = queued.find(ready);
    // 1. Carry finished goods out when there is a load, or when work has stopped.
    if ((madeTotal >= CARRY || (madeTotal >= 1 && workable === undefined)) && !this.penBusy(b, Task.CraftCollect, i)) {
      this.task[i] = Task.CraftCollect;
      this.request(i, this.shopStand(i, b), Goal.Work);
      return true;
    }
    // 2. Make the first thing in the queue there are materials for.
    if (workable !== undefined) {
      this.craftJob[i] = workable;
      this.task[i] = Task.CraftWork;
      this.request(i, this.shopStand(i, b), Goal.Work);
      return true;
    }
    // 3. Fetch what the queue is short of, first things first.
    if (queued.length && !this.penBusy(b, Task.CraftFetch, i) && !this.penBusy(b, Task.CraftStock, i)) {
      for (const k of queued) {
        const cr = CRAFTS[k];
        for (const [key, per] of Object.entries(cr.inputs)) {
          const it = Number(key) as Item;
          const want = Math.min(SHOP_INPUT_CAP, (per as number) * Math.min(shop.queue[k], 4));
          const short = want - shop.stock[it];
          if (short <= 0) continue;
          const spare = isFood(it) ? c.foodTotal() - this.aliveCount * 3 : Infinity;
          const src = c.findItem(this.x[i], this.y[i], (t) => t === it, true);
          const from = src >= 0 ? src : c.findItem(this.x[i], this.y[i], (t) => t === it, false);
          if (from < 0) break; // can't make this one yet; try the next in the queue
          const n = Math.min(CARRY * 2, Math.max(short, per as number), c.itemAmt[from] - c.outgoing[from], Math.floor(spare));
          if (n <= 0) break;
          c.reservePickup(from, n);
          this.reserved[i] = n;
          this.taskTile[i] = from;
          this.carryItem[i] = it;
          this.task[i] = Task.CraftFetch;
          this.request(i, from, Goal.Work);
          return true;
        }
      }
    }
    this.task[i] = Task.None;
    this.taskSite[i] = -1;
    return false;
  }

  /** Lets go of an animal a herder was after or holding. */
  private releaseAnimal(i: number): void {
    const a = this.animals;
    const id = this.taskAnimal[i];
    this.taskAnimal[i] = -1;
    if (!a || id < 0 || !a.alive[id]) return;
    if (a.claimed[id] === i) a.claimed[id] = -1;
    if (a.leader[id] === i) a.letGo(id);
  }

  /** Close enough to a moving animal to work it? If not, walk after it again (a few tries). */
  private reachAnimal(i: number, id: number): boolean {
    const a = this.animals!;
    const d = Math.hypot(a.x[id] - this.x[i], a.y[id] - this.y[i]);
    if (d <= 2.2) return true;
    if (this.tries[i]++ < 4) {
      const W = this.map.width;
      this.request(i, this.approach(Math.floor(a.y[id]) * W + Math.floor(a.x[id])), Goal.Work);
    } else this.abandon(i);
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
        this.timer[i] = (y.seconds * this.rng.range(0.85, 1.15)) / this.skill(i, ZONE_SKILL[kind] ?? 'building');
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
        this.timer[i] = (f.seconds * this.rng.range(0.85, 1.15)) / this.skill(i, 'farming');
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
      case Task.Pave: {
        if (!c.roadPlan[t]) {
          c.claimedBy[t] = -1;
          this.abandon(i);
          return;
        }
        this.faceTile(i, t);
        this.activity[i] = Activity.Working;
        this.timer[i] = ((c.roadPlan[t] === 2 ? 9 : 4) * this.rng.range(0.85, 1.15)) / this.skill(i, 'building');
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
      case Task.Restock: {
        c.releasePickup(t, this.reserved[i]);
        const it = c.itemType[t] as Item;
        const got = it ? c.take(t, this.reserved[i]) : 0;
        this.reserved[i] = 0;
        this.task[i] = Task.None;
        if (!got) {
          this.rest(i, 0.5);
          return;
        }
        this.carryItem[i] = it;
        this.carryAmt[i] = got;
        const b = c.buildingById(this.taskSite[i]);
        const dest = b ? c.findShelf(b, it) : -1;
        if (dest < 0) {
          this.continueCarry(i);
          return;
        }
        const n = Math.min(got, c.spaceFor(dest, it));
        c.reserveDrop(dest, it, n);
        this.reserved[i] = n;
        this.taskTile[i] = dest;
        this.task[i] = Task.Store;
        this.request(i, dest, Goal.Work);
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
      case Task.HerdCut: {
        this.activity[i] = Activity.Working;
        this.timer[i] = 12 * this.rng.range(0.85, 1.15) / this.skill(i, 'herding');
        return;
      }
      case Task.HerdCollect: {
        this.faceTile(i, this.penTrough(i));
        this.activity[i] = Activity.Working;
        this.timer[i] = 6;
        return;
      }
      case Task.HerdFetch: {
        const want = this.reserved[i];
        c.releasePickup(t, want);
        this.reserved[i] = 0;
        const got = c.itemType[t] === this.carryItem[i] ? c.take(t, want) : 0;
        const b = c.buildingById(this.taskSite[i]);
        if (!got || !b?.pen) {
          if (got) {
            this.carryAmt[i] = got;
            this.task[i] = Task.None;
          } else this.abandon(i);
          this.rest(i, 0.5);
          return;
        }
        this.carryAmt[i] = got;
        this.task[i] = Task.HerdFeed;
        this.request(i, this.approach(this.penTrough(i)), Goal.Work);
        return;
      }
      case Task.HerdFeed: {
        const b = c.buildingById(this.taskSite[i]);
        this.task[i] = Task.None;
        if (b?.pen) {
          b.pen.feed = Math.min(TROUGH_CAP, b.pen.feed + this.carryAmt[i]);
          this.carryAmt[i] = 0;
          this.carryItem[i] = Item.None;
        }
        this.faceTile(i, this.penTrough(i));
        this.rest(i, 1);
        return;
      }
      case Task.HerdCatch:
      case Task.HerdSlaughter: {
        const a = this.animals;
        const id = this.taskAnimal[i];
        const wild = this.task[i] === Task.HerdCatch;
        if (!a || id < 0 || !a.alive[id] || a.state[id] !== (wild ? AnimalState.Wild : AnimalState.Penned)) {
          this.abandon(i);
          return;
        }
        if (!this.reachAnimal(i, id)) return;
        a.state[id] = AnimalState.Held;
        a.leader[id] = i;
        this.dir[i] = dirOf(a.x[id] - this.x[i], a.y[id] - this.y[i]);
        this.activity[i] = Activity.Working;
        this.timer[i] = (wild ? 7 : 12) / this.skill(i, 'herding');
        return;
      }
      case Task.HerdLead: {
        const a = this.animals;
        const id = this.taskAnimal[i];
        const b = c.buildingById(this.taskSite[i]);
        if (a && id >= 0 && a.alive[id] && b?.pen && a.leader[id] === i) a.release(id, b);
        else this.releaseAnimal(i);
        this.taskAnimal[i] = -1;
        this.task[i] = Task.None;
        this.rest(i, 1);
        return;
      }
      case Task.Trade:
      case Task.CraftWork:
      case Task.CraftCollect:
      case Task.CraftStock: {
        const b = c.buildingById(this.taskSite[i]);
        if (!b?.shop) {
          this.task[i] = Task.None;
          this.rest(i, 1);
          return;
        }
        this.faceTile(i, this.shopBench(i, b));
        const shop = b.shop;
        if (this.task[i] === Task.Trade) {
          this.activity[i] = Activity.Working;
          this.timer[i] = 40;
          return;
        }
        if (shop.recipe === MARKET_RECIPE) {
          const st = b.stalls[this.craftJob[i]];
          if (this.task[i] === Task.CraftStock) {
            if (st && st.item === this.carryItem[i]) st.stock += this.carryAmt[i];
            else if (this.carryAmt[i]) {
              c.drop(this.tileOf(i), this.carryItem[i], this.carryAmt[i]);
            }
            this.carryAmt[i] = 0;
            this.carryItem[i] = Item.None;
            this.task[i] = Task.None;
            this.rest(i, 0.5);
            return;
          }
          if (this.task[i] === Task.CraftCollect) {
            const n = st ? Math.min(Math.floor(st.stock), CARRY * 2) : 0;
            this.task[i] = Task.None;
            if (st && n > 0) {
              st.stock -= n;
              this.carryItem[i] = st.item;
              this.carryAmt[i] = n;
              if (this.continueCarry(i)) return;
            }
            this.rest(i, 0.5);
            return;
          }
          // Mind the stall: call out the wares, chat with customers.
          if (st) this.faceTile(i, b.shop.stations[this.craftJob[i]].y * this.map.width + b.shop.stations[this.craftJob[i]].x);
          this.activity[i] = Activity.Working;
          this.timer[i] = 30 * this.rng.range(0.8, 1.2);
          return;
        }
        if (this.task[i] === Task.CraftStock) {
          if (shop.recipe === -2 || shop.recipe === EATERY_RECIPE || shop.recipe === TAVERN_RECIPE) shop.stock[this.carryItem[i]] += this.carryAmt[i];
          else shop.input += this.carryAmt[i];
          this.carryAmt[i] = 0;
          this.carryItem[i] = Item.None;
          this.task[i] = Task.None;
          this.rest(i, 0.5);
          return;
        }
        if (b.kind === 'training') {
          // Swords on the dummies, arrows at the butts: picking up better arms on the way in.
          this.military?.equip(i);
          this.drilling[i] = 1;
          const st = b.shop.stations.reduce((a, q) => (Math.abs(q.standX - this.x[i]) + Math.abs(q.standY - this.y[i]) < Math.abs(a.standX - this.x[i]) + Math.abs(a.standY - this.y[i]) ? q : a), b.shop.stations[0]);
          if (st) this.faceTile(i, st.y * this.map.width + st.x);
          this.activity[i] = Activity.Working;
          this.timer[i] = DRILL_SECONDS * this.rng.range(0.9, 1.1);
          return;
        }
        if (b.kind === 'bath') {
          this.activity[i] = Activity.Working;
          this.timer[i] = 20 * this.rng.range(0.9, 1.2);
          return;
        }
        if (isHallKind(b.kind) || b.kind === 'hospital') {
          if (b.hearth) this.faceTile(i, b.hearth.y * this.map.width + b.hearth.x);
          this.activity[i] = Activity.Working;
          this.timer[i] = (b.kind === 'eatery' ? 12 : 20) * this.rng.range(0.9, 1.2);
          return;
        }
        if (isStudyKind(b.kind)) {
          // Reading and copying at the desk, or experiments at the bench.
          this.activity[i] = Activity.Working;
          this.timer[i] = (STUDY_SECONDS * this.rng.range(0.9, 1.1)) / (this.skill(i, 'study') * (0.9 + 0.25 * roomQuality(b)));
          return;
        }
        if (shop.recipe === -2) {
          if (this.task[i] === Task.CraftCollect) {
            let best = 0;
            for (let it = 1; it < shop.made.length; it++) if (shop.made[it] > shop.made[best]) best = it;
            const n = Math.min(Math.floor(shop.made[best]), CARRY * 2);
            shop.made[best] -= n;
            this.task[i] = Task.None;
            if (n > 0) {
              this.carryItem[i] = best;
              this.carryAmt[i] = n;
              if (this.continueCarry(i)) return;
            }
            this.rest(i, 0.5);
            return;
          }
          const k = this.craftJob[i];
          const cr = k >= 0 ? CRAFTS[k] : null;
          if (!cr || shop.queue[k] <= 0 || !Object.entries(cr.inputs).every(([it, n]) => shop.stock[Number(it)] >= (n as number))) {
            this.craftJob[i] = -1;
            this.task[i] = Task.None;
            this.rest(i, 1);
            return;
          }
          // The materials go into the piece now, and it comes off the queue.
          for (const [it, n] of Object.entries(cr.inputs)) shop.stock[Number(it)] -= n as number;
          shop.queue[k]--;
          this.activity[i] = Activity.Working;
          this.timer[i] = (cr.seconds * this.rng.range(0.9, 1.1)) / (this.skill(i, 'crafting') * (0.9 + 0.25 * roomQuality(b)));
          return;
        }
        const rec = RECIPES[shop.recipe];
        if (this.task[i] === Task.CraftCollect) {
          const n = Math.min(Math.floor(shop.output), CARRY * 2);
          shop.output -= n;
          this.task[i] = Task.None;
          if (n > 0) {
            this.carryItem[i] = rec.output;
            this.carryAmt[i] = n;
            if (this.continueCarry(i)) return;
          }
          this.rest(i, 0.5);
          return;
        }
        // Craft: the materials go into the batch now.
        if (shop.input < rec.inAmt) {
          this.task[i] = Task.None;
          this.rest(i, 1);
          return;
        }
        shop.input -= rec.inAmt;
        this.activity[i] = Activity.Working;
        this.timer[i] = (rec.seconds * this.rng.range(0.9, 1.1)) / (this.skill(i, 'crafting') * (0.9 + 0.25 * roomQuality(b)));
        return;
      }
      case Task.FetchBody: {
        const body = c.bodies.find((q) => q.carrier === i);
        const b = body ? c.buildingById(body.grave) : undefined;
        const st = b?.shop?.stations[body!.plot];
        if (!body || !st) {
          this.releaseBody(i);
          this.task[i] = Task.None;
          this.rest(i, 0.5);
          return;
        }
        // Lift them, and carry them to their plot.
        this.bodyHeld[i] = body.id;
        this.task[i] = Task.Bury;
        this.request(i, st.standY * this.map.width + st.standX, Goal.Work);
        return;
      }
      case Task.Bury: {
        const body = c.bodies.find((q) => q.carrier === i);
        const b = body ? c.buildingById(body.grave) : undefined;
        const st = b?.shop?.stations[body!.plot];
        if (!body || !st) {
          this.releaseBody(i);
          this.task[i] = Task.None;
          this.rest(i, 0.5);
          return;
        }
        this.faceTile(i, st.y * this.map.width + st.x);
        this.activity[i] = Activity.Working;
        this.timer[i] = 18 * this.rng.range(0.85, 1.2) / this.skill(i, 'building');
        return;
      }
      case Task.CraftFetch: {
        const want = this.reserved[i];
        c.releasePickup(t, want);
        this.reserved[i] = 0;
        const got = c.itemType[t] === this.carryItem[i] ? c.take(t, want) : 0;
        const b = c.buildingById(this.taskSite[i]);
        if (!got || !b?.shop) {
          if (got) {
            this.carryAmt[i] = got;
            this.task[i] = Task.None;
          } else this.abandon(i);
          this.rest(i, 0.5);
          return;
        }
        this.carryAmt[i] = got;
        this.task[i] = Task.CraftStock;
        this.request(i, this.shopStand(i, b), Goal.Work);
        return;
      }
      default:
        this.rest(i, 1);
    }
  }

  /** The trough tile of the pen this herder works. */
  private penTrough(i: number): number {
    const b = this.colony.buildingById(this.taskSite[i]);
    if (!b?.pen) return this.tileOf(i);
    return b.pen.trough.y * this.map.width + b.pen.trough.x;
  }

  private finishWork(i: number): void {
    const c = this.colony;
    const t = this.taskTile[i];
    if (this.task[i] === Task.Bury) {
      const body = c.bodies.find((q) => q.carrier === i);
      const b = body ? c.buildingById(body.grave) : undefined;
      if (body && b?.graves && b.graves[body.plot] === null) {
        b.graves[body.plot] = body.name;
        c.bodies.splice(c.bodies.indexOf(body), 1);
        c.buried++;
      } else if (body) this.releaseBody(i);
      this.bodyHeld[i] = 0;
      this.task[i] = Task.None;
      this.rest(i, 1);
      return;
    }
    if (this.task[i] === Task.HerdCut) {
      c.claimedBy[t] = -1;
      const b = c.buildingById(this.taskSite[i]);
      if (!b?.pen) {
        this.task[i] = Task.None;
        this.rest(i, 0.5);
        return;
      }
      // An armful of hay, straight to the trough.
      this.carryItem[i] = Item.Fodder;
      this.carryAmt[i] = 4;
      this.task[i] = Task.HerdFeed;
      this.request(i, this.approach(this.penTrough(i)), Goal.Work);
      return;
    }
    if (this.task[i] === Task.Pave) {
      c.claimedBy[t] = -1;
      this.task[i] = Task.None;
      if (c.pave(t)) {
        this.finder.cost[t] = tileCost(this.map.ground[t], this.map.feature[t]);
        this.events.onLandChanged?.(t);
      }
      this.rest(i, 0.3);
      return;
    }
    if (this.task[i] === Task.Build) {
      const s = c.siteById(this.taskSite[i]);
      this.task[i] = Task.None;
      if (s) {
        s.work += BUILD_STINT * this.skill(i, 'building');
        if (s.work >= s.workNeeded) this.completeSite(s);
      }
      this.rest(i, 0.5);
      return;
    }
    if (this.task[i] === Task.CraftWork || this.task[i] === Task.Trade) {
      const b = c.buildingById(this.taskSite[i]);
      if (this.task[i] === Task.CraftWork && b?.shop && b.shop.recipe >= 0) b.shop.output += RECIPES[b.shop.recipe].outAmt;
      else if (this.task[i] === Task.CraftWork && b?.kind === 'eatery' && b.shop) this.cook(b);
      else if (this.task[i] === Task.CraftWork && b?.shop && b.shop.recipe === -2 && this.craftJob[i] >= 0) {
        const cr = CRAFTS[this.craftJob[i]];
        b.shop.made[cr.output] += cr.outAmt;
        this.craftJob[i] = -1;
      }
      this.drilling[i] = 0;
      if (this.task[i] === Task.CraftWork && b?.kind === 'training') this.drill[i] = Math.min(1, this.drill[i] + DRILL_GAIN * c.research.skill('drill') * (0.6 + 0.4 * STRENGTH[this.raceId(i)]));
      else if (this.task[i] === Task.CraftWork && b && isStudyKind(b.kind)) c.research.add(STUDY_POINTS * (b.kind === 'lab' ? 2 : 1));
      this.task[i] = Task.None;
      this.rest(i, 0.5);
      return;
    }
    if (this.task[i] >= Task.HerdCollect && this.task[i] <= Task.HerdSlaughter) {
      this.finishHerd(i);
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

  /** An open patch of grass near a pen, outside it, for cutting hay. */
  private grassNear(b: Building): number {
    const c = this.colony;
    const W = this.map.width;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    for (let k = 0; k < 40; k++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = Math.max(b.w, b.h) / 2 + this.rng.range(2, 14);
      const x = Math.floor(cx + Math.cos(a) * r);
      const y = Math.floor(cy + Math.sin(a) * r);
      if (x < 1 || y < 1 || x >= W - 1 || y >= this.map.height - 1) continue;
      const t = y * W + x;
      const g = this.map.ground[t];
      if (g !== Ground.Grass && g !== Ground.Meadow && g !== Ground.Tundra) continue;
      if (this.map.feature[t] || c.buildingAt[t] >= 0 || c.siteAt[t] >= 0 || c.zoneAt[t] >= 0 || c.stockpileAt[t] >= 0 || c.claimedBy[t] >= 0 || !this.finder.walkable(t)) continue;
      return t;
    }
    return -1;
  }

  private finishHerd(i: number): void {
    const c = this.colony;
    const a = this.animals;
    const b = c.buildingById(this.taskSite[i]);
    const task = this.task[i];
    this.task[i] = Task.None;
    if (task === Task.HerdCollect) {
      if (b?.pen) {
        const spec = SPECIES[b.pen.species];
        const n = Math.min(Math.floor(b.pen.products), CARRY * 2);
        b.pen.products -= n;
        if (n > 0 && spec.product !== Item.None) {
          this.carryItem[i] = spec.product;
          this.carryAmt[i] = n;
          if (this.continueCarry(i)) return;
        }
      }
      this.rest(i, 0.5);
      return;
    }
    const id = this.taskAnimal[i];
    if (!a || id < 0 || !a.alive[id] || a.leader[id] !== i) {
      this.releaseAnimal(i);
      this.rest(i, 1);
      return;
    }
    if (task === Task.HerdCatch) {
      if (b?.pen && this.rng.chance(Math.min(0.95, 0.7 * this.skill(i, 'herding')))) {
        // Roped: lead it home.
        a.state[id] = AnimalState.Led;
        this.task[i] = Task.HerdLead;
        this.taskSite[i] = b.id;
        this.request(i, this.approach(this.penTrough(i)), Goal.Work);
        return;
      }
      // It slipped the rope and bolted.
      a.state[id] = AnimalState.Wild;
      a.leader[id] = -1;
      a.claimed[id] = -1;
      a.flee(id, this.x[i], this.y[i]);
      this.taskAnimal[i] = -1;
      this.rest(i, 2);
      return;
    }
    if (task === Task.HerdSlaughter) {
      const spec = SPECIES[a.species[id]];
      const meat = Math.max(1, Math.round(a.isAdult(id) ? spec.meat : spec.meat / 3));
      const t = Math.floor(a.y[id]) * this.map.width + Math.floor(a.x[id]);
      a.kill(id);
      this.taskAnimal[i] = -1;
      const carry = Math.min(meat, CARRY * 2);
      if (meat > carry) c.drop(t, Item.Meat, meat - carry);
      // The hide is left for the haulers, for the tannery.
      if (spec.meat >= 6) c.drop(t, Item.Hide, a.isAdult(id) ? Math.max(1, Math.round(spec.meat / 6)) : 1);
      this.carryItem[i] = Item.Meat;
      this.carryAmt[i] = carry;
      if (!this.continueCarry(i)) this.rest(i, 0.5);
      return;
    }
    this.releaseAnimal(i);
    this.rest(i, 1);
  }

  completeSite(s: Site): void {
    if (s.upgrade) {
      this.colony.finishUpgrade(s);
      this.events.onUpgraded?.(s);
      return;
    }
    const b = this.colony.complete(s);
    const W = this.map.width;
    if (b.plan) {
      // Walls all round; people pass only through the doors. Machines and the hearth block the way.
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) this.finder.room[y * W + x] = b.id;
      for (const d of b.doors) this.finder.door[d.y * W + d.x] = 1;
      for (const st of b.plan.stations) this.finder.cost[st.y * W + st.x] = 0;
      if (b.hearth) this.finder.cost[b.hearth.y * W + b.hearth.x] = 0;
    }
    if (b.pen) {
      // The fence walls the pen in; the gate is the way through. The trough stands in the way.
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) this.finder.room[y * W + x] = b.id;
      this.finder.door[b.pen.gate.y * W + b.pen.gate.x] = 1;
      this.finder.cost[b.pen.trough.y * W + b.pen.trough.x] = 0;
    }
    // A well's shaft is in the way: people draw water from beside it.
    if (isWaterKind(b.kind) || (isDecorKind(b.kind) && DECOR[b.kind].blocks)) this.finder.cost[b.y * W + b.x] = 0;
    // Give the new beds to people who have none.
    this.assignBeds();
    this.events.onBuilt?.(s);
  }

  /** Drops the current job step, releasing anything it had claimed. */
  private abandon(i: number): void {
    const c = this.colony;
    const t = this.taskTile[i];
    this.releaseBody(i);
    if (t >= 0 && c.claimedBy[t] === i) c.claimedBy[t] = -1;
    this.releaseReservation(i);
    this.releaseAnimal(i);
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
        if ((this.task[i] === Task.HerdFetch || this.task[i] === Task.CraftFetch) && !this.carryAmt[i]) this.carryItem[i] = Item.None;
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
    if (t === -2) {
      // A meal bought at a stall: already paid for and filling.
      this.taskTile[i] = -1;
      return;
    }
    if (t === -3) {
      // A hot meal at the eatery: more filling than cold food from the stores.
      this.hunger[i] = Math.max(0, this.hunger[i] - MEAL * 1.15);
      this.hotMealDay[i] = c.today;
      this.marketMeal[i] = 0;
      this.ateItem(i, this.shopItem[i]);
      this.shopItem[i] = 0;
      this.leaveHall(i);
      this.taskTile[i] = -1;
      return;
    }
    this.marketMeal[i] = 0;
    let ate = false;
    if (t >= 0 && isFood(c.itemType[t])) {
      const it = c.itemType[t];
      if (c.take(t, 1)) {
        ate = true;
        this.ateItem(i, it);
      }
    } else if (this.freeFood) ate = true;
    else {
      const other = c.findFood(this.x[i], this.y[i]);
      const it = other >= 0 ? c.itemType[other] : 0;
      if (other >= 0 && c.take(other, 1)) {
        ate = true;
        this.ateItem(i, it);
      }
    }
    if (ate) this.hunger[i] = Math.max(0, this.hunger[i] - MEAL);
    this.taskTile[i] = -1;
  }

  // ---------- movement ----------

  request(i: number, target: number, goal: Goal): void {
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
      const speed = (WALK_SPEED / Math.max(0.65, this.finder.cost[here] || 1)) * (this.carryAmt[i] ? CARRY_SLOWDOWN : 1);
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
    if (goal === Goal.Drink) {
      this.activity[i] = Activity.Drinking;
      this.timer[i] = DRINK_TIME * this.rng.range(0.8, 1.3);
      this.faceTile(i, this.taskTile[i]);
      this.taskTile[i] = -1;
      return;
    }
    if (goal === Goal.Wash) {
      this.startWash(i);
      return;
    }
    if (goal === Goal.Dine) {
      this.arriveDine(i);
      return;
    }
    if (goal === Goal.Ward) {
      this.arriveWard(i);
      return;
    }
    if (goal === Goal.Shop) {
      this.activity[i] = Activity.Shopping;
      this.timer[i] = SHOP_TIME * this.rng.range(0.7, 1.3);
      const b = this.colony.buildingById(this.shopAt[i]);
      const st = b?.shop?.stations[this.shopStall[i]];
      if (st) this.faceTile(i, st.standY * this.map.width + st.standX);
      return;
    }
    if (goal === Goal.Order) {
      this.orderHook?.arrive(i);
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

  /** Is this person's current work the dirty kind: fields, quarries, forges, building, herding? */
  private dirtyWork(i: number): boolean {
    const t = this.task[i];
    if (t === Task.Farm || t === Task.Harvest || t === Task.Build || t === Task.Clear || t === Task.Pave || t === Task.HerdCut || (t >= Task.HerdCollect && t <= Task.HerdSlaughter)) return true;
    if (t === Task.CraftWork) {
      const b = this.colony.buildingById(this.taskSite[i]);
      return b?.kind === 'smithy' || b?.kind === 'tannery' || b?.kind === 'kiln' || b?.kind === 'training';
    }
    return false;
  }

  /** Sets off to wash. Returns false if there is nowhere to. */
  private planWash(i: number): boolean {
    const c = this.colony;
    const bath = c.findBath(this.x[i], this.y[i]);
    if (bath?.shop) {
      // A tub of its own: the stations are the tubs; bathers lie in them.
      const st = bath.shop.stations[bath.shop.users % bath.shop.stations.length];
      bath.shop.users++;
      this.washSite[i] = bath.id;
      this.task[i] = Task.None;
      this.taskTile[i] = st.y * this.map.width + st.x;
      this.request(i, st.standY * this.map.width + st.standX, Goal.Wash);
      return true;
    }
    // A quick wash at the well or the water's edge, when grubby enough to bother.
    if (this.hygiene[i] > WASH_AT - 0.1) return false;
    const w = c.findWater(this.x[i], this.y[i]);
    if (!w) return false;
    this.washSite[i] = -1;
    this.wellWater[i] = w.well ? 1 : 0;
    this.taskTile[i] = w.tile;
    this.task[i] = Task.None;
    this.request(i, this.approach(w.tile), Goal.Wash);
    return true;
  }

  private startWash(i: number): void {
    this.activity[i] = Activity.Bathing;
    const b = this.washSite[i] >= 0 ? this.colony.buildingById(this.washSite[i]) : undefined;
    if (b?.shop) {
      // Lean back into the tub.
      const t = this.taskTile[i];
      const W = this.map.width;
      const tx = (t % W) + 0.5;
      const ty = Math.floor(t / W) + 0.5;
      // Remember where they stepped in from: they climb back out there.
      const from = this.tileOf(i);
      this.faceTile(i, t);
      // Head back against the rim away from the wall.
      this.dir[i] = (this.dir[i] + 4) % 8;
      this.x[i] = tx;
      this.y[i] = ty;
      this.taskTile[i] = from;
      this.timer[i] = BATH_TIME * this.rng.range(0.85, 1.2);
      return;
    }
    this.washSite[i] = -1;
    this.faceTile(i, this.taskTile[i]);
    this.timer[i] = WASH_TIME * this.rng.range(0.8, 1.3);
    this.taskTile[i] = -1;
  }

  private finishWash(i: number): void {
    const b = this.washSite[i] >= 0 ? this.colony.buildingById(this.washSite[i]) : undefined;
    let kind: number;
    if (b?.shop) {
      // A hot bath if the attendants have kept the fire going.
      if (b.shop.input >= BATH_FUEL) {
        b.shop.input -= BATH_FUEL;
        kind = 3;
      } else kind = 4;
      b.shop.users = Math.max(0, b.shop.users - 1);
      const W = this.map.width;
      if (this.taskTile[i] >= 0) {
        this.x[i] = (this.taskTile[i] % W) + 0.5;
        this.y[i] = Math.floor(this.taskTile[i] / W) + 0.5;
      }
      this.taskTile[i] = -1;
    } else kind = this.wellWater[i] ? 2 : 1;
    this.washKind[i] = kind;
    this.hygiene[i] = Math.max(this.hygiene[i], WASHED[kind]);
    this.washSite[i] = -1;
    this.rest(i, this.rng.range(1, 3));
  }

  /** After stalls are added to or taken from a market: free the old stall tiles, block the new ones, and send stallholders back to choose again. */
  restalled(b: Building, old: { x: number; y: number }[]): void {
    const W = this.map.width;
    for (const st of old) this.finder.cost[st.y * W + st.x] = tileCost(this.map.ground[st.y * W + st.x], this.map.feature[st.y * W + st.x]);
    for (const st of b.plan?.stations ?? []) this.finder.cost[st.y * W + st.x] = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      if (this.taskSite[i] === b.id && this.activity[i] !== Activity.Sleeping) this.abandon(i);
      if (this.shopAt[i] === b.id && this.activity[i] !== Activity.Shopping) {
        this.shopAt[i] = -1;
        this.abandon(i);
      }
    }
  }

  /** Heads for an open market stall: one selling food when hungry, else any other good. */
  private planShopping(i: number, food: boolean): boolean {
    const c = this.colony;
    if (!c.markets().length) return false;
    const awake = (w: number): boolean => !!this.alive[w] && this.activity[w] !== Activity.Sleeping && this.job[w] >= 0;
    const want = (st: { item: number; mode: number; stock: number }): boolean => st.mode === 0 && st.stock >= 1 && (food ? isFood(st.item) : !isFood(st.item));
    const hit = c.findStall(this.x[i], this.y[i], want, awake, food ? MARKET_MEAL_RANGE : 70);
    if (!hit) return false;
    this.releaseReservation(i);
    this.shopAt[i] = hit.b.id;
    this.shopStall[i] = hit.k;
    this.task[i] = Task.None;
    this.request(i, c.stallFront(hit.b, hit.k), Goal.Shop);
    return true;
  }

  /** Pays for one of the stall's goods: food is eaten there and then; anything else is taken home. */
  private finishShopping(i: number): void {
    const c = this.colony;
    const b = c.buildingById(this.shopAt[i]);
    const st = b?.stalls[this.shopStall[i]];
    this.shopAt[i] = -1;
    this.shopStall[i] = -1;
    if (!b || !st || !st.item || st.mode !== 0 || st.stock < 1) {
      this.rest(i, 1);
      return;
    }
    st.stock -= 1;
    c.coin += c.stallPrice(st.item);
    c.marketTakings += c.stallPrice(st.item);
    if (isFood(st.item)) {
      this.hunger[i] = Math.max(0, this.hunger[i] - MEAL);
      this.marketMeal[i] = 1;
      this.ateItem(i, st.item);
      // Sit and eat it.
      this.activity[i] = Activity.Eating;
      this.taskTile[i] = -2;
      this.timer[i] = EAT_TIME * this.rng.range(0.6, 0.9);
      return;
    }
    this.shopDay[i] = c.today;
    this.shopItem[i] = st.item;
    this.rest(i, this.rng.range(2, 5));
  }

  /** Recounts who is using each bathhouse (anyone who changed plans on the way no longer counts). */
  private countBathers(): void {
    const baths = this.colony.buildings.filter((b) => b.kind === 'bath' && b.shop);
    if (!baths.length) return;
    const n = new Map<number, number>();
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.washSite[i] < 0) continue;
      if (this.goal[i] === Goal.Wash || this.activity[i] === Activity.Bathing || this.activity[i] === Activity.WaitingForPath) n.set(this.washSite[i], (n.get(this.washSite[i]) ?? 0) + 1);
      else this.washSite[i] = -1;
    }
    for (const b of baths) b.shop!.users = n.get(b.id) ?? 0;
  }

  /** Recounts who is at or heading to each eatery and tavern. */
  private countDiners(): void {
    const halls = this.colony.buildings.filter((b) => isHallKind(b.kind) && b.shop);
    const n = new Map<number, number>();
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.hallAt[i] < 0) continue;
      const a = this.activity[i];
      if (this.goal[i] === Goal.Dine || a === Activity.WaitingForPath || a === Activity.Socializing || (a === Activity.Eating && this.taskTile[i] === -3)) n.set(this.hallAt[i], (n.get(this.hallAt[i]) ?? 0) + 1);
      else this.hallAt[i] = -1;
    }
    for (const b of halls) b.shop!.users = n.get(b.id) ?? 0;
    // Hospital beds, and the dead whose bearers have gone off to do something else.
    const wards = this.colony.buildings.filter((b) => b.kind === 'hospital' && b.shop);
    const w = new Map<number, number>();
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i] || this.wardAt[i] < 0) continue;
      if (this.goal[i] === Goal.Ward || this.activity[i] === Activity.WaitingForPath || this.activity[i] === Activity.Sleeping) w.set(this.wardAt[i], (w.get(this.wardAt[i]) ?? 0) + 1);
      else {
        this.wardAt[i] = -1;
        this.shopStall[i] = -1;
      }
    }
    for (const b of wards) b.shop!.users = w.get(b.id) ?? 0;
    for (const q of this.colony.bodies) {
      const k = q.carrier;
      if (k >= 0 && (!this.alive[k] || (this.task[k] !== Task.FetchBody && this.task[k] !== Task.Bury))) {
        q.carrier = -1;
        q.grave = -1;
        q.plot = -1;
      }
    }
  }

  rest(i: number, seconds: number): void {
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

  /** Someone dies: what they held is dropped, their bed and job freed. */
  /** Drops what they were doing (a task, a claim, reserved goods), keeping what they carry. */
  dropTask(i: number): void {
    this.refundCraft(i);
    this.drilling[i] = 0;
    const t = this.taskTile[i];
    if (t >= 0 && this.colony.claimedBy[t] === i) this.colony.claimedBy[t] = -1;
    this.releaseReservation(i);
    this.releaseAnimal(i);
    this.task[i] = Task.None;
    this.taskTile[i] = -1;
    this.paths[i] = null;
    this.fightTarget[i] = -1;
  }

  /** A piece left half-made goes back on the queue, its materials back on the bench. */
  private refundCraft(i: number): void {
    const k = this.craftJob[i];
    this.craftJob[i] = -1;
    if (k < 0 || this.task[i] !== Task.CraftWork || this.activity[i] !== Activity.Working) return;
    const b = this.colony.buildingById(this.taskSite[i]);
    if (!b?.shop || b.shop.recipe !== -2) return;
    for (const [it, n] of Object.entries(CRAFTS[k].inputs)) b.shop.stock[Number(it)] += n as number;
    b.shop.queue[k]++;
  }

  /** Puts down what they carry where they stand. */
  dropCarried(i: number): void {
    if (this.carryAmt[i]) this.colony.drop(this.tileOf(i), this.carryItem[i], this.carryAmt[i]);
    this.carryAmt[i] = 0;
    this.carryItem[i] = Item.None;
  }

  kill(i: number, cause: string, left = false): void {
    if (!this.alive[i]) return;
    const c = this.colony;
    this.releaseBody(i);
    if (this.wardAt[i] >= 0) this.leaveWard(i, false);
    if (this.hallAt[i] >= 0) this.leaveHall(i);
    // The dead lie where they fell until someone buries them; those who leave just go.
    if (!left) c.addBody(this.x[i], this.y[i], personName(RACE_IDS[this.race[i]], this.seed[i]));
    this.refundCraft(i);
    this.releaseReservation(i);
    this.releaseAnimal(i);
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
    this.fightTarget[i] = -1;
    this.sick[i] = 0;
    this.house[i] = -1;
    this.crime[i] = 0;
    this.orderTarget[i] = -1;
    this.aliveCount--;
    this.free.push(i);
    this.events.onDeath?.(i, cause, left);
  }
}

/** One of 8 directions (0 = east, clockwise on screen) from a movement vector. */
export function dirOf(dx: number, dy: number): number {
  return ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
}
