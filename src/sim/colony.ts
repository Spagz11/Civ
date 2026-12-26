import { Research } from './research';
import type { TileMap } from '../world/mapgen';
import { Feature, Ground, isRoad, isTree } from '../world/terrain';
import { DECAY, DECAY_LOOSE, DECAY_SHELF, FOODS, ITEM_COUNT, ITEM_NAMES, ITEM_VALUE, Item, TILE_CAPACITY, isFood, perishable } from './items';
import { type Door, MACHINE_NAMES, MAX_DOORS, type RoomPlan, defaultDoor, doorProblem, furnishable, inside, maxMachines, outside, planRoom, wallOf } from './rooms';
import { DAY_SECONDS, Season } from './time';

export type ZoneKind = 'logging' | 'gathering' | 'quarry' | 'farm' | 'fishing';
export type SiteKind = 'house' | 'torch' | 'well' | 'pen' | 'trade' | 'brewery' | 'weaver' | 'watch' | 'jail' | 'store' | 'library' | 'lab' | 'carpenter' | 'tannery' | 'smithy' | 'kiln' | 'barracks' | 'training' | 'bath' | 'market' | 'eatery' | 'tavern' | 'grave' | 'hospital' | 'flowers' | 'statue' | 'fountain';
/** Buildings with workers inside: workshops and the trading post. */
export const SHOP_KINDS: readonly SiteKind[] = ['trade', 'brewery', 'weaver', 'watch', 'jail', 'library', 'lab', 'carpenter', 'tannery', 'smithy', 'kiln', 'barracks', 'training', 'bath', 'market', 'eatery', 'tavern', 'grave', 'hospital'];
/** Workshops that make what the player queues up, from a list. */
export type QueueKind = 'carpenter' | 'tannery' | 'smithy' | 'kiln';
export const QUEUE_KINDS: readonly QueueKind[] = ['carpenter', 'tannery', 'smithy', 'kiln'];
export const isQueueKind = (k: string): k is QueueKind => (QUEUE_KINDS as readonly string[]).includes(k);
/** One-tile structures with no walls or door: torches, wells and decorations. */
export const isPropKind = (k: string): boolean => k === 'torch' || k === 'well' || isDecorKind(k);
/** Things built to make a street pleasant to live on. */
export type DecorKind = 'flowers' | 'statue' | 'fountain';
export const isDecorKind = (k: string): k is DecorKind => k === 'flowers' || k === 'statue' || k === 'fountain';
/** How much each decoration brightens the homes around it, and how far it reaches (tiles). */
export const DECOR: Record<DecorKind, { beauty: number; range: number; blocks: boolean }> = {
  flowers: { beauty: 1, range: 6, blocks: false },
  statue: { beauty: 2.5, range: 9, blocks: true },
  fountain: { beauty: 3, range: 10, blocks: true },
};
/** People draw water from wells and fountains. */
export const isWaterKind = (k: string): boolean => k === 'well' || k === 'fountain';
/** Where scholars make knowledge. */
export const isStudyKind = (k: string): boolean => k === 'library' || k === 'lab';
export const isShopKind = (k: string): boolean => (SHOP_KINDS as readonly string[]).includes(k);
/** Buildings with walls, a door, and a plan that can be stretched and turned. */
export const isRoomKind = (k: string): boolean => k === 'house' || k === 'pen' || k === 'store' || isShopKind(k);
/** Walled rooms with doors (everything but pens and torches). */
export const isWalledKind = (k: string): boolean => k === 'house' || k === 'store' || isShopKind(k);

/** Which wall the door is in: 0 bottom, 1 left, 2 top, 3 right. */
export type Rotation = 0 | 1 | 2 | 3;
/** A bed's head points at a wall: 0 up, 1 right, 2 down, 3 left. */
export type Facing = 0 | 1 | 2 | 3;

export const GROW_DAYS = 16; // days for wheat to ripen on average soil

/** What a farm can grow. Clover feeds animals and gives the soil back what grain takes. */
export interface CropSpec {
  name: string;
  item: Item;
  days: number;
  /** Harvest per tile: base + perFertility x the land's fertility (0..1), times soil health. */
  base: number;
  perFertility: number;
  /** Soil health taken by each harvest (negative gives it back). */
  drain: number;
  note: string;
}
export const CROPS: CropSpec[] = [
  { name: 'Wheat', item: Item.Grain, days: GROW_DAYS, base: 4, perFertility: 8, drain: 0.1, note: 'Grain keeps well; feeds people and animals' },
  { name: 'Vegetables', item: Item.Vegetables, days: 12, base: 3, perFertility: 7, drain: 0.14, note: 'Quick to grow, hard on the soil' },
  { name: 'Clover', item: Item.Fodder, days: 9, base: 5, perFertility: 6, drain: -0.15, note: 'Fodder for animals; restores the soil' },
];
const FARMABLE = new Set<number>([Ground.Grass, Ground.Meadow, Ground.Dirt, Ground.Clay, Ground.ForestFloor, Ground.Tundra]);
export const isFarmable = (g: number): boolean => FARMABLE.has(g);
export type FarmWork = 'clear' | 'till' | 'plant' | 'tend' | 'harvest' | 'cull';
const hashTile = (i: number): number => (((i * 2654435761) >>> 0) % 1000) / 1000;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A work area: people assigned to it harvest what grows or lies inside. */
export interface Zone extends Rect {
  id: number;
  kind: ZoneKind;
  /** How many workers the player wants here. */
  wanted: number;
  /** Ids of the people working here. */
  workers: number[];
  /** Farms: which crop to sow (index into CROPS). */
  crop: number;
}

export interface Stockpile extends Rect {
  id: number;
  /** Set for a storehouse's shelves: the building's id. Only shelf tiles store. */
  shelf?: number;
}

/** A building being built: clear the ground, bring materials, then build. */
export interface Site extends Rect {
  id: number;
  kind: SiteKind;
  need: Partial<Record<Item, number>>;
  delivered: Partial<Record<Item, number>>;
  incoming: Partial<Record<Item, number>>;
  rot: Rotation;
  work: number; // worker-seconds done
  workNeeded: number;
  clearTotal: number; // features that had to be cleared at the start
  /** Pens: the animal chosen when it was planned. */
  species?: number;
  /** Where the doors go (walled rooms). */
  doors: Door[];
  /** Machines, cells or counters the player placed; null leaves it to the plan. */
  machines: Array<{ x: number; y: number }> | null;
  /** A storehouse's shelves; null leaves it to the plan. */
  shelves: Array<{ x: number; y: number }> | null;
  /** 0 plain, 1 comfortable, 2 fine. */
  furnish: number;
  /** Set for work on a finished building: new walls, or better beds. */
  upgrade?: { building: number; material?: number; beds?: number };
}

export interface Bed {
  x: number;
  y: number;
  owner: number; // person id, or -1
  facing: Facing;
  /** 0 a bedroll on the floor, 1 a straw bed, 2 a wooden bed with a wool mattress. */
  tier: number;
}

export const BED_NAMES = ['Bedroll on the floor', 'Straw bed', 'Wool bed'];
/** The bed item that brings a bed up to each tier. */
export const BED_ITEMS = [Item.None, Item.StrawBed, Item.WoolBed];
export const MATERIAL_NAMES = ['Timber', 'Stone', 'Brick'];
/** What walls of each material cost per tile of floor, to rebuild from the one before. */
export const MATERIAL_COST: Array<Partial<Record<Item, number>>> = [{}, { [Item.Stone]: 1.5 }, { [Item.Bricks]: 2, [Item.Stone]: 0.3 }];
/** The research each material needs. */
export const MATERIAL_UNLOCK = ['', 'stone', 'kiln'];

/** Where things go inside a house, worked out from its size and which way it faces. */
export interface HouseLayout {
  door: { x: number; y: number };
  /** Workshops: work benches against the walls, and where the worker stands at each. */
  stations?: Station[];
  beds: Bed[];
  hearth: { x: number; y: number; facing: Facing } | null;
  table: { x: number; y: number; w: number; h: number } | null;
}

/** A work bench, vat, loom or counter against a wall, and the tile in front of it. */
export interface Station {
  x: number;
  y: number;
  facing: Facing;
  standX: number;
  standY: number;
}

/** What a workshop makes. */
export interface Recipe {
  kind: SiteKind;
  input: Item;
  inAmt: number;
  output: Item;
  outAmt: number;
  /** Worker-seconds per batch at normal skill. */
  seconds: number;
  verb: string;
  job: string;
}
export const RECIPES: Recipe[] = [
  { kind: 'brewery', input: Item.Grain, inAmt: 2, output: Item.Ale, outAmt: 1, seconds: 45, verb: 'Brewing ale', job: 'Brewer' },
  { kind: 'weaver', input: Item.Wool, inAmt: 2, output: Item.Cloth, outAmt: 1, seconds: 60, verb: 'Weaving cloth', job: 'Weaver' },
];
export const SHOP_INPUT_CAP = 24;

/** Something a queue workshop can make, when the player asks for it. */
export interface Craft {
  kind: SiteKind;
  inputs: Partial<Record<Item, number>>;
  output: Item;
  outAmt: number;
  seconds: number;
  /** A research unlock it waits for, if any. */
  needs?: string;
  verb: string;
  note: string;
}
export const CRAFTS: Craft[] = [
  { kind: 'carpenter', inputs: { [Item.Wood]: 2 }, output: Item.WoodSword, outAmt: 1, seconds: 40, verb: 'Carving a wooden sword', note: 'A soldier\'s first weapon' },
  { kind: 'carpenter', inputs: { [Item.Wood]: 3 }, output: Item.Spear, outAmt: 1, seconds: 45, needs: 'spear', verb: 'Shaping a spear', note: 'Long reach; good against beasts' },
  { kind: 'carpenter', inputs: { [Item.Wood]: 2, [Item.Wool]: 1 }, output: Item.Bow, outAmt: 1, seconds: 70, needs: 'bow', verb: 'Making a bow', note: 'Shoots from a distance' },
  { kind: 'carpenter', inputs: { [Item.Straw]: 6, [Item.Wood]: 1 }, output: Item.StrawBed, outAmt: 1, seconds: 35, verb: 'Stuffing a straw bed', note: 'Better than sleeping on the floor' },
  { kind: 'carpenter', inputs: { [Item.Wood]: 4, [Item.Wool]: 3 }, output: Item.WoolBed, outAmt: 1, seconds: 90, verb: 'Building a wool bed', note: 'A wooden frame and a wool mattress' },
  { kind: 'tannery', inputs: { [Item.Hide]: 2 }, output: Item.Leather, outAmt: 1, seconds: 60, verb: 'Tanning leather', note: 'From hides of slaughtered or hunted animals' },
  { kind: 'tannery', inputs: { [Item.Leather]: 3 }, output: Item.LeatherArmor, outAmt: 1, seconds: 90, verb: 'Stitching leather armour', note: 'Light armour for soldiers' },
  { kind: 'smithy', inputs: { [Item.Ore]: 2, [Item.Wood]: 2 }, output: Item.Iron, outAmt: 1, seconds: 60, verb: 'Smelting iron', note: 'Ore from a quarry on iron deposits' },
  { kind: 'smithy', inputs: { [Item.Iron]: 2, [Item.Wood]: 1 }, output: Item.IronSword, outAmt: 1, seconds: 100, needs: 'ironSword', verb: 'Forging a sword', note: 'A real blade' },
  { kind: 'smithy', inputs: { [Item.Iron]: 4, [Item.Leather]: 1 }, output: Item.IronArmor, outAmt: 1, seconds: 150, needs: 'ironArmor', verb: 'Forging armour', note: 'Mail and plates on leather' },
  { kind: 'kiln', inputs: { [Item.Clay]: 3, [Item.Wood]: 1 }, output: Item.Bricks, outAmt: 4, seconds: 60, verb: 'Firing bricks', note: 'Clay from a quarry on clay soil' },
];
/** Who works each queue workshop. */
export const CRAFT_JOBS: Partial<Record<SiteKind, string>> = { carpenter: 'Carpenter', tannery: 'Tanner', smithy: 'Smith', kiln: 'Brickmaker' };
/** The research a workshop needs before it can be built. */
export const SHOP_UNLOCKS: Partial<Record<SiteKind, string>> = { tannery: 'tannery', smithy: 'smithy', kiln: 'kiln', lab: 'lab' };

