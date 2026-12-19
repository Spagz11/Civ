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
