export type RaceId = 'human' | 'elf' | 'dwarf' | 'orc' | 'goblin' | 'ratkin' | 'felari';

export interface Race {
  id: RaceId;
  name: string;
  plural: string;
  blurb: string;
  good: string;
  bad: string;
  /** Main body color, used for sprites and the zoomed-out crowd dots. */
  color: string;
}

export const RACES: Record<RaceId, Race> = {
  human: { id: 'human', name: 'Human', plural: 'Humans', blurb: 'Adaptable and steady.', good: 'All-round, trade', bad: 'No specialty', color: '#c79a6b' },
  elf: { id: 'elf', name: 'Elf', plural: 'Elves', blurb: 'Old, proud and graceful.', good: 'Farming, crafting', bad: 'Mining, slow births', color: '#9fc27a' },
  dwarf: { id: 'dwarf', name: 'Dwarf', plural: 'Dwarves', blurb: 'Children of stone and forge.', good: 'Mining, smithing', bad: 'Farming, need beer', color: '#b4553c' },
  orc: { id: 'orc', name: 'Orc', plural: 'Orcs', blurb: 'Brutal, tireless laborers.', good: 'Hauling, building', bad: 'Skilled crafts', color: '#6f8a58' },
  goblin: { id: 'goblin', name: 'Goblin', plural: 'Goblins', blurb: 'Small, chaotic and cheap.', good: 'Eat little, breed fast', bad: 'Clumsy, steal', color: '#8fae3c' },
  ratkin: { id: 'ratkin', name: 'Ratkin', plural: 'Ratkin', blurb: 'Large, human-shaped rats. Grim and swarming.', good: 'Digging, disease resistance', bad: 'Distrusted by others', color: '#7d6d60' },
  felari: { id: 'felari', name: 'Felari', plural: 'Felari', blurb: 'Agile, aloof cat-folk.', good: 'Hunting, fishing', bad: 'Heavy labor, need luxuries', color: '#d98c3a' },
};

export const RACE_LIST: Race[] = Object.values(RACES);

/** Kinds of work a race can be better or worse at. */
export type Skill = 'farming' | 'logging' | 'gathering' | 'mining' | 'fishing' | 'building' | 'hauling' | 'herding' | 'crafting' | 'trading' | 'study';

/** How fast each race works at each skill (1 is normal), how much it eats, how fast it breeds, how long it lives. */
export interface RaceTraits {
  skill: Partial<Record<Skill, number>>;
  appetite: number;
  fertility: number;
  /** Years until old age starts to tell. */
  lifespan: number;
}

export const TRAITS: Record<RaceId, RaceTraits> = {
  human: { skill: { herding: 1.1, trading: 1.3, study: 1.05 }, appetite: 1, fertility: 1, lifespan: 70 },
  elf: { skill: { farming: 1.3, gathering: 1.2, mining: 0.75, crafting: 1.3, study: 1.35 }, appetite: 0.9, fertility: 0.35, lifespan: 220 },
  dwarf: { skill: { mining: 1.4, building: 1.15, farming: 0.75, crafting: 1.25, study: 1.15 }, appetite: 1.1, fertility: 0.8, lifespan: 140 },
  orc: { skill: { building: 1.3, hauling: 1.25, logging: 1.2, farming: 0.9, crafting: 0.8, trading: 0.85, study: 0.7 }, appetite: 1.25, fertility: 1.3, lifespan: 55 },
  goblin: { skill: { building: 0.85, gathering: 1.1, trading: 1.15, crafting: 0.85, study: 0.8 }, appetite: 0.65, fertility: 2.4, lifespan: 42 },
  ratkin: { skill: { mining: 1.25, hauling: 1.1, herding: 0.85, trading: 0.8, study: 0.9 }, appetite: 0.9, fertility: 1.8, lifespan: 38 },
  felari: { skill: { fishing: 1.4, gathering: 1.2, herding: 1.15, building: 0.8, hauling: 0.85, logging: 0.85, crafting: 1.15, study: 1.1 }, appetite: 0.95, fertility: 0.9, lifespan: 65 },
};

export const skillOf = (race: RaceId, s: Skill): number => TRAITS[race].skill[s] ?? 1;