/** A workshop's or the trading post's crew and stock. */
export interface Shop {
  /** Index into RECIPES, -1 for the trading post, -2 for a queue workshop. */
  recipe: number;
  /** Queue workshops: how many more of each craft (index into CRAFTS) the player wants. */
  queue: number[];
  /** Queue workshops: materials at the benches, by item. */
  stock: number[];
  /** Queue workshops: finished goods waiting to be carried out, by item. */
  made: number[];
  wanted: number;
  workers: number[];
  /** Raw materials at the benches. */
  input: number;
  /** Finished goods waiting to be carried to storage. */
  output: number;
  stations: Station[];
  /** Bathhouses: people bathing or on their way. */
  users: number;
}

/** Standing orders for trade with caravans, per good: -1 means off. */
export interface TradeRule {
  /** Sell what is stored above this. */
  sell: number;
  /** Buy until there is this much. */
  buy: number;
}

export interface Building extends Rect {
  id: number;
  kind: SiteKind;
  rot: Rotation;
  beds: Bed[];
  door: { x: number; y: number };
  hearth: HouseLayout['hearth'];
  table: HouseLayout['table'];
  /** Firewood burned today, in winter. */
  heated: boolean;
  /** Animal pens: the herd's state. */
  pen: Pen | null;
  /** Workshops and the trading post. */
  shop: Shop | null;
  /** Graveyards: who lies in each plot (by station), or null for an open plot. */
  graves?: Array<string | null>;
  /** Warehouses: the haulers who keep it stocked. */
  haul?: { wanted: number; workers: number[] };
  /** Walled rooms: the full plan, doors, furniture and all. */
  plan: RoomPlan | null;
  doors: Door[];
  /** What the walls are made of: 0 timber, 1 stone, 2 brick. */
  material: number;
  /** Markets: a stall per station, in the same order. */
  stalls: Stall[];
}

/** How fine a room is, counting its walls: stone and brick add to the furnishing and space. */
export const roomQuality = (b: Building | undefined): number => Math.min(1, (b?.plan?.quality ?? 0.4) + 0.08 * (b?.material ?? 0));

/** A fenced pen for one kind of farm animal, worked by its herders. */
export interface Pen {
  species: number;
  /** Herd size to keep: herders bring in wild animals below it and slaughter above it. */
  keep: number;
  wanted: number;
  workers: number[];
  /** Feed in the trough, in units. */
  feed: number;
  /** Milk, eggs or wool waiting to be collected. */
  products: number;
  /** Days in a row the herd went hungry. */
  hungryDays: number;
  /** Fed in full today (animals only breed and give products when fed). */
  fed: boolean;
  gate: { x: number; y: number };
  trough: { x: number; y: number };
}
export const TROUGH_CAP = 60;

export interface BuildingSpec {
  name: string;
  minW: number;
  minH: number;
  maxW: number;
  maxH: number;
  /** Materials per tile of floor. */
  costPerTile: Partial<Record<Item, number>>;
  workPerTile: number;
}

export const BUILDINGS: Record<SiteKind, BuildingSpec> = {
  house: { name: 'House', minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 2, [Item.Stone]: 0.5 }, workPerTile: 30 },
  well: { name: 'Well', minW: 1, minH: 1, maxW: 1, maxH: 1, costPerTile: { [Item.Stone]: 8, [Item.Wood]: 3 }, workPerTile: 90 },
  flowers: { name: 'Flower bed', minW: 1, minH: 1, maxW: 1, maxH: 1, costPerTile: { [Item.Wood]: 1 }, workPerTile: 10 },
  statue: { name: 'Statue', minW: 1, minH: 1, maxW: 1, maxH: 1, costPerTile: { [Item.Stone]: 12 }, workPerTile: 70 },
  fountain: { name: 'Fountain', minW: 1, minH: 1, maxW: 1, maxH: 1, costPerTile: { [Item.Stone]: 14, [Item.Wood]: 2 }, workPerTile: 100 },
  torch: { name: 'Torch', minW: 1, minH: 1, maxW: 1, maxH: 1, costPerTile: { [Item.Wood]: 1 }, workPerTile: 8 },
  pen: { name: 'Animal pen', minW: 3, minH: 3, maxW: 12, maxH: 12, costPerTile: { [Item.Wood]: 0.5 }, workPerTile: 5 },
  trade: { name: 'Trading post', minW: 3, minH: 3, maxW: 6, maxH: 6, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 0.5 }, workPerTile: 20 },
  brewery: { name: 'Brewery', minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 0.75 }, workPerTile: 22 },
  weaver: { name: "Weaver's hall", minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 1.75 }, workPerTile: 20 },
  store: { name: 'Warehouse', minW: 3, minH: 3, maxW: 10, maxH: 10, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 0.5 }, workPerTile: 16 },
  watch: { name: 'Watch house', minW: 3, minH: 3, maxW: 6, maxH: 6, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 1 }, workPerTile: 22 },
  library: { name: 'Library', minW: 3, minH: 3, maxW: 8, maxH: 8, costPerTile: { [Item.Wood]: 1.75, [Item.Stone]: 0.5 }, workPerTile: 22 },
  lab: { name: 'Laboratory', minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 1.25, [Item.Stone]: 1.5 }, workPerTile: 28 },
  jail: { name: 'Jail', minW: 3, minH: 3, maxW: 8, maxH: 8, costPerTile: { [Item.Wood]: 0.75, [Item.Stone]: 2 }, workPerTile: 26 },
  carpenter: { name: "Carpenter's workshop", minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 1.75, [Item.Stone]: 0.25 }, workPerTile: 20 },
  tannery: { name: 'Tannery', minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 0.5 }, workPerTile: 20 },
  smithy: { name: 'Smithy', minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 1, [Item.Stone]: 1.75 }, workPerTile: 28 },
  barracks: { name: 'Barracks', minW: 3, minH: 3, maxW: 8, maxH: 8, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 1 }, workPerTile: 22 },
  training: { name: 'Training grounds', minW: 4, minH: 4, maxW: 10, maxH: 10, costPerTile: { [Item.Wood]: 0.6 }, workPerTile: 8 },
  kiln: { name: 'Brick kiln', minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 0.75, [Item.Stone]: 2 }, workPerTile: 26 },
  market: { name: 'Market', minW: 4, minH: 4, maxW: 14, maxH: 14, costPerTile: { [Item.Wood]: 0.4, [Item.Stone]: 0.5 }, workPerTile: 7 },
  bath: { name: 'Bathhouse', minW: 3, minH: 3, maxW: 8, maxH: 8, costPerTile: { [Item.Wood]: 1, [Item.Stone]: 1.5 }, workPerTile: 24 },
  eatery: { name: 'Eatery', minW: 3, minH: 3, maxW: 10, maxH: 10, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 0.5 }, workPerTile: 16 },
  grave: { name: 'Graveyard', minW: 3, minH: 3, maxW: 12, maxH: 12, costPerTile: { [Item.Wood]: 0.3 }, workPerTile: 4 },
  hospital: { name: 'Hospital', minW: 3, minH: 3, maxW: 10, maxH: 10, costPerTile: { [Item.Wood]: 1.5, [Item.Stone]: 1 }, workPerTile: 20 },
  tavern: { name: 'Tavern', minW: 3, minH: 3, maxW: 10, maxH: 10, costPerTile: { [Item.Wood]: 1.75, [Item.Stone]: 0.25 }, workPerTile: 16 },
};

/** A market's shop recipe: its stallholders keep the stalls they are given. */
export const MARKET_RECIPE = -4;
/** Wood for putting up a stall on a market that stands. */
export const STALL_COST = 4;
/** What townsfolk pay for one of a good at a stall, as a share of its value. */
export const STALL_PRICE = 0.5;

/** One market stall: what it deals in, whether it sells to people and caravans or buys from caravans, and its goods. */
export interface Stall {
  /** The good (an item), or 0 while it stands empty. */
  item: number;
  /** 0 sells, 1 buys from caravans. */
  mode: 0 | 1;
  /** Selling: how many to keep on the counter. Buying: how many to buy at most per caravan. */
  keep: number;
  /** Goods on the counter. */
  stock: number;
}

export function newStall(): Stall {
  return { item: 0, mode: 0, keep: 20, stock: 0 };
}

/** A bathhouse's shop recipe. Attendants keep its fire fed; each bath burns a little wood. */
export const BATH_RECIPE = -3;
/** Firewood the bathhouse's fire holds, and what one hot bath burns. */
export const BATH_FUEL_CAP = 16;
export const BATH_FUEL = 0.25;

/** An eatery's shop recipe. Cooks fetch raw food to the kitchen and cook it into hot meals. */
export const EATERY_RECIPE = -5;
/** A tavern's shop recipe. Its keepers bring ale from the stores and serve it at the tables. */
export const TAVERN_RECIPE = -6;
/** Raw food the kitchen holds, and ale the tavern keeps behind the bar. */
export const KITCHEN_CAP = 24;
export const CELLAR_CAP = 20;
/** One batch on the stove: this much raw food makes this many hot meals. */
export const COOK_IN = 2;
export const COOK_OUT = 3;
/** Meals a kitchen keeps hot at once, per table. */
export const MEALS_PER_TABLE = 2;
/** How far people will walk for a hot meal or an evening at the tavern. */
export const HALL_RANGE = 80;
/** A hospital's shop recipe: its physicians tend the sick in its beds. */
export const HOSPITAL_RECIPE = -7;
/** A graveyard's: it has no staff; laborers carry the dead to its plots. */
export const GRAVE_RECIPE = -8;
/** Days a body lies unburied before scavengers and the weather take it. */
export const BODY_DAYS = 5;

/** Someone who died and has not been buried yet. */
export interface Body {
  id: number;
  x: number;
  y: number;
  name: string;
  /** The day they died. */
  day: number;
  /** Who is carrying them to the graveyard, or -1. */
  carrier: number;
  /** The graveyard and plot they are going to, while carried. */
  grave: number;
  plot: number;
}

/** Eateries and taverns: rooms where people come to sit at the tables. */
export const isHallKind = (k: string): boolean => k === 'eatery' || k === 'tavern';

/** Extra materials per tile for furnishing a room better. */
export const FURNISH_COST: Array<Partial<Record<Item, number>>> = [{}, { [Item.Wood]: 0.6 }, { [Item.Wood]: 1, [Item.Stone]: 0.4, [Item.Cloth]: 0.12 }];
/** Goods a storehouse shelf holds (a stockpile tile holds TILE_CAPACITY). */
export const SHELF_CAPACITY = 80;

/** Materials for a building of this kind, size and furnishing. */
export function costOf(kind: SiteKind, area: number, furnish = 0): Partial<Record<Item, number>> {
  const need: Partial<Record<Item, number>> = {};
  const add = (per: Partial<Record<Item, number>>): void => {
    for (const [k, v] of Object.entries(per)) need[Number(k) as Item] = (need[Number(k) as Item] ?? 0) + (v as number) * area;
  };
  add(BUILDINGS[kind].costPerTile);
  if (furnishable(kind)) add(FURNISH_COST[furnish] ?? {});
  for (const k of Object.keys(need)) need[Number(k) as Item] = Math.ceil(need[Number(k) as Item]!);
  return need;
}

/** The plan for a site as it stands. */
export function sitePlan(s: Site): RoomPlan {
  return planRoom({ kind: s.kind, x: s.x, y: s.y, w: s.w, h: s.h, rot: s.rot, doors: s.doors, machines: s.machines, shelves: s.shelves, furnish: s.furnish });
}

/** The tiles just outside every door of a room or gate of a pen. */
export function doorFronts(q: { kind: string; x: number; y: number; w: number; h: number; rot: Rotation; doors?: Door[] }): Array<{ x: number; y: number }> {
  if (isPropKind(q.kind)) return [];
  if (q.doors?.length) return q.doors.map(outside);
  return [doorFront(q, q.rot)];
}

/** Guards a watch house can hold, from its size. */
export const watchCap = (r: Rect): number => Math.max(2, Math.min(8, Math.floor((r.w * r.h) / 3)));

