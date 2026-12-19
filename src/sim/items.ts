/** Goods that can be carried and stored. One byte each; 0 is nothing. */
export enum Item {
  None = 0,
  Wood = 1,
  Stone = 2,
  Rations = 3,
  Berries = 4,
  Fruit = 5,
}
export const ITEM_COUNT = 6;

export const ITEM_NAMES: Record<number, string> = {
  [Item.None]: '',
  [Item.Wood]: 'Wood',
  [Item.Stone]: 'Stone',
  [Item.Rations]: 'Rations',
  [Item.Berries]: 'Berries',
  [Item.Fruit]: 'Fruit',
};

export const FOODS: readonly Item[] = [Item.Rations, Item.Berries, Item.Fruit];
export const isFood = (it: number): boolean => it === Item.Rations || it === Item.Berries || it === Item.Fruit;

/** How many of one item a single stockpile tile holds. */
export const TILE_CAPACITY = 40;
/** How many items a person carries at once. */
export const CARRY = 8;
