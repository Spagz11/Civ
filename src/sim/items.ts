/** Goods that can be carried and stored. One byte each; 0 is nothing. */
export enum Item {
  None = 0,
  Wood = 1,
  Stone = 2,
  Rations = 3,
  Berries = 4,
  Fruit = 5,
  Grain = 6,
  Fish = 7,
  Vegetables = 8,
  Meat = 9,
  Milk = 10,
  Eggs = 11,
  Fodder = 12,
  Wool = 13,
  Ale = 14,
  Cloth = 15,
  Straw = 16,
  Hide = 17,
  Leather = 18,
  Ore = 19,
  Iron = 20,
  Clay = 21,
  Bricks = 22,
  WoodSword = 23,
  Spear = 24,
  Bow = 25,
  IronSword = 26,
  LeatherArmor = 27,
  IronArmor = 28,
  StrawBed = 29,
  WoolBed = 30,
}
export const ITEM_COUNT = 31;

export const ITEM_NAMES: Record<number, string> = {
  [Item.None]: '',
  [Item.Wood]: 'Wood',
  [Item.Stone]: 'Stone',
  [Item.Rations]: 'Rations',
  [Item.Berries]: 'Berries',
  [Item.Fruit]: 'Fruit',
  [Item.Grain]: 'Grain',
  [Item.Fish]: 'Fish',
  [Item.Vegetables]: 'Vegetables',
  [Item.Meat]: 'Meat',
  [Item.Milk]: 'Milk',
  [Item.Eggs]: 'Eggs',
  [Item.Fodder]: 'Fodder',
  [Item.Wool]: 'Wool',
  [Item.Ale]: 'Ale',
  [Item.Cloth]: 'Cloth',
  [Item.Straw]: 'Straw',
  [Item.Hide]: 'Hides',
  [Item.Leather]: 'Leather',
  [Item.Ore]: 'Iron ore',
  [Item.Iron]: 'Iron',
  [Item.Clay]: 'Clay',
  [Item.Bricks]: 'Bricks',
  [Item.WoodSword]: 'Wooden swords',
  [Item.Spear]: 'Spears',
  [Item.Bow]: 'Bows',
  [Item.IronSword]: 'Iron swords',
  [Item.LeatherArmor]: 'Leather armour',
  [Item.IronArmor]: 'Iron armour',
  [Item.StrawBed]: 'Straw beds',
  [Item.WoolBed]: 'Wool beds',
};

/** What a unit is worth in coin, before a town's own needs push the price up or down. */
export const ITEM_VALUE: Record<number, number> = {
  [Item.Wood]: 2,
  [Item.Stone]: 2.5,
  [Item.Rations]: 3,
  [Item.Berries]: 1.5,
  [Item.Fruit]: 2,
  [Item.Grain]: 1.6,
  [Item.Fish]: 2,
  [Item.Vegetables]: 1.6,
  [Item.Meat]: 4,
  [Item.Milk]: 2,
  [Item.Eggs]: 2,
  [Item.Fodder]: 0.8,
  [Item.Wool]: 4,
  [Item.Ale]: 7,
  [Item.Cloth]: 12,
  [Item.Straw]: 0.6,
  [Item.Hide]: 3,
  [Item.Leather]: 8,
  [Item.Ore]: 3,
  [Item.Iron]: 10,
  [Item.Clay]: 1,
  [Item.Bricks]: 3,
  [Item.WoodSword]: 6,
  [Item.Spear]: 9,
  [Item.Bow]: 14,
  [Item.IronSword]: 30,
  [Item.LeatherArmor]: 28,
  [Item.IronArmor]: 60,
  [Item.StrawBed]: 6,
  [Item.WoolBed]: 22,
};

/** Goods that can be traded, in the order the trade panel lists them. */
export const TRADE_GOODS: readonly Item[] = [
  Item.Wood, Item.Stone, Item.Grain, Item.Vegetables, Item.Rations, Item.Meat, Item.Fish, Item.Milk, Item.Eggs,
  Item.Berries, Item.Fruit, Item.Fodder, Item.Wool, Item.Ale, Item.Cloth,
  Item.Straw, Item.Hide, Item.Leather, Item.Ore, Item.Iron, Item.Clay, Item.Bricks,
  Item.WoodSword, Item.Spear, Item.Bow, Item.IronSword, Item.LeatherArmor, Item.IronArmor,
];

/** Weapons and armour, kept in storage for soldiers to take up. */
export const WEAPONS: readonly Item[] = [Item.WoodSword, Item.Spear, Item.Bow, Item.IronSword];
export const ARMOURS: readonly Item[] = [Item.LeatherArmor, Item.IronArmor];

/** What people eat, in the order they reach for it: things that spoil first. */
export const FOODS: readonly Item[] = [Item.Milk, Item.Eggs, Item.Fish, Item.Meat, Item.Berries, Item.Fruit, Item.Vegetables, Item.Rations, Item.Grain];
const FOOD_SET = new Set<number>(FOODS);
export const isFood = (it: number): boolean => FOOD_SET.has(it);

/** What farm animals eat, best first. Grain and vegetables are shared with people. */
/** What herders fill troughs with, in order of preference. All but fodder are food for people too. */
export const FEEDS: readonly Item[] = [Item.Fodder, Item.Vegetables, Item.Grain, Item.Berries, Item.Fruit, Item.Rations];
const FEED_SET = new Set<number>(FEEDS);
export const isFeed = (it: number): boolean => FEED_SET.has(it);

/** How many of one item a single stockpile tile holds. */
export const TILE_CAPACITY = 40;
/** How many items a person carries at once. */
export const CARRY = 8;

/**
 * How fast goods spoil, rust or rot: the share lost per day in an open stockyard. Goods lying
 * loose on the ground go twice as fast; on a warehouse's shelves, dry and out of the sun, less
 * than a third as fast. Food keeps longer in the cold of winter. Stone and metal last forever.
 */
export const DECAY: Partial<Record<Item, number>> = {
  [Item.Milk]: 0.22,
  [Item.Fish]: 0.18,
  [Item.Meat]: 0.12,
  [Item.Berries]: 0.1,
  [Item.Eggs]: 0.07,
  [Item.Fruit]: 0.06,
  [Item.Vegetables]: 0.03,
  [Item.Fodder]: 0.015,
  [Item.Hide]: 0.03,
  [Item.Grain]: 0.006,
  [Item.Straw]: 0.008,
  [Item.Rations]: 0.004,
  [Item.Ale]: 0.006,
  [Item.Wood]: 0.002,
  [Item.Wool]: 0.004,
  [Item.Cloth]: 0.003,
  [Item.Leather]: 0.002,
  [Item.WoodSword]: 0.002,
  [Item.Spear]: 0.002,
  [Item.Bow]: 0.003,
  [Item.IronSword]: 0.001,
  [Item.LeatherArmor]: 0.002,
  [Item.IronArmor]: 0.001,
  [Item.StrawBed]: 0.004,
  [Item.WoolBed]: 0.002,
};
export const DECAY_LOOSE = 2;
export const DECAY_SHELF = 0.3;
/** Goods that spoil fast enough to be worth moving indoors. */
export const perishable = (it: number): boolean => (DECAY[it as Item] ?? 0) >= 0.01;
/** A hauler's handcart carries this much. */
export const CART = 16;
