/**
 * Biomes describe a settlement site. The continent picks one per province and tunes it to
 * the exact spot chosen (climate, trees, hills, the side the sea is on).
 */
export type BiomeId =
  | 'temperate'
  | 'grassland'
  | 'highlands'
  | 'alpine'
  | 'taiga'
  | 'tundra'
  | 'marsh'
  | 'coast'
  | 'steppe'
  | 'subtropical';

export interface Biome {
  id: BiomeId;
  name: string;
  blurb: string;
  /** Average warmth, 0 (arctic) to 1 (tropical). */
  warmth: number;
  /** Average wetness, 0 (arid) to 1 (soaked). */
  moisture: number;
  /** How much of the map rises into hills and mountains, 0 to 1. */
  ruggedness: number;
  /** Fraction of the map below water level from lakes. */
  lakes: number;
  /** Tree cover, 0 to 1. */
  forest: number;
  /** Share of trees that are conifers. */
  conifer: number;
  /** Number of rivers crossing the map. */
  rivers: number;
  /** Winter harshness 0 (none, a wet season instead) to 1 (deadly). */
  winter: number;
  /** One side of the map is sea. */
  seaCoast: boolean;
  /** Mineral richness multiplier. */
  minerals: number;
  /** Grass color shift: -1 dry/yellow, 0 normal, +1 lush. */
  lushness: number;
  difficulty: 'Easy' | 'Normal' | 'Hard' | 'Very hard';
  /** Set by the continent: which way the sea lies, and the high ground (radians, screen axes). */
  seaAngle?: number;
  mountainAngle?: number;
  /** The river the continent puts past this spot: 0 none, 1 stream, 2 river, 3 great river. */
  riverSize?: number;
  /** Which way it runs (radians, screen axes), and how far off the middle (share of the map). */
  riverAngle?: number;
  riverOffset?: number;
  /** A lake on one side, and which. */
  lakeSide?: boolean;
  lakeAngle?: number;
  /** Words on the lie of the land, for the site picker. */
  layout?: string;
}

export const BIOMES: Record<BiomeId, Biome> = {
  temperate: {
    id: 'temperate', name: 'Temperate forest', blurb: 'Rolling wooded hills. Plenty of wood and game, mild winters.',
    warmth: 0.55, moisture: 0.6, ruggedness: 0.3, lakes: 0.04, forest: 0.55, conifer: 0.25, rivers: 1,
    winter: 0.45, seaCoast: false, minerals: 0.8, lushness: 0.3, difficulty: 'Easy',
  },
  grassland: {
    id: 'grassland', name: 'Grassland', blurb: 'Flat, fertile and open. Great farmland, little wood or stone.',
    warmth: 0.6, moisture: 0.5, ruggedness: 0.12, lakes: 0.03, forest: 0.12, conifer: 0.1, rivers: 1,
    winter: 0.35, seaCoast: false, minerals: 0.5, lushness: 0.4, difficulty: 'Easy',
  },
  highlands: {
    id: 'highlands', name: 'Highlands', blurb: 'Hills and cliffs over thin soil. Rich in stone, iron and coal.',
    warmth: 0.4, moisture: 0.55, ruggedness: 0.65, lakes: 0.03, forest: 0.3, conifer: 0.5, rivers: 1,
    winter: 0.6, seaCoast: false, minerals: 1.4, lushness: 0, difficulty: 'Normal',
  },
  alpine: {
    id: 'alpine', name: 'Alpine mountains', blurb: 'Peaks around a valley. Iron, gold and gems, but long harsh winters.',
    warmth: 0.3, moisture: 0.55, ruggedness: 0.9, lakes: 0.03, forest: 0.4, conifer: 0.85, rivers: 1,
    winter: 0.8, seaCoast: false, minerals: 1.8, lushness: 0.1, difficulty: 'Hard',
  },
  taiga: {
    id: 'taiga', name: 'Taiga', blurb: 'Endless conifer forest and cold lakes. Wood, furs and fish.',
    warmth: 0.25, moisture: 0.6, ruggedness: 0.25, lakes: 0.08, forest: 0.7, conifer: 0.95, rivers: 1,
    winter: 0.85, seaCoast: false, minerals: 0.9, lushness: -0.1, difficulty: 'Hard',
  },
  tundra: {
    id: 'tundra', name: 'Tundra', blurb: 'Frozen plains on permafrost. Very little grows here.',
    warmth: 0.08, moisture: 0.4, ruggedness: 0.2, lakes: 0.07, forest: 0.05, conifer: 1, rivers: 1,
    winter: 1, seaCoast: false, minerals: 1, lushness: -0.6, difficulty: 'Very hard',
  },
  marsh: {
    id: 'marsh', name: 'Marshland', blurb: 'Reeds, peat and shallow water. Fish and herbs, but damp and sickly.',
    warmth: 0.55, moisture: 0.95, ruggedness: 0.05, lakes: 0.12, forest: 0.25, conifer: 0.1, rivers: 2,
    winter: 0.4, seaCoast: false, minerals: 0.3, lushness: 0.2, difficulty: 'Normal',
  },
  coast: {
    id: 'coast', name: 'Coast', blurb: 'Beaches and cliffs by the sea. Fish and salt, mild weather.',
    warmth: 0.55, moisture: 0.6, ruggedness: 0.3, lakes: 0.01, forest: 0.35, conifer: 0.3, rivers: 1,
    winter: 0.35, seaCoast: true, minerals: 0.7, lushness: 0.2, difficulty: 'Easy',
  },
  steppe: {
    id: 'steppe', name: 'Arid steppe', blurb: 'Dry grass and rocky outcrops. Stone and copper, scarce water and wood.',
    warmth: 0.7, moisture: 0.18, ruggedness: 0.3, lakes: 0.01, forest: 0.04, conifer: 0.2, rivers: 1,
    winter: 0.5, seaCoast: false, minerals: 1.1, lushness: -0.9, difficulty: 'Normal',
  },
  subtropical: {
    id: 'subtropical', name: 'Subtropical', blurb: 'Lush forest and river deltas. Fruit and cotton, a wet season instead of winter.',
    warmth: 0.9, moisture: 0.8, ruggedness: 0.2, lakes: 0.05, forest: 0.55, conifer: 0.02, rivers: 2,
    winter: 0, seaCoast: false, minerals: 0.6, lushness: 1, difficulty: 'Normal',
  },
};

export const BIOME_LIST: Biome[] = Object.values(BIOMES);
