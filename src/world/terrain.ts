/** Ground types: what a tile is made of. Stored as one byte per tile. */
export enum Ground {
  DeepWater = 0,
  ShallowWater = 1,
  Sand = 2,
  Grass = 3,
  Meadow = 4, // dry, open grass
  ForestFloor = 5,
  Marsh = 6,
  Dirt = 7,
  Rock = 8, // stony hills, walkable
  Mountain = 9, // cliffs and peaks, not walkable
  Tundra = 10,
  Clay = 11,
}
export const GROUND_COUNT = 12;

export const GROUND_NAMES: Record<number, string> = {
  [Ground.DeepWater]: 'Deep water',
  [Ground.ShallowWater]: 'Shallow water',
  [Ground.Sand]: 'Sand',
  [Ground.Grass]: 'Grassland',
  [Ground.Meadow]: 'Dry meadow',
  [Ground.ForestFloor]: 'Forest floor',
  [Ground.Marsh]: 'Marsh',
  [Ground.Dirt]: 'Bare earth',
  [Ground.Rock]: 'Stony hills',
  [Ground.Mountain]: 'Mountain',
  [Ground.Tundra]: 'Tundra',
  [Ground.Clay]: 'Clay soil',
};

/** Which ground spills over its neighbours at tile edges (higher wins). */
export const GROUND_BLEND_PRIORITY: Record<number, number> = {
  [Ground.DeepWater]: 0,
  [Ground.ShallowWater]: 1,
  [Ground.Sand]: 2,
  [Ground.Marsh]: 3,
  [Ground.Dirt]: 3,
  [Ground.Clay]: 3,
  [Ground.Meadow]: 4,
  [Ground.Grass]: 5,
  [Ground.Tundra]: 5,
  [Ground.ForestFloor]: 6,
  [Ground.Rock]: 7,
  [Ground.Mountain]: 8,
};

export const isWater = (g: Ground): boolean => g === Ground.DeepWater || g === Ground.ShallowWater;
export const isWalkable = (g: Ground): boolean => g !== Ground.DeepWater && g !== Ground.Mountain;

/** Things standing on a tile: trees, bushes, rocks, deposits. One byte per tile; 0 is none. */
export enum Feature {
  None = 0,
  TreeBroadleaf = 1,
  TreeConifer = 2,
  TreeJungle = 3,
  BerryBush = 4,
  Boulder = 5,
  StoneDeposit = 6,
  IronDeposit = 7,
  CoalDeposit = 8,
  GoldDeposit = 9,
  Reeds = 10,
  Shrub = 11,
  DeadTree = 12,
  FruitTree = 13,
  TreeBirch = 14,
  TreePine = 15,
  Fern = 16,
}
export const FEATURE_COUNT = 17;

export const FEATURE_NAMES: Record<number, string> = {
  [Feature.None]: '',
  [Feature.TreeBroadleaf]: 'Broadleaf tree',
  [Feature.TreeConifer]: 'Conifer',
  [Feature.TreeJungle]: 'Jungle tree',
  [Feature.BerryBush]: 'Berry bush',
  [Feature.Boulder]: 'Boulder',
  [Feature.StoneDeposit]: 'Stone outcrop',
  [Feature.IronDeposit]: 'Iron ore',
  [Feature.CoalDeposit]: 'Coal seam',
  [Feature.GoldDeposit]: 'Gold vein',
  [Feature.Reeds]: 'Reeds',
  [Feature.Shrub]: 'Shrub',
  [Feature.DeadTree]: 'Dead tree',
  [Feature.FruitTree]: 'Wild fruit tree',
  [Feature.TreeBirch]: 'Birch',
  [Feature.TreePine]: 'Pine',
  [Feature.Fern]: 'Undergrowth',
};

export const isTree = (f: Feature): boolean =>
  f === Feature.TreeBroadleaf ||
  f === Feature.TreeConifer ||
  f === Feature.TreeJungle ||
  f === Feature.DeadTree ||
  f === Feature.FruitTree ||
  f === Feature.TreeBirch ||
  f === Feature.TreePine;