/** A workshop's plan with its door where the rotation says and machines placed automatically. */
export function layoutShop(kind: SiteKind, r: Rect, rot: Rotation): RoomPlan {
  return planRoom({ kind, x: r.x, y: r.y, w: r.w, h: r.h, rot });
}

/** A pen's gate sits mid-wall like a door; the trough just inside, beside the path in. */
export function layoutPen(r: Rect, rot: Rotation): { gate: { x: number; y: number }; trough: { x: number; y: number } } {
  const { door: gate } = layoutHouse({ ...r, w: Math.max(r.w, 1), h: Math.max(r.h, 1) }, rot);
  const inward = rot === 0 ? [0, -1] : rot === 1 ? [1, 0] : rot === 2 ? [0, 1] : [-1, 0];
  const side = rot === 0 || rot === 2 ? [1, 0] : [0, 1];
  let tx = gate.x + inward[0] + side[0];
  let ty = gate.y + inward[1] + side[1];
  if (tx >= r.x + r.w || ty >= r.y + r.h) {
    tx = gate.x + inward[0] - side[0];
    ty = gate.y + inward[1] - side[1];
  }
  return { gate, trough: { x: tx, y: ty } };
}

export const ZONE_INFO: Record<ZoneKind, { name: string; verb: string; color: number; maxPerTiles: number }> = {
  logging: { name: 'Logging camp', verb: 'Cutting trees', color: 0x7fbf4a, maxPerTiles: 12 },
  gathering: { name: 'Foraging grounds', verb: 'Gathering', color: 0xe0b040, maxPerTiles: 14 },
  quarry: { name: 'Quarry', verb: 'Quarrying', color: 0xa8a8b8, maxPerTiles: 10 },
  farm: { name: 'Farm', verb: 'Farming', color: 0xd8b048, maxPerTiles: 14 },
  fishing: { name: 'Fishing spot', verb: 'Fishing', color: 0x4aa0e0, maxPerTiles: 8 },
};

/** A plain house's plan with its door where the rotation says. */
export function layoutHouse(r: Rect, rot: Rotation): HouseLayout {
  return planRoom({ kind: 'house', x: r.x, y: r.y, w: r.w, h: r.h, rot });
}

/** The tile just outside a building's door or gate. */
export function doorFront(r: Rect, rot: Rotation): { x: number; y: number } {
  const d = defaultDoor(r, rot);
  const out = rot === 0 ? [0, 1] : rot === 1 ? [-1, 0] : rot === 2 ? [0, -1] : [1, 0];
  return { x: d.x + out[0], y: d.y + out[1] };
}

/** Most workers a zone can take, from its size. */
export function zoneCapacity(z: Zone): number {
  return Math.max(1, Math.min(30, Math.floor((z.w * z.h) / ZONE_INFO[z.kind].maxPerTiles)));
}

/**
 * Everything the settlement has built or marked on the land: stockpiles and the goods in
 * them, work zones, construction sites and finished buildings. Per-tile facts live in
 * typed arrays for speed; the lists hold the larger objects.
 */
export class Colony {
  readonly W: number;
  readonly H: number;
  readonly itemType: Uint8Array;
  readonly itemAmt: Uint16Array;
  /** Space promised to people already on their way to drop goods off. */
  readonly incoming: Uint16Array;
  /** Goods promised to people already on their way to pick them up. */
  readonly outgoing: Uint16Array;
  readonly stockpileAt: Int16Array;
  readonly zoneAt: Int16Array;
  readonly siteAt: Int16Array;
  readonly buildingAt: Int16Array;
  /** 1 on storehouse shelves, which hold SHELF_CAPACITY. */
  readonly shelfAt: Uint8Array;
  /** Who is harvesting or clearing this tile, so two people don't pick the same tree. */
  readonly claimedBy: Int32Array;
  /** Roads planned but not yet laid: 1 dirt, 2 stone. */
  readonly roadPlan: Uint8Array;
  /** The ground a road was laid over, so taking it up restores it. */
  readonly roadUnder: Uint8Array;
  /** Planned road tiles, for builders to find. */
  readonly roadTodo = new Set<number>();
  /** Bumped when road plans change, for the renderer. */
  roadVersion = 0;
  /** Times a tile has been harvested (boulders run out). */
  readonly uses: Uint8Array;
  /** Bushes and fruit trees picked bare regrow when this game day comes. */
  readonly regrowDay: Uint16Array;
  /** The item type promised to an empty tile, so two kinds don't race for it. */
  readonly pendingType: Uint8Array;
  /** Tiles nothing can be placed on (the starting camp). */
  readonly blocked: Uint8Array;
  /** Farm tiles: 0 wild, 1 tilled, 2 sown. */
  readonly crop: Uint8Array;
  /** How far a sown crop has grown, 0 to 1 (ripe). */
  readonly growth: Float32Array;
  /** Which crop is sown on a tile (index into CROPS). */
  readonly cropType: Uint8Array;
  /** Soil health, 0.25 to 1: harvests wear it down, clover and fallow years restore it. */
  readonly soil: Float32Array;
  /** Weeds among a growing crop, 0 to 1; past half they slow it until someone tends it. */
  readonly weeds: Float32Array;
  /** 1 where blight has struck a growing crop: it stops growing and spreads until culled. */
  readonly blight: Uint8Array;
  /** How hard threats hit: 0.6 easy, 1 normal, 1.5 hard. */
  threat = 1;
  /** Things worth telling the player; the game drains this. */
  readonly news: Array<{ text: string; bad: boolean; x?: number; y?: number }> = [];
  private blightRng = 0x51ed;
  /** True while winter cold is biting (cold lands only). */
  cold = false;
  /** The camp fire got its firewood today. */
  campHeated = false;
  private lastDay = -1;
  readonly stockpiles: Stockpile[] = [];
  readonly zones: Zone[] = [];
  readonly sites: Site[] = [];
  readonly buildings: Building[] = [];
  private nextId = 1;
  /** Bumped whenever zones, sites or buildings change, so renderers know to redraw. */
  version = 0;
  /** Tiles whose look changed (a tree felled); the terrain renderer drains this. */
  readonly changedTiles: number[] = [];
  totals = new Float64Array(ITEM_COUNT);
  season: Season = Season.Spring;
  today = 0;
  /** The treasury. */
  coin = 200;
  /** Coin taken at market stalls from townsfolk and caravans, all time. */
  marketTakings = 0;
  /** Standing orders for caravans, per item. */
  readonly trade: TradeRule[] = Array.from({ length: ITEM_COUNT }, () => ({ sell: -1, buy: -1 }));
  /** People get a cup of ale each evening while it lasts. */
  aleRation = true;
  /** Ale was served last night: spirits are high and work goes faster. */
  merry = false;
  /** Warm cloth for everyone this winter: the cold bites less. */
  clothed = false;
  /** The most people the town has ever had: what unlocks its buildings. */
  peak = 0;

  /** What has been researched, and what is being. */
  readonly research = new Research();

  /** Can this craft be made yet (its research done)? */
  craftOpen(k: number): boolean {
    const n = CRAFTS[k].needs;
    return !n || this.research.unlocked(n);
  }

  constructor(readonly map: TileMap) {
    this.W = map.width;
    this.H = map.height;
    const N = this.W * this.H;
    this.itemType = new Uint8Array(N);
    this.itemAmt = new Uint16Array(N);
    this.incoming = new Uint16Array(N);
    this.outgoing = new Uint16Array(N);
    this.stockpileAt = new Int16Array(N).fill(-1);
    this.zoneAt = new Int16Array(N).fill(-1);
    this.siteAt = new Int16Array(N).fill(-1);
    this.buildingAt = new Int16Array(N).fill(-1);
    this.shelfAt = new Uint8Array(N);
    this.claimedBy = new Int32Array(N).fill(-1);
    this.roadPlan = new Uint8Array(N);
    this.roadUnder = new Uint8Array(N);
    this.uses = new Uint8Array(N);
    this.regrowDay = new Uint16Array(N);
    this.pendingType = new Uint8Array(N);
    this.blocked = new Uint8Array(N);
    this.crop = new Uint8Array(N);
    this.growth = new Float32Array(N);
    this.cropType = new Uint8Array(N);
    this.soil = new Float32Array(N).fill(1);
    this.weeds = new Float32Array(N);
    this.blight = new Uint8Array(N);
    this.blightRng = (map.seed ^ 0xb11e) >>> 0 || 1;
    // Goods made for export are offered to caravans from the start.
    this.trade[Item.Ale].sell = 20;
    this.trade[Item.Cloth].sell = 10;
  }

  /** Promises space on a stockpile tile to someone bringing goods. */
  reserveDrop(i: number, it: Item, n: number): void {
    if (this.itemType[i] === Item.None) this.pendingType[i] = it;
    this.incoming[i] += n;
  }
  releaseDrop(i: number, n: number): void {
    this.incoming[i] = Math.max(0, this.incoming[i] - n);
    if (!this.incoming[i]) this.pendingType[i] = Item.None;
  }
  reservePickup(i: number, n: number): void {
    this.outgoing[i] += n;
  }
  releasePickup(i: number, n: number): void {
    this.outgoing[i] = Math.max(0, this.outgoing[i] - n);
  }

  // ---------- placing things ----------

  /** Why an area can't be used, or null if it can. */
  // ---------- roads ----------

