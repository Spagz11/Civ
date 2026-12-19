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
}
export const ITEM_COUNT = 16;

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
};

/** Goods that can be traded, in the order the trade panel lists them. */
export const TRADE_GOODS: readonly Item[] = [
  Item.Wood, Item.Stone, Item.Grain, Item.Vegetables, Item.Rations, Item.Meat, Item.Fish, Item.Milk, Item.Eggs,
  Item.Berries, Item.Fruit, Item.Fodder, Item.Wool, Item.Ale, Item.Cloth,
];

/** What people eat, in the order they reach for it: things that spoil first. */
export const FOODS: readonly Item[] = [Item.Milk, Item.Eggs, Item.Fish, Item.Meat, Item.Berries, Item.Fruit, Item.Vegetables, Item.Rations, Item.Grain];
const FOOD_SET = new Set<number>(FOODS);
export const isFood = (it: number): boolean => FOOD_SET.has(it);

/** What farm animals eat, best first. Grain and vegetables are shared with people. */
export const FEEDS: readonly Item[] = [Item.Fodder, Item.Vegetables, Item.Grain];
const FEED_SET = new Set<number>(FEEDS);
export const isFeed = (it: number): boolean => FEED_SET.has(it);

/** How many of one item a single stockpile tile holds. */
export const TILE_CAPACITY = 40;
/** How many items a person carries at once. */
export const CARRY = 8;