  /** Plans a road over a strip of land; returns how many tiles, or why not. */
  planRoad(r: Rect, kind: 1 | 2): number | string {
    let n = 0;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const i = y * this.W + x;
        const g = this.map.ground[i];
        if (g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain) continue;
        if (this.buildingAt[i] >= 0 || this.siteAt[i] >= 0 || this.blocked[i] || this.shelfAt[i]) continue;
        const f = this.map.feature[i];
        if (f === Feature.Boulder || f === Feature.StoneDeposit || f === Feature.IronDeposit || f === Feature.CoalDeposit || f === Feature.GoldDeposit) continue;
        if ((kind === 1 && isRoad(g)) || (kind === 2 && g === Ground.Paved)) continue;
        this.roadPlan[i] = kind;
        this.roadTodo.add(i);
        n++;
      }
    }
    if (!n) return 'Nothing to pave here: roads go on open land, not water, rock or buildings';
    this.roadVersion++;
    this.version++;
    return n;
  }

  /** Takes up planned and laid roads in an area; returns how many tiles changed (laid ones in out). */
  removeRoads(r: Rect, out: number[]): number {
    let n = 0;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const i = y * this.W + x;
        if (this.roadPlan[i]) {
          this.roadPlan[i] = 0;
          this.roadTodo.delete(i);
          n++;
        }
        if (isRoad(this.map.ground[i]) && this.roadUnder[i]) {
          this.map.ground[i] = this.roadUnder[i] - 1;
          this.roadUnder[i] = 0;
          out.push(i);
          n++;
        }
      }
    }
    if (n) {
      this.roadVersion++;
      this.version++;
    }
    return n;
  }

  /** The nearest planned road tile no one is working on, or -1. Stone roads wait for stone. */
  findPave(fromX: number, fromY: number, range = 60): number {
    let best = -1;
    let bestD = range * range;
    const stone = this.totals[Item.Stone] >= 1;
    for (const i of this.roadTodo) {
      if (this.claimedBy[i] >= 0) continue;
      if (this.roadPlan[i] === 2 && !stone) continue;
      const dx = (i % this.W) - fromX;
      const dy = Math.floor(i / this.W) - fromY;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Lays a planned road tile: clears plants off it and, for stone, uses one stone. */
  pave(i: number): boolean {
    const kind = this.roadPlan[i];
    if (!kind) return false;
    if (kind === 2 && this.consume(Item.Stone, 1) < 1) return false;
    const g = this.map.ground[i];
    if (!this.roadUnder[i] && !isRoad(g)) this.roadUnder[i] = g + 1;
    if (!this.roadUnder[i]) this.roadUnder[i] = Ground.Dirt + 1;
    this.map.ground[i] = kind === 2 ? Ground.Paved : Ground.Road;
    if (this.map.feature[i]) this.map.feature[i] = Feature.None;
    this.roadPlan[i] = 0;
    this.roadTodo.delete(i);
    this.roadVersion++;
    this.version++;
    return true;
  }

  checkArea(r: Rect, purpose: 'zone' | 'stockpile' | 'building', rot?: Rotation): string | null {
    if (purpose === 'building') {
      // Keep the ground in front of every door and gate clear, and this one's too.
      const inside = (p: { x: number; y: number }, q: Rect): boolean => p.x >= q.x && p.y >= q.y && p.x < q.x + q.w && p.y < q.y + q.h;
      for (const q of [...this.buildings, ...this.sites]) {
        if (isPropKind(q.kind)) continue;
        if (doorFronts(q).some((f) => inside(f, r))) return 'Blocks a door';
        if (rot !== undefined && r.w > 1 && inside(doorFront(r, rot), q)) return 'Its door would open into a wall';
      }
      if (rot !== undefined && r.w > 1) {
        // The way in must be open ground.
        const f = doorFront(r, rot);
        if (f.x < 0 || f.y < 0 || f.x >= this.W || f.y >= this.H) return 'Its door would open off the map';
        const g = this.map.ground[f.y * this.W + f.x];
        if (g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain) return 'Its door would open onto water or rock';
        if (this.blocked[f.y * this.W + f.x]) return 'Its door would open into the camp';
      }
    }
    let land = 0;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) return 'Off the map';
        const i = y * this.W + x;
        if (this.buildingAt[i] >= 0 || this.siteAt[i] >= 0) return 'Overlaps a building';
        if (this.blocked[i]) return 'Overlaps the camp';
        if (purpose !== 'zone' && (this.stockpileAt[i] >= 0 || this.zoneAt[i] >= 0)) return 'Overlaps another area';
        if (purpose === 'zone' && (this.stockpileAt[i] >= 0 || this.zoneAt[i] >= 0)) return 'Overlaps another area';
        const g = this.map.ground[i];
        const blocked = g === Ground.DeepWater || g === Ground.Mountain || g === Ground.ShallowWater;
        if (purpose === 'building' && blocked) return 'Needs dry, level land';
        if (!blocked) land++;
      }
    }
    if (purpose === 'stockpile' && land < r.w * r.h * 0.5) return 'Mostly water or rock';
    return null;
  }

  addZone(kind: ZoneKind, r: Rect): Zone {
    const z: Zone = { ...r, id: this.nextId++, kind, wanted: 0, workers: [], crop: 0 };
    z.wanted = Math.min(2, zoneCapacity(z));
    this.zones.push(z);
    this.paint(this.zoneAt, r, z.id);
    this.version++;
    return z;
  }

  addStockpile(r: Rect): Stockpile {
    const s: Stockpile = { ...r, id: this.nextId++ };
    this.stockpiles.push(s);
    this.paint(this.stockpileAt, r, s.id);
    this.version++;
    return s;
  }

  addSite(kind: SiteKind, r: Rect, rot: Rotation = 0): Site {
    const spec = BUILDINGS[kind];
    const area = r.w * r.h;
    const need = costOf(kind, area, 0);
    const doors = isWalledKind(kind) ? [defaultDoor(r, rot)] : [];
    const s: Site = { ...r, id: this.nextId++, kind, need, delivered: {}, incoming: {}, rot, work: 0, workNeeded: spec.workPerTile * area, clearTotal: 0, doors, machines: null, shelves: null, furnish: 0 };
    s.clearTotal = this.siteClearTiles(s).length;
    this.sites.push(s);
    this.paint(this.siteAt, r, s.id);
    this.version++;
    return s;
  }

  /** Tiles to clear before building: everything inside, and trees hanging over the walls. */
  siteClearTiles(s: Rect): number[] {
    const out: number[] = [];
    if ((s as Site).upgrade) return out;
    const ring = (s as Site).kind === 'pen' || s.w <= 1 ? 0 : 1;
    for (let y = s.y - ring; y < s.y + s.h + ring; y++) {
      for (let x = s.x - ring; x < s.x + s.w + ring; x++) {
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const i = y * this.W + x;
        const f = this.map.feature[i] as Feature;
        if (!f) continue;
        const inside = x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h;
        if (inside || (isTree(f) && this.buildingAt[i] < 0)) out.push(i);
      }
    }
    // Whatever stands in front of the door goes too, boulders included.
    const site = s as Site;
    if (site.kind && !isPropKind(site.kind) && site.rot !== undefined && s.w > 1) {
      for (const f of doorFronts(site)) {
        const i = f.y * this.W + f.x;
        if (f.x >= 0 && f.y >= 0 && f.x < this.W && f.y < this.H && this.map.feature[i] && !out.includes(i)) out.push(i);
      }
    }
    return out;
  }

  /** Changes a planned site's size; only before construction starts. Returns why not, or null. */
  resizeSite(s: Site, r: Rect): string | null {
    if (s.work > 0) return 'Construction has started';
    const spec = BUILDINGS[s.kind];
    if (r.w < spec.minW || r.h < spec.minH || r.w > spec.maxW || r.h > spec.maxH) return `${spec.minW}×${spec.minH} to ${spec.maxW}×${spec.maxH}`;
    this.paint(this.siteAt, s, -1);
    const why = this.without(s, () => this.checkArea(r, 'building', isPropKind(s.kind) ? undefined : s.rot));
    if (why) {
      this.paint(this.siteAt, s, s.id);
      return why;
    }
    s.x = r.x;
    s.y = r.y;
    s.w = r.w;
    s.h = r.h;
    this.paint(this.siteAt, s, s.id);
    // A new size starts the inside plan afresh: one door where the rotation says.
    if (isWalledKind(s.kind)) s.doors = [defaultDoor(s, s.rot)];
    s.machines = null;
    s.shelves = null;
    this.recost(s);
    s.workNeeded = spec.workPerTile * r.w * r.h;
    s.clearTotal = Math.max(this.siteClearTiles(s).length, 0);
    this.version++;
    return null;
  }

  // ---------- upgrades ----------

  /** The work under way on a finished building, if any. */
  upgradeOf(b: Building, what: 'material' | 'beds'): Site | undefined {
    return this.sites.find((q) => q.upgrade?.building === b.id && (what === 'material' ? q.upgrade.material !== undefined : q.upgrade.beds !== undefined));
  }

  /** Why the walls can't go up a step yet, or null. */
  upgradeProblem(b: Building): string | null {
    if (!b.plan) return 'Only walled buildings can be rebuilt';
    const next = b.material + 1;
    if (next >= MATERIAL_NAMES.length) return 'Already built of brick';
    if (this.upgradeOf(b, 'material')) return 'Already being rebuilt';
    if (!this.research.unlocked(MATERIAL_UNLOCK[next])) return next === 1 ? 'Research Masonry first' : 'Research Brick kilns first';
    return null;
  }

  upgradeCost(b: Building): Partial<Record<Item, number>> {
    const need: Partial<Record<Item, number>> = {};
    for (const [k, v] of Object.entries(MATERIAL_COST[b.material + 1] ?? {})) need[Number(k) as Item] = Math.ceil((v as number) * b.w * b.h);
    return need;
  }

  /** Rebuilds a building's walls in the next material: builders bring the stone or bricks. */
  upgradeWalls(b: Building): string | Site {
    const why = this.upgradeProblem(b);
    if (why) return why;
    return this.addUpgrade(b, this.upgradeCost(b), BUILDINGS[b.kind].workPerTile * b.w * b.h * 0.5, { building: b.id, material: b.material + 1 });
  }

  private addUpgrade(b: Building, need: Partial<Record<Item, number>>, work: number, upgrade: NonNullable<Site['upgrade']>): Site {
    const s: Site = {
      id: this.nextId++, kind: b.kind, x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot, need, delivered: {}, incoming: {}, work: 0, workNeeded: Math.max(10, work), clearTotal: 0,
      doors: b.doors, machines: null, shelves: null, furnish: 0, upgrade,
    };
    this.sites.push(s);
    this.version++;
    return s;
  }

  /** Called on finishing work on a building. */
  finishUpgrade(s: Site): void {
    const i = this.sites.indexOf(s);
    if (i >= 0) this.sites.splice(i, 1);
    const b = s.upgrade ? this.buildingById(s.upgrade.building) : undefined;
    if (b && s.upgrade?.material !== undefined) b.material = Math.max(b.material, s.upgrade.material);
    if (b && s.upgrade?.beds !== undefined) {
      // Each bed brought in replaces the worst bed in the house.
      let n = s.delivered[BED_ITEMS[s.upgrade.beds]] ?? 0;
      const order = [...b.beds].sort((x, y) => x.tier - y.tier);
      for (const bed of order) {
        if (n <= 0 || bed.tier >= s.upgrade.beds) break;
        bed.tier = s.upgrade.beds;
        n--;
      }
    }
    this.version++;
  }

  /** Stops work on a building; what was brought is left at the door. */
  cancelUpgrade(s: Site): void {
    const i = this.sites.indexOf(s);
    if (i < 0) return;
    this.sites.splice(i, 1);
    const b = s.upgrade ? this.buildingById(s.upgrade.building) : undefined;
    const at = b ? b.door.y * this.W + b.door.x : s.y * this.W + s.x;
    for (const [k, v] of Object.entries(s.delivered)) if (v) this.drop(at, Number(k), v);
    this.version++;
  }

  /**
   * Puts better beds into houses as they are made: wool beds where there are any to spare, else
   * straw. Called every so often; one refit per house at a time.
   */
  planRefits(): void {
    const spare = [0, 0, 0];
    for (const t of [1, 2]) {
      let committed = 0;
      for (const q of this.sites) if (q.upgrade?.beds === t) committed += Math.max(0, (q.need[BED_ITEMS[t]] ?? 0) - (q.delivered[BED_ITEMS[t]] ?? 0));
      spare[t] = Math.floor(this.totals[BED_ITEMS[t]]) - committed;
    }
    for (const b of this.buildings) {
      if (b.kind !== 'house' || !b.beds.length || this.upgradeOf(b, 'beds')) continue;
      for (const t of [2, 1]) {
        if (spare[t] <= 0) continue;
        // Occupied beds first: count beds below this tier.
        const below = b.beds.filter((q) => q.tier < t).length;
        if (!below) continue;
        const n = Math.min(below, spare[t]);
        spare[t] -= n;
        this.addUpgrade(b, { [BED_ITEMS[t]]: n }, 12 * n, { building: b.id, beds: t });
        break;
      }
    }
  }

  /** Runs a check as if a site weren't there. */
  private without<T>(s: Site, fn: () => T): T {
    const idx = this.sites.indexOf(s);
    if (idx >= 0) this.sites.splice(idx, 1);
    try {
      return fn();
    } finally {
      if (idx >= 0) this.sites.splice(idx, 0, s);
    }
  }

  rotateSite(s: Site): string | null {
    if (s.work > 0) return 'Construction has started';
    const next = ((s.rot + 1) % 4) as Rotation;
    this.paint(this.siteAt, s, -1);
    const why = this.without(s, () => this.checkArea(s, 'building', next));
    this.paint(this.siteAt, s, s.id);
    if (why) return why;
    s.rot = next;
    if (isWalledKind(s.kind)) s.doors = [defaultDoor(s, next)];
    s.machines = null;
    this.version++;
    return null;
  }

  /** Works out a site's materials again (after a resize or new furnishing), returning any surplus. */
  recost(s: Site): void {
    s.need = costOf(s.kind, s.w * s.h, s.furnish);
    for (const k of Object.keys(s.delivered)) {
      const it = Number(k) as Item;
      const extra = (s.delivered[it] ?? 0) - (s.need[it] ?? 0);
      if (extra > 0) {
        s.delivered[it] = s.need[it] ?? 0;
        this.drop(s.y * this.W + s.x, it, extra);
      }
    }
    this.version++;
  }

  /** Adds a door on a wall tile of a planned room, or takes one away. Returns why not, or null. */
  toggleDoor(s: Site, x: number, y: number): string | null {
    if (s.work > 0) return 'Construction has started';
    const k = s.doors.findIndex((d) => d.x === x && d.y === y);
    if (k >= 0) {
      if (s.doors.length <= 1) return 'A building needs at least one door';
      s.doors.splice(k, 1);
      s.machines = s.machines?.filter((m) => !(m.x === x && m.y === y)) ?? null;
      this.version++;
      return null;
    }
    if (s.doors.length >= MAX_DOORS) return `At most ${MAX_DOORS} doors`;
    const why = doorProblem(s, s.doors, x, y);
    if (why) return why;
    const rot = wallOf(s, x, y) as Rotation;
    const d: Door = { x, y, rot };
    const f = outside(d);
    if (f.x < 0 || f.y < 0 || f.x >= this.W || f.y >= this.H) return 'It would open off the map';
    const fi = f.y * this.W + f.x;
    const g = this.map.ground[fi];
    if (g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain) return 'It would open onto water or rock';
    if (this.blocked[fi]) return 'It would open into the camp';
    if ((this.buildingAt[fi] >= 0 && !isPropKind(this.buildingById(this.buildingAt[fi])?.kind ?? '')) || (this.siteAt[fi] >= 0 && this.siteAt[fi] !== s.id)) return 'It would open into a wall';
    s.doors.push(d);
    // Machines and shelves in the way give way to the door.
    s.machines = s.machines?.filter((m) => Math.abs(m.x - x) + Math.abs(m.y - y) > 1) ?? null;
    this.version++;
    return null;
  }

  /** Places or removes a machine (vat, loom, cell…) on a wall tile of a planned building. */
  toggleMachine(s: Site, x: number, y: number): string | null {
    if (s.work > 0) return 'Construction has started';
    // Start from the automatic plan the first time.
    if (!s.machines) s.machines = sitePlan(s).stations.map((st) => ({ x: st.x, y: st.y }));
    const k = s.machines.findIndex((m) => m.x === x && m.y === y);
    const names = MACHINE_NAMES[s.kind] ?? ['machine', 'machines'];
    if (k >= 0) {
      if (s.machines.length <= 1) return `It needs at least one ${names[0]}`;
      s.machines.splice(k, 1);
      this.version++;
      return null;
    }
    if (wallOf(s, x, y) === -1) return `${names[1][0].toUpperCase()}${names[1].slice(1)} stand against a wall, not in a corner`;
    if (s.doors.some((d) => Math.abs(d.x - x) + Math.abs(d.y - y) <= 1)) return 'Too close to a door';
    const max = maxMachines(s.kind, s);
    if (s.machines.length >= max) return `Room for ${max} ${max === 1 ? names[0] : names[1]} at this size`;
    const before = s.machines.length;
    s.machines.push({ x, y });
    if (sitePlan(s).stations.length <= before) {
      s.machines.pop();
      return `No room to work in front of it`;
    }
    this.version++;
    return null;
  }

  /** Adds or removes a shelf on a tile of a planned storehouse. */
  toggleShelf(s: Site, x: number, y: number): string | null {
    if (s.work > 0) return 'Construction has started';
    if (!s.shelves) s.shelves = sitePlan(s).shelves.map((q) => ({ ...q }));
    const k = s.shelves.findIndex((q) => q.x === x && q.y === y);
    if (k >= 0) {
      s.shelves.splice(k, 1);
      this.version++;
      return null;
    }
    if (s.doors.some((d) => (d.x === x && d.y === y) || (inside(d).x === x && inside(d).y === y))) return 'Keep the doorway clear';
    s.shelves.push({ x, y });
    this.version++;
    return null;
  }

  /** Changes how well a planned room will be furnished; more materials for finer. */
  setFurnish(s: Site, level: number): void {
    s.furnish = Math.max(0, Math.min(2, level));
    this.recost(s);
  }

  /**
   * Refurnishes a finished room, paying the extra from the stores. Returns why not, or the people
   * who lost their bed (finer houses hold fewer beds).
   */
  refurnish(b: Building, level: number): string | number[] {
    if (!b.plan) return 'Nothing to furnish';
    level = Math.max(0, Math.min(2, level));
    const area = b.w * b.h;
    const now = costOf(b.kind, area, b.plan.furnish);
    const next = costOf(b.kind, area, level);
    const extra: Array<[Item, number]> = [];
    for (const [k, v] of Object.entries(next)) {
      const d = (v as number) - (now[Number(k) as Item] ?? 0);
      if (d > 0) extra.push([Number(k) as Item, d]);
    }
    for (const [it, n] of extra) if (this.totals[it] < n) return `Needs ${extra.map(([i, m]) => `${m} ${ITEM_NAMES[i].toLowerCase()}`).join(', ')}`;
    for (const [it, n] of extra) this.consume(it, n);
    const plan = planRoom({ kind: b.kind, x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot, doors: b.doors, machines: b.plan.stations.map((st) => ({ x: st.x, y: st.y })), shelves: b.plan.shelves, furnish: level });
    // Sleepers keep their beds in order; any beyond the new count are turned out.
    const lost: number[] = [];
    // Better beds are kept, best first; any that no longer fit go back to the stores.
    const tiers = b.beds.map((q) => q.tier).sort((x, y) => y - x);
    plan.beds.forEach((bed, k) => {
      bed.owner = b.beds[k]?.owner ?? -1;
      bed.tier = tiers[k] ?? 0;
    });
    for (let k = plan.beds.length; k < tiers.length; k++) if (tiers[k]) this.drop(b.door.y * this.W + b.door.x, BED_ITEMS[tiers[k]], 1);
    for (let k = plan.beds.length; k < b.beds.length; k++) if (b.beds[k].owner >= 0) lost.push(b.beds[k].owner);
    b.plan = plan;
    b.beds = plan.beds;
    b.table = plan.table;
    this.version++;
    return lost;
  }

  /** Removes a zone, stockpile or site covering a tile. Returns what was removed. */
  removeAt(i: number): string | null {
    const zid = this.zoneAt[i];
    if (zid >= 0) {
      const z = this.zones.find((q) => q.id === zid)!;
      this.zones.splice(this.zones.indexOf(z), 1);
      this.paint(this.zoneAt, z, -1);
      this.version++;
      return ZONE_INFO[z.kind].name;
    }
    const sid = this.siteAt[i];
    if (sid >= 0) {
      const s = this.sites.find((q) => q.id === sid)!;
      this.sites.splice(this.sites.indexOf(s), 1);
      this.paint(this.siteAt, s, -1);
      // Materials already delivered are dropped on the spot for hauling back.
      for (const [k, v] of Object.entries(s.delivered)) if (v) this.drop(s.y * this.W + s.x, Number(k), v);
      this.version++;
      return `${BUILDINGS[s.kind].name} construction`;
    }
    const pid = this.stockpileAt[i];
    if (pid >= 0 && !this.shelfAt[i]) {
      const p = this.stockpiles.find((q) => q.id === pid)!;
      this.stockpiles.splice(this.stockpiles.indexOf(p), 1);
      this.paint(this.stockpileAt, p, -1);
      this.version++;
      return 'Stockpile';
    }
    return null;
  }

  private paint(layer: Int16Array, r: Rect, id: number): void {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) layer[y * this.W + x] = id;
  }

  zoneById(id: number): Zone | undefined {
    return this.zones.find((z) => z.id === id);
  }
  siteById(id: number): Site | undefined {
    return this.sites.find((s) => s.id === id);
  }
  buildingById(id: number): Building | undefined {
    return this.buildings.find((b) => b.id === id);
  }
  /** Finished pens. */
  pens(): Building[] {
    return this.buildings.filter((b) => b.pen);
  }
  /** Finished workshops and trading posts. */
  shops(): Building[] {
    return this.buildings.filter((b) => b.shop);
  }
  /** The first finished trading post, where caravans come. */
  tradingPost(): Building | undefined {
    return this.buildings.find((b) => b.kind === 'trade');
  }

  /** The dead awaiting burial. */
  bodies: Body[] = [];
  private nextBody = 1;
  /** How many have been laid to rest in the graveyards. */
  buried = 0;

  addBody(x: number, y: number, name: string): void {
    this.bodies.push({ id: this.nextBody++, x, y, name, day: this.today, carrier: -1, grave: -1, plot: -1 });
  }

  /** The nearest open plot in a graveyard that nobody is already carrying someone to. */
  freePlot(fromX: number, fromY: number): { b: Building; k: number } | null {
    let best: { b: Building; k: number } | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (!b.graves || !b.shop) continue;
      const d = Math.hypot(b.x + b.w / 2 - fromX, b.y + b.h / 2 - fromY);
      if (d >= bestD) continue;
      for (let k = 0; k < b.graves.length; k++) {
        if (b.graves[k] !== null || this.bodies.some((q) => q.grave === b.id && q.plot === k)) continue;
        best = { b, k };
        bestD = d;
        break;
      }
    }
    return best;
  }

  /** Open plots left in all graveyards. */
  openPlots(): number {
    let n = 0;
    for (const b of this.buildings) for (const g of b.graves ?? []) if (g === null) n++;
    return n;
  }

  /** The nearest hospital with a physician and a free bed, or null. */
  findWard(fromX: number, fromY: number): Building | null {
    let best: Building | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      const sh = b.shop;
      if (b.kind !== 'hospital' || !sh || !sh.workers.length || sh.users >= sh.stations.length) continue;
      const d = Math.hypot(b.x + b.w / 2 - fromX, b.y + b.h / 2 - fromY);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  /**
   * The nearest eatery or tavern with staff, a free seat and something to serve (a hot meal, or
   * ale), within a walk, or null.
   */
  findHall(kind: 'eatery' | 'tavern', fromX: number, fromY: number): Building | null {
    let best: Building | null = null;
    let bestD = HALL_RANGE;
    for (const b of this.buildings) {
      const sh = b.shop;
      if (b.kind !== kind || !sh || !sh.workers.length || sh.users >= sh.stations.length) continue;
      const has = kind === 'eatery' ? sh.made.some((n) => n >= 1) : sh.stock[Item.Ale] >= 1;
      if (!has) continue;
      const d = Math.hypot(b.x + b.w / 2 - fromX, b.y + b.h / 2 - fromY);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  markets(): Building[] {
    return this.buildings.filter((b) => b.kind === 'market');
  }

  /** The market caravans come to: the one with the most stalls in business. */
  market(): Building | undefined {
    let best: Building | undefined;
    let n = -1;
    for (const b of this.buildings) {
      if (b.kind !== 'market') continue;
      const k = b.stalls.filter((q) => q.item).length;
      if (k > n) {
        n = k;
        best = b;
      }
    }
    return best;
  }

  /** The stall each stallholder keeps: the k-th worker keeps the k-th stall that has goods. */
  stallOf(b: Building, worker: number): number {
    const k = b.shop?.workers.indexOf(worker) ?? -1;
    if (k < 0) return -1;
    let n = 0;
    for (let j = 0; j < b.stalls.length; j++) {
      if (!b.stalls[j].item) continue;
      if (n === k) return j;
      n++;
    }
    return -1;
  }

  /** The stallholder of a stall, or -1 if it has none. */
  stallKeeper(b: Building, stall: number): number {
    if (!b.stalls[stall]?.item || !b.shop) return -1;
    let n = 0;
    for (let j = 0; j < stall; j++) if (b.stalls[j].item) n++;
    return b.shop.workers[n] ?? -1;
  }

  /** Stallholders wanted: one for every stall with goods. */
  refreshStalls(b: Building): void {
    if (b.shop) b.shop.wanted = b.stalls.filter((q) => q.item).length;
    this.version++;
  }

  /** Changes what a stall deals in. */
  setStall(b: Building, k: number, item: number, mode: 0 | 1): void {
    const st = b.stalls[k];
    if (!st) return;
    if (st.item !== item || st.mode !== mode) {
      // Goods left on the counter go back to the stores.
      if (st.stock >= 1 && st.item) this.drop(this.stallStand(b, k), st.item, Math.floor(st.stock));
      st.stock = 0;
    }
    st.item = item;
    st.mode = mode;
    if (mode === 1 && st.keep > 40) st.keep = 40;
    this.refreshStalls(b);
  }

  /** The tile a stall's keeper stands on. */
  stallStand(b: Building, k: number): number {
    const st = b.shop?.stations[k];
    return st ? st.standY * this.W + st.standX : b.door.y * this.W + b.door.x;
  }

  /** The tile customers stand on, in front of the counter. */
  stallFront(b: Building, k: number): number {
    const st = b.shop!.stations[k];
    const fx = st.standX + (st.standX - st.x);
    const fy = st.standY + (st.standY - st.y);
    if (fx > b.x && fy > b.y && fx < b.x + b.w - 1 && fy < b.y + b.h - 1 && !b.shop!.stations.some((q) => q.x === fx && q.y === fy)) return fy * this.W + fx;
    return st.standY * this.W + st.standX;
  }

  /** The nearest stall, within a walk, that is open (its keeper awake) and passes a test. */
  findStall(fromX: number, fromY: number, test: (st: Stall) => boolean, open: (keeper: number) => boolean, range = 70): { b: Building; k: number } | null {
    let best: { b: Building; k: number } | null = null;
    let bestD = range;
    for (const b of this.buildings) {
      if (b.kind !== 'market' || !b.shop) continue;
      const d = Math.hypot(b.x + b.w / 2 - fromX, b.y + b.h / 2 - fromY);
      if (d >= bestD) continue;
      // Any open stall of this market that passes, chosen at random so customers spread out.
      const ok: number[] = [];
      b.stalls.forEach((st, k) => {
        if (st.item && test(st)) {
          const w = this.stallKeeper(b, k);
          if (w >= 0 && open(w)) ok.push(k);
        }
      });
      if (!ok.length) continue;
      bestD = d;
      best = { b, k: ok[Math.floor(Math.random() * ok.length)] };
    }
    return best;
  }

  /**
   * Puts up or takes down a stall on the edge of a standing market. Returns why not, or the stations
   * as they were (so the way through can be redrawn).
   */
  editStall(b: Building, x: number, y: number): string | Station[] {
    if (b.kind !== 'market' || !b.plan || !b.shop) return 'Not a market';
    const old = b.plan.stations;
    const k = old.findIndex((q) => q.x === x && q.y === y);
    const machines = old.map((q) => ({ x: q.x, y: q.y }));
    if (k >= 0) {
      if (old.length <= 1) return 'A market needs at least one stall';
      machines.splice(k, 1);
    } else {
      if (wallOf(b, x, y) === -1) return 'Stalls stand along the edge, not in a corner';
      if (b.doors.some((d) => Math.abs(d.x - x) + Math.abs(d.y - y) <= 1)) return 'Too close to a gateway';
      const max = maxMachines('market', b);
      if (old.length >= max) return `Room for ${max} stalls at this size`;
      if (this.totals[Item.Wood] < STALL_COST) return `A stall needs ${STALL_COST} wood`;
      machines.push({ x, y });
    }
    const plan = planRoom({ kind: 'market', x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot, doors: b.doors, machines, shelves: null, furnish: 0 });
    if (k < 0 && plan.stations.length <= old.length) return 'No room to stand in front of it';
    if (k < 0) this.consume(Item.Wood, STALL_COST);
    // Each stall keeps its goods and settings where it stands; a removed stall's goods go to the stores.
    const byPos = new Map(old.map((q, j) => [q.y * this.W + q.x, b.stalls[j]]));
    if (k >= 0) {
      const gone = b.stalls[k];
      if (gone?.item && gone.stock >= 1) this.drop(this.stallStand(b, k), gone.item, Math.floor(gone.stock));
    }
    b.plan = plan;
    b.shop.stations = plan.stations;
    b.stalls = plan.stations.map((q) => byPos.get(q.y * this.W + q.x) ?? newStall());
    this.refreshStalls(b);
    return old;
  }

  /** What townsfolk pay for one of a good at a stall. */
  stallPrice(item: number): number {
    return Math.max(0.5, (ITEM_VALUE[item] ?? 1) * STALL_PRICE);
  }

  // ---------- goods ----------

  /** Space left on a stockpile tile for an item, counting promised deliveries. */
  spaceFor(i: number, it: Item): number {
    if (this.stockpileAt[i] < 0 || (!this.shelfAt[i] && this.blockedForStorage(i))) return 0;
    const t = this.itemType[i];
    if (t !== Item.None && t !== it) return 0;
    if (t === Item.None && this.incoming[i] > 0 && this.pendingType[i] !== it) return 0;
    return this.capOf(i) - this.itemAmt[i] - this.incoming[i];
  }

  /** How many goods a storage tile holds. */
  capOf(i: number): number {
    return this.shelfAt[i] ? SHELF_CAPACITY : TILE_CAPACITY;
  }

  private blockedForStorage(i: number): boolean {
    const g = this.map.ground[i];
    return g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain || this.map.feature[i] !== Feature.None;
  }

  /** Nearest stockpile tile (by straight distance) with room for this item. */
  findStorage(fromX: number, fromY: number, it: Item): number {
    let best = -1;
    let bestD = Infinity;
    for (const s of this.stockpiles) {
      for (let y = s.y; y < s.y + s.h; y++) {
        for (let x = s.x; x < s.x + s.w; x++) {
          const i = y * this.W + x;
          if (this.spaceFor(i, it) <= 0) continue;
          // Prefer topping up a pile of the same item over starting a new one, and shelves indoors.
          const d = (x - fromX) ** 2 + (y - fromY) ** 2 - (this.itemType[i] === it ? 4 : 0) - (this.shelfAt[i] ? 9 : 0);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    return best;
  }

  /** Nearest tile holding an item that isn't already spoken for. inStock: only stockpiles. */
  findItem(fromX: number, fromY: number, match: (it: number) => boolean, inStock: boolean): number {
    let best = -1;
    let bestD = Infinity;
    const scan = (i: number, x: number, y: number): void => {
      if (!match(this.itemType[i]) || this.itemAmt[i] <= this.outgoing[i]) return;
      const d = (x - fromX) ** 2 + (y - fromY) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    };
    if (inStock) {
      for (const s of this.stockpiles) for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) scan(y * this.W + x, x, y);
    } else {
      for (const i of this.loose) scan(i, i % this.W, Math.floor(i / this.W));
    }
    return best;
  }

  /** Tiles with goods lying outside any stockpile. */
  readonly loose = new Set<number>();

  findFood(fromX: number, fromY: number): number {
    return this.findItem(fromX, fromY, isFood, true);
  }

  /** Puts goods on a tile: stacks if the same kind, else spills to a free neighbour. */
  drop(i: number, it: number, amt: number): void {
    if (amt <= 0 || it === Item.None) return;
    const tryTile = (j: number): boolean => {
      if (j < 0 || j >= this.W * this.H) return false;
      const g = this.map.ground[j];
      if (g === Ground.DeepWater || g === Ground.Mountain) return false;
      if (this.itemType[j] !== Item.None && this.itemType[j] !== it) return false;
      if (this.stockpileAt[j] >= 0 && this.itemAmt[j] + amt + this.incoming[j] > this.capOf(j)) return false;
      this.itemType[j] = it;
      this.itemAmt[j] += amt;
      this.totals[it] += amt;
      if (this.stockpileAt[j] < 0) this.loose.add(j);
      return true;
    };
    if (tryTile(i)) return;
    for (let r = 1; r < 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = (i % this.W) + dx;
          const y = Math.floor(i / this.W) + dy;
          if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
          if (tryTile(y * this.W + x)) return;
        }
      }
    }
  }

  /** Takes up to amt goods from a tile; returns how many were taken. */
  take(i: number, amt: number): number {
    const n = Math.min(amt, this.itemAmt[i]);
    if (n <= 0) return 0;
    this.itemAmt[i] -= n;
    this.totals[this.itemType[i]] -= n;
    if (this.itemAmt[i] === 0) {
      this.itemType[i] = Item.None;
      this.loose.delete(i);
    }
    return n;
  }

  /** Stores goods into a stockpile tile (the delivery a hauler promised). */
  store(i: number, it: number, amt: number): number {
    const room = this.capOf(i) - this.itemAmt[i];
    if (this.stockpileAt[i] < 0 || (this.itemType[i] !== Item.None && this.itemType[i] !== it) || room <= 0) return 0;
    const n = Math.min(room, amt);
    this.itemType[i] = it;
    this.itemAmt[i] += n;
    this.totals[it] += n;
    return n;
  }

  foodTotal(): number {
    let n = 0;
    for (const f of FOODS) n += this.totals[f];
    return n;
  }

  // ---------- harvesting ----------

  /** What harvesting a tile gives right now, or null if nothing (bare bush, no feature). */
  harvestYield(i: number, kind: ZoneKind | 'clear'): { item: Item; amount: number; seconds: number; removes: boolean } | null {
    if (kind === 'fishing') return this.isShore(i) && !this.fishFrozen() ? { item: Item.Fish, amount: 2, seconds: 55, removes: false } : null;
    if (kind === 'farm') return null;
    const f = this.map.feature[i] as Feature;
    // Bare clay soil in a quarry is dug for clay.
    if (!f && kind === 'quarry' && this.map.ground[i] === Ground.Clay) return { item: Item.Clay, amount: 3, seconds: 16, removes: false };
    if (!f) return null;
    const ripe = this.season === Season.Summer || this.season === Season.Autumn || this.map.biome.winter < 0.1;
    const grown = this.regrowDay[i] <= this.today;
    if (kind === 'logging' || kind === 'clear') {
      if (isTree(f)) return { item: Item.Wood, amount: f === Feature.DeadTree ? 2 : 4, seconds: 22, removes: true };
      if (kind === 'clear') {
        if (f === Feature.Boulder) return { item: Item.Stone, amount: 6, seconds: 25, removes: true };
        return { item: Item.None, amount: 0, seconds: 5, removes: true }; // bushes, reeds, ferns
      }
      return null;
    }
    if (kind === 'gathering') {
      if (f === Feature.BerryBush && ripe && grown) return { item: Item.Berries, amount: 4, seconds: 9, removes: false };
      if (f === Feature.FruitTree && ripe && grown) return { item: Item.Fruit, amount: 5, seconds: 12, removes: false };
      return null;
    }
    if (kind === 'quarry') {
      if (f === Feature.Boulder) return { item: Item.Stone, amount: 5, seconds: 20, removes: this.uses[i] >= 2 };
      if (f === Feature.StoneDeposit) return { item: Item.Stone, amount: 4, seconds: 18, removes: false };
      if (f === Feature.IronDeposit) return { item: Item.Ore, amount: 3, seconds: 26, removes: false };
      return null;
    }
    return null;
  }

  /** Applies a finished harvest to the land. Returns true if the map's look changed. */
  harvested(i: number, kind: ZoneKind | 'clear'): boolean {
    const y = this.harvestYield(i, kind);
    if (!y) return false;
    this.uses[i]++;
    if (y.removes) {
      this.map.feature[i] = Feature.None;
      this.uses[i] = 0;
      this.changedTiles.push(i);
      return true;
    }
    if (kind === 'gathering') this.regrowDay[i] = this.today + 15; // a season to regrow
    return false;
  }

  /** Nearest unclaimed tile in a zone that can be harvested now. */
  findHarvest(z: Zone, fromX: number, fromY: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let y = z.y; y < z.y + z.h; y++) {
      for (let x = z.x; x < z.x + z.w; x++) {
        const i = y * this.W + x;
        if (this.claimedBy[i] >= 0 || (!this.map.feature[i] && z.kind !== 'fishing' && !(z.kind === 'quarry' && this.map.ground[i] === Ground.Clay))) continue;
        if (!this.harvestYield(i, z.kind)) continue;
        const d = (x - fromX) ** 2 + (y - fromY) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return best;
  }

  /** How many harvestable tiles a zone still has. */
  harvestLeft(z: Zone): number {
    let n = 0;
    for (let y = z.y; y < z.y + z.h; y++) {
      for (let x = z.x; x < z.x + z.w; x++) {
        const i = y * this.W + x;
        if (z.kind === 'farm' ? this.farmTask(i) : this.harvestYield(i, z.kind)) n++;
      }
    }
    return n;
  }

  // ---------- construction ----------

  siteStage(s: Site): 'clearing' | 'materials' | 'building' {
    if (this.siteFeaturesLeft(s) > 0) return 'clearing';
    for (const [k, v] of Object.entries(s.need)) if ((s.delivered[Number(k) as Item] ?? 0) < (v as number)) return 'materials';
    return 'building';
  }

  siteFeaturesLeft(s: Site): number {
    return this.siteClearTiles(s).length;
  }

  /** Materials still to be brought, not counting what is already on its way. */
  siteShortfall(s: Site, it: Item): number {
    return (s.need[it] ?? 0) - (s.delivered[it] ?? 0) - (s.incoming[it] ?? 0);
  }

  siteProgress(s: Site): { cleared: number; materials: number; construction: number } {
    const left = this.siteFeaturesLeft(s);
    let need = 0;
    let got = 0;
    for (const [k, v] of Object.entries(s.need)) {
      need += v as number;
      got += Math.min(v as number, s.delivered[Number(k) as Item] ?? 0);
    }
    return {
      cleared: s.clearTotal ? 1 - left / s.clearTotal : 1,
      materials: need ? got / need : 1,
      construction: Math.min(1, s.work / s.workNeeded),
    };
  }

  /** Turns a finished site into a building. */
  complete(s: Site): Building {
    this.sites.splice(this.sites.indexOf(s), 1);
    this.paint(this.siteAt, s, -1);
    const plan = isWalledKind(s.kind) ? sitePlan(s) : null;
    const lay: HouseLayout = plan ?? { door: { x: s.x, y: s.y }, beds: [], hearth: null, table: null };
    let shop: Shop | null = null;
    if (isShopKind(s.kind)) {
      const recipe = isQueueKind(s.kind) ? -2 : s.kind === 'bath' ? BATH_RECIPE : s.kind === 'market' ? MARKET_RECIPE : s.kind === 'eatery' ? EATERY_RECIPE : s.kind === 'tavern' ? TAVERN_RECIPE : s.kind === 'hospital' ? HOSPITAL_RECIPE : s.kind === 'grave' ? GRAVE_RECIPE : RECIPES.findIndex((rc) => rc.kind === s.kind);
      shop = {
        recipe,
        wanted: s.kind === 'jail' || s.kind === 'barracks' || s.kind === 'training' || s.kind === 'market' || s.kind === 'grave' ? 0 : s.kind === 'watch' ? 2 : 1,
        workers: [],
        input: 0,
        output: 0,
        stations: lay.stations ?? [],
        queue: CRAFTS.map(() => 0),
        stock: new Array<number>(ITEM_COUNT).fill(0),
        made: new Array<number>(ITEM_COUNT).fill(0),
        users: 0,
      };
    }
    let pen: Pen | null = null;
    if (s.kind === 'pen') {
      const pl = layoutPen(s, s.rot);
      lay.door = pl.gate;
      pen = { species: s.species ?? 0, keep: 6, wanted: 1, workers: [], feed: 0, products: 0, hungryDays: 0, fed: true, gate: pl.gate, trough: pl.trough };
    }
    const b: Building = { id: s.id, kind: s.kind, x: s.x, y: s.y, w: s.w, h: s.h, rot: s.rot, beds: lay.beds, door: lay.door, hearth: lay.hearth, table: lay.table, heated: false, pen, shop, plan, doors: plan?.doors ?? [], material: 0, stalls: [] };
    if (s.kind === 'market') b.stalls = (plan?.stations ?? []).map(() => newStall());
    if (s.kind === 'grave') b.graves = (plan?.stations ?? []).map(() => null);
    this.buildings.push(b);
    this.paint(this.buildingAt, s, b.id);
    if (plan && s.kind === 'store') {
      b.haul = { wanted: 1, workers: [] };
      // The shelves become storage, holding more than goods on the ground.
      const st: Stockpile = { x: s.x, y: s.y, w: s.w, h: s.h, id: this.nextId++, shelf: b.id };
      this.stockpiles.push(st);
      for (const q of plan.shelves) {
        const i = q.y * this.W + q.x;
        this.stockpileAt[i] = st.id;
        this.shelfAt[i] = 1;
        if (this.loose.has(i)) this.loose.delete(i);
      }
    }
    this.version++;
    return b;
  }

  // ---------- farming ----------

  /** The next job on a farm tile, or null if it needs nothing now. */
  farmTask(i: number): { kind: FarmWork; seconds: number } | null {
    if (!isFarmable(this.map.ground[i])) return null;
    if (this.map.feature[i]) {
      const y = this.harvestYield(i, 'clear');
      return y ? { kind: 'clear', seconds: y.seconds } : null;
    }
    const frozen = this.season === Season.Winter && this.map.biome.winter >= 0.4;
    const c = this.crop[i];
    if (c === 0) return frozen ? null : { kind: 'till', seconds: 10 };
    if (c === 1) return this.canSow(this.zoneCropAt(i)) ? { kind: 'plant', seconds: 6 } : null;
    if (this.blight[i]) return { kind: 'cull', seconds: 7 };
    if (this.growth[i] >= 1) return { kind: 'harvest', seconds: 9 };
    if (this.weeds[i] >= 0.5 && this.growth[i] < 0.92) return { kind: 'tend', seconds: 5 };
    return null;
  }

  /** The crop the farm zone over a tile wants sown. */
  zoneCropAt(i: number): number {
    const z = this.zoneAt[i] >= 0 ? this.zoneById(this.zoneAt[i]) : undefined;
    return z?.crop ?? 0;
  }

  /** Sowing season: spring and summer, or any time but winter in mild lands. */
  canSow(crop = 0): boolean {
    if (this.map.biome.winter < 0.1) return this.season !== Season.Winter || crop !== 0;
    if (this.season === Season.Spring) return true;
    // Late sowing still ripens before winter only in milder lands; clover and greens are quicker.
    if (this.season === Season.Summer) return this.map.biome.winter < (crop === 0 ? 0.5 : 0.75);
    return this.season === Season.Autumn && crop === 2 && this.map.biome.winter < 0.35;
  }

  /** What a farm tile gives at harvest. */
  cropYield(i: number): number {
    const spec = CROPS[this.cropType[i]];
    return Math.max(1, Math.round((spec.base + spec.perFertility * (this.map.fertility[i] / 255)) * (0.4 + 0.6 * this.soil[i])));
  }

  /** Applies finished farm work. Returns goods produced (to carry), if any. */
  farmDone(i: number, kind: FarmWork): { item: Item; amount: number; landChanged: boolean } | null {
    if (kind === 'clear') {
      const y = this.harvestYield(i, 'clear');
      const changed = this.harvested(i, 'clear');
      return y ? { item: y.item, amount: y.amount, landChanged: changed } : null;
    }
    if (kind === 'till') this.crop[i] = 1;
    else if (kind === 'plant') {
      this.crop[i] = 2;
      this.growth[i] = 0;
      this.weeds[i] = 0;
      this.cropType[i] = this.zoneCropAt(i);
    } else if (kind === 'tend') this.weeds[i] = 0;
    else if (kind === 'cull') {
      // Pull the sick plants and burn them; the soil is left tilled.
      this.blight[i] = 0;
      this.crop[i] = 1;
      this.growth[i] = 0;
      this.weeds[i] = 0;
    }
    else if (kind === 'harvest' && this.crop[i] === 2 && this.growth[i] >= 1) {
      const amount = this.cropYield(i);
      const spec = CROPS[this.cropType[i]];
      this.soil[i] = Math.max(0.25, Math.min(1, this.soil[i] - spec.drain));
      this.crop[i] = 1;
      this.growth[i] = 0;
      this.weeds[i] = 0;
      this.cropVersion++;
      // Wheat leaves its stalks: straw for beds, bundled and left for the haulers.
      if (spec.item === Item.Grain) this.drop(i, Item.Straw, Math.max(1, Math.round(amount * 0.5)));
      return { item: spec.item, amount, landChanged: false };
    }
    this.cropVersion++;
    return null;
  }

  /** Bumped when farm tiles change stage, so the renderer redraws them. */
  cropVersion = 0;

  /** Grows crops and weeds: call every simulation step. */
  growCrops(dt: number): void {
    const cold = this.map.biome.winter;
    const winter = this.season === Season.Winter;
    const rate = winter ? (cold < 0.1 ? 0.5 : 0) : this.season === Season.Autumn ? 0.7 : 1;
    if (!rate) return;
    const day = dt / DAY_SECONDS;
    for (const z of this.zones) {
      if (z.kind !== 'farm') continue;
      for (let y = z.y; y < z.y + z.h; y++) {
        for (let x = z.x; x < z.x + z.w; x++) {
          const i = y * this.W + x;
          if (this.crop[i] !== 2 || this.growth[i] >= 1 || this.blight[i]) continue;
          const before = Math.floor(this.growth[i] * 4);
          const spec = CROPS[this.cropType[i]];
          const weedy = this.weeds[i] >= 0.5 ? 0.5 : 1;
          const land = (0.55 + 0.75 * (this.map.fertility[i] / 255)) * (0.6 + 0.4 * this.soil[i]);
          this.growth[i] = Math.min(1, this.growth[i] + (day / spec.days) * rate * land * weedy);
          this.weeds[i] = Math.min(1, this.weeds[i] + day * rate * (0.12 + 0.06 * hashTile(i)));
          if (Math.floor(this.growth[i] * 4) !== before) this.cropVersion++;
        }
      }
    }
  }

  /** Nearest unclaimed farm tile with work to do. */
  findFarmWork(z: Zone, fromX: number, fromY: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let y = z.y; y < z.y + z.h; y++) {
      for (let x = z.x; x < z.x + z.w; x++) {
        const i = y * this.W + x;
        if (this.claimedBy[i] >= 0) continue;
        const t = this.farmTask(i);
        if (!t) continue;
        // Harvest first, then weeding, sowing, tilling, so food comes in before the land is worked.
        const pri = t.kind === 'cull' ? -400 : t.kind === 'harvest' ? -200 : t.kind === 'tend' ? -100 : t.kind === 'plant' ? -60 : 0;
        const d = (x - fromX) ** 2 + (y - fromY) ** 2 + pri;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return best;
  }

  /** A farm's state, for its card. */
  farmStats(z: Zone): { wild: number; tilled: number; growing: number; ripe: number; weedy: number; blighted: number; soil: number; growth: number } {
    let blighted = 0;
    let wild = 0;
    let tilled = 0;
    let growing = 0;
    let ripe = 0;
    let weedy = 0;
    let soil = 0;
    let growth = 0;
    let n = 0;
    for (let y = z.y; y < z.y + z.h; y++) {
      for (let x = z.x; x < z.x + z.w; x++) {
        const i = y * this.W + x;
        if (!isFarmable(this.map.ground[i])) continue;
        n++;
        soil += this.soil[i];
        const c = this.crop[i];
        if (c === 2 && this.blight[i]) blighted++;
        if (c === 0) wild++;
        else if (c === 1) tilled++;
        else if (this.growth[i] >= 1) ripe++;
        else {
          growing++;
          growth += this.growth[i];
          if (this.weeds[i] >= 0.5) weedy++;
        }
      }
    }
    return { wild, tilled, growing, ripe, weedy, blighted, soil: n ? soil / n : 1, growth: growing ? growth / growing : 0 };
  }

  // ---------- fishing ----------

  isShore(i: number): boolean {
    const g = this.map.ground[i];
    if (g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain) return false;
    const x = i % this.W;
    const y = Math.floor(i / this.W);
    const water = (j: number): boolean => this.map.ground[j] === Ground.ShallowWater || this.map.ground[j] === Ground.DeepWater;
    return (x > 0 && water(i - 1)) || (x < this.W - 1 && water(i + 1)) || (y > 0 && water(i - this.W)) || (y < this.H - 1 && water(i + this.W));
  }

  // ---------- water ----------

  /** Shore tiles beside fresh water, bucketed by 16 x 16 tile cells for a quick nearest search. */
  private shoreCells: Map<number, number[]> | null = null;

  /** Rivers and lakes freeze over in hard winters: then only wells give water. */
  waterFrozen(): boolean {
    return this.season === Season.Winter && this.map.biome.winter >= 0.55;
  }

  /** How pleasant the street around a point is: decorations nearby, fading with distance. Flowers are bare in winter. */
  beautyAt(x: number, y: number): number {
    let sum = 0;
    for (const b of this.buildings) {
      if (!isDecorKind(b.kind)) continue;
      const d = DECOR[b.kind];
      const dist = Math.hypot(b.x + 0.5 - x, b.y + 0.5 - y);
      if (dist >= d.range) continue;
      const k = b.kind === 'flowers' && this.season === Season.Winter ? 0.3 : 1;
      sum += d.beauty * k * (dist < d.range * 0.5 ? 1 : 2 - (2 * dist) / d.range);
    }
    return sum;
  }

  /** Whether a torch lights the ground here (7 tiles). */
  litAt(x: number, y: number): boolean {
    for (const b of this.buildings) if (b.kind === 'torch' && (b.x + 0.5 - x) ** 2 + (b.y + 0.5 - y) ** 2 < 49) return true;
    return false;
  }

  wells(): Building[] {
    return this.buildings.filter((b) => isWaterKind(b.kind));
  }

  /** The nearest bathhouse with an attendant and a free tub, within a walk, or null. */
  findBath(fromX: number, fromY: number): Building | null {
    let best: Building | null = null;
    let bestD = 90;
    for (const b of this.buildings) {
      const sh = b.shop;
      if (b.kind !== 'bath' || !sh || !sh.workers.length || sh.users >= sh.stations.length) continue;
      const d = Math.hypot(b.x + b.w / 2 - fromX, b.y + b.h / 2 - fromY);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  /** The nearest place to drink, from wells and (unless frozen) shores: its tile and whether it is a well. */
  findWater(fromX: number, fromY: number): { tile: number; well: boolean } | null {
    let best = -1;
    let bestD = Infinity;
    let well = false;
    for (const b of this.buildings) {
      if (!isWaterKind(b.kind)) continue;
      // A well is worth a longer walk than muddy river water.
      const d = Math.hypot(b.x + 0.5 - fromX, b.y + 0.5 - fromY) * 0.7;
      if (d < bestD) {
        bestD = d;
        best = b.y * this.W + b.x;
        well = true;
      }
    }
    if (this.waterFrozen()) return best >= 0 ? { tile: best, well } : null;
    if (!this.shoreCells) {
      this.shoreCells = new Map();
      for (let y = 0; y < this.H; y++) {
        for (let x = 0; x < this.W; x++) {
          const i = y * this.W + x;
          if (!this.isShore(i) || this.map.ground[i] === Ground.Mountain) continue;
          const k = (y >> 4) * 1024 + (x >> 4);
          let list = this.shoreCells.get(k);
          if (!list) this.shoreCells.set(k, (list = []));
          list.push(i);
        }
      }
    }
    const cx = Math.floor(fromX) >> 4;
    const cy = Math.floor(fromY) >> 4;
    for (let r = 0; r < 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const list = this.shoreCells.get((cy + dy) * 1024 + cx + dx);
          if (!list) continue;
          for (const i of list) {
            if (this.buildingAt[i] >= 0 || this.siteAt[i] >= 0) continue;
            const d = Math.hypot((i % this.W) + 0.5 - fromX, Math.floor(i / this.W) + 0.5 - fromY);
            if (d < bestD) {
              bestD = d;
              best = i;
              well = false;
            }
          }
        }
      }
      // Anything found in this ring beats what the next rings can offer.
      if (best >= 0 && bestD < r * 16) break;
    }
    return best >= 0 ? { tile: best, well } : null;
  }

  /** Fish are scarce under ice. */
  fishFrozen(): boolean {
    return this.season === Season.Winter && this.map.biome.winter >= 0.7;
  }

  // ---------- each new day ----------

  /** Daily upkeep: firewood for houses and the camp fire in cold winters, crops killed by frost. */
  newDay(day: number, people = 0): { burned: number; short: number } | null {
    if (day === this.lastDay) return null;
    // The unburied dead don't lie forever: after some days the wild takes them.
    const gone = this.bodies.filter((q) => q.carrier < 0 && day - q.day >= BODY_DAYS);
    if (gone.length) {
      this.bodies = this.bodies.filter((q) => !gone.includes(q));
      this.news.push({ text: `${gone.length === 1 ? `The body of ${gone[0].name} was` : `${gone.length} bodies were`} never buried, and the wild has taken ${gone.length === 1 ? 'it' : 'them'}. Build a graveyard (City ▸ Graveyard).`, bad: true, x: gone[0].x, y: gone[0].y });
    }
    this.spoiledYesterday = this.spoiled;
    this.spoiled = new Array(ITEM_COUNT).fill(0);
    const first = this.lastDay < 0;
    this.lastDay = day;
    const biome = this.map.biome;
    const wasCold = this.cold;
    this.cold = this.season === Season.Winter && biome.winter >= 0.2;
    if (this.cold && !wasCold && !first && biome.winter >= 0.4) {
      // The first frost kills what is still in the fields.
      for (let i = 0; i < this.crop.length; i++) if (this.crop[i] === 2) this.crop[i] = 1;
      this.blight.fill(0);
      this.cropVersion++;
    }
    if (!first) this.blightDay();
    // Fields left fallow slowly recover.
    for (const z of this.zones) {
      if (z.kind !== 'farm') continue;
      for (let y = z.y; y < z.y + z.h; y++) {
        for (let x = z.x; x < z.x + z.w; x++) {
          const i = y * this.W + x;
          if (this.crop[i] !== 2 && this.soil[i] < 1) this.soil[i] = Math.min(1, this.soil[i] + 0.012);
        }
      }
    }
    // An evening cup of ale for one in six; warm cloth in cold winters for one in twenty.
    if (people > 0) {
      const ale = this.aleRation ? Math.ceil(people / 6) : 0;
      this.merry = ale > 0 && this.consume(Item.Ale, ale) >= ale;
      const cloth = this.cold ? Math.ceil(people / 20) : 0;
      this.clothed = cloth > 0 && this.consume(Item.Cloth, cloth) >= cloth;
    }
    if (!this.cold) {
      for (const b of this.buildings) b.heated = false;
      this.campHeated = false;
      return null;
    }
    const perHouse = Math.max(1, Math.round((1 + biome.winter * 2) * (1 - this.research.bonus('firewood'))));
    let burned = 0;
    let short = 0;
    for (const b of this.buildings) {
      if (b.kind !== 'house') continue;
      // Stone and brick walls hold the heat: a quarter less wood for each step.
      const want = Math.max(1, Math.round(perHouse * (1 - 0.25 * b.material)));
      const got = this.consume(Item.Wood, want);
      burned += got;
      b.heated = got >= want;
      if (!b.heated) short++;
    }
    const fire = this.consume(Item.Wood, 1);
    burned += fire;
    this.campHeated = fire >= 1;
    return { burned, short };
  }

  /** Goods spoiled, rusted or rotted away today and yesterday, by item. */
  spoiled: number[] = new Array(ITEM_COUNT).fill(0);
  spoiledYesterday: number[] = new Array(ITEM_COUNT).fill(0);

  /**
   * Goods decay as time passes (days: the share of a day gone by): fast for loose goods,
   * slower in a stockyard, slowest on a warehouse's shelves. Food keeps better in winter cold.
   */
  decay(days: number): void {
    const winter = this.season === Season.Winter ? (this.map.biome.winter >= 0.2 ? 0.4 : 0.7) : 1;
    const rot = (i: number, mul: number): void => {
      const it = this.itemType[i];
      const r = DECAY[it as Item];
      if (!r) return;
      const loss = this.itemAmt[i] * r * mul * days * (isFood(it) ? winter : 1);
      const n = Math.floor(loss) + (this.rand() < loss - Math.floor(loss) ? 1 : 0);
      if (n > 0) this.spoiled[it] += this.take(i, n);
    };
    for (const i of [...this.loose]) rot(i, DECAY_LOOSE);
    for (const s of this.stockpiles) {
      for (let y = s.y; y < s.y + s.h; y++) {
        for (let x = s.x; x < s.x + s.w; x++) {
          const i = y * this.W + x;
          if (this.itemAmt[i]) rot(i, this.shelfAt[i] ? DECAY_SHELF : 1);
        }
      }
    }
  }

  /** A shelf in this warehouse with room for the item, or -1. */
  findShelf(b: Building, it: Item): number {
    let best = -1;
    let bestRoom = 0;
    for (const q of b.plan?.shelves ?? []) {
      const i = q.y * this.W + q.x;
      const room = this.spaceFor(i, it);
      if (room <= 0) continue;
      // Top up a shelf of the same goods before starting an empty one.
      const score = room + (this.itemType[i] === it ? 100 : 0);
      if (score > bestRoom) {
        bestRoom = score;
        best = i;
      }
    }
    return best;
  }

  /** The open-yard pile of perishable goods that most needs moving indoors, if this warehouse has room for it. */
  findYardPerishable(b: Building, fromX: number, fromY: number): number {
    let best = -1;
    let bestScore = 0;
    for (const s of this.stockpiles) {
      if (s.shelf !== undefined) continue;
      for (let y = s.y; y < s.y + s.h; y++) {
        for (let x = s.x; x < s.x + s.w; x++) {
          const i = y * this.W + x;
          const it = this.itemType[i];
          if (!it || !perishable(it) || this.itemAmt[i] <= this.outgoing[i]) continue;
          const score = (DECAY[it as Item] ?? 0) * 1000 / (10 + Math.sqrt((x - fromX) ** 2 + (y - fromY) ** 2));
          if (score > bestScore && this.findShelf(b, it) >= 0) {
            bestScore = score;
            best = i;
          }
        }
      }
    }
    return best;
  }

  private rand(): number {
    let x = this.blightRng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.blightRng = x >>> 0;
    return this.blightRng / 4294967296;
  }

  /** Blighted tiles on all farms. */
  blightCount(): number {
    let n = 0;
    for (const z of this.zones) {
      if (z.kind !== 'farm') continue;
      for (let y = z.y; y < z.y + z.h; y++) for (let x = z.x; x < z.x + z.w; x++) if (this.blight[y * this.W + x]) n++;
    }
    return n;
  }

  /**
   * Crop blight, once a day: it creeps to neighbouring plants of the same crop, and now and
   * then breaks out on its own (more often on big fields of one crop). Farmers pull blighted
   * plants before anything else, which stops it.
   */
  blightDay(): void {
    const W = this.W;
    const sick: number[] = [];
    const sown: number[] = [];
    for (const z of this.zones) {
      if (z.kind !== 'farm') continue;
      for (let y = z.y; y < z.y + z.h; y++) {
        for (let x = z.x; x < z.x + z.w; x++) {
          const i = y * W + x;
          if (this.crop[i] !== 2) {
            this.blight[i] = 0;
            continue;
          }
          if (this.blight[i]) sick.push(i);
          else sown.push(i);
        }
      }
    }
    let spread = 0;
    for (const i of sick) {
      const x = i % W;
      const y = Math.floor(i / W);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= this.H) continue;
        const j = ny * W + nx;
        if (this.crop[j] === 2 && !this.blight[j] && this.cropType[j] === this.cropType[i] && this.rand() < 0.3 * this.threat) {
          this.blight[j] = 1;
          spread++;
        }
      }
    }
    if (spread) this.cropVersion++;
    // A new outbreak: never in winter, and rarely on small plots.
    if (sick.length || this.season === Season.Winter || sown.length < 24) return;
    const chance = Math.min(0.05, sown.length / 4000) * this.threat;
    if (this.rand() >= chance) return;
    const seed = sown[Math.floor(this.rand() * sown.length)];
    const kind = this.cropType[seed];
    const sx = seed % W;
    const sy = Math.floor(seed / W);
    let hit = 0;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const nx = sx + dx;
        const ny = sy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= this.H) continue;
        const j = ny * W + nx;
        if (this.crop[j] === 2 && this.cropType[j] === kind && (j === seed || this.rand() < 0.5 - Math.hypot(dx, dy) * 0.08)) {
          this.blight[j] = 1;
          hit++;
        }
      }
    }
    this.cropVersion++;
    this.news.push({ text: `Blight! ${CROPS[kind].name} is rotting in the fields (${hit} plants). Farmers will pull the sick plants.`, bad: true, x: sx, y: sy });
  }

  /** Takes goods straight out of storage (used for firewood). Returns how many were found. */
  consume(it: Item, n: number): number {
    let got = 0;
    for (const s of this.stockpiles) {
      for (let y = s.y; y < s.y + s.h && got < n; y++) {
        for (let x = s.x; x < s.x + s.w && got < n; x++) {
          const i = y * this.W + x;
          if (this.itemType[i] !== it) continue;
          got += this.take(i, Math.min(n - got, this.itemAmt[i] - this.outgoing[i]));
        }
      }
    }
    return got;
  }

  /** Recounts all stored goods (used after loading or as a safety net). */
  recount(): void {
    this.totals.fill(0);
    for (let i = 0; i < this.itemAmt.length; i++) if (this.itemAmt[i]) this.totals[this.itemType[i]] += this.itemAmt[i];
  }
}

